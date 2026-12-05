import { Request, Response } from "express";
import { LandingReviewSource, LandingReviewStatus } from "@prisma/client";
import prisma from "../utils/prisma";

// Popup reappears this many days after a dismiss. Permanent once the user
// actually submits feedback (feedbackReviewSubmittedAt).
const POPUP_DISMISS_RESET_DAYS = 7;
// Rating at/under which we ask the follow-up "what problems did you face?".
export const POPUP_LOW_RATING_THRESHOLD = 3;

const dismissIsStillActive = (dismissedAt: Date | null): boolean => {
  if (!dismissedAt) return false;
  const resetMs = POPUP_DISMISS_RESET_DAYS * 24 * 60 * 60 * 1000;
  return Date.now() - dismissedAt.getTime() < resetMs;
};

// Staff and owners share req.userId, so popup state is always keyed to the
// *actor* — staff to StaffUser, owner to User. This resolver returns the
// right record to read and the right key to write.
const resolveActorState = async (req: Request) => {
  if (!req.userId) return null;
  if (req.actorType === "STAFF" && req.staffUserId) {
    const staff = await prisma.staffUser.findUnique({
      where: { id: req.staffUserId },
      select: {
        feedbackPopupDismissedAt: true,
        feedbackReviewSubmittedAt: true,
      },
    });
    return staff ? { kind: "STAFF" as const, record: staff } : null;
  }
  const user = await prisma.user.findUnique({
    where: { id: req.userId },
    select: {
      feedbackPopupDismissedAt: true,
      feedbackReviewSubmittedAt: true,
    },
  });
  return user ? { kind: "USER" as const, record: user } : null;
};

/** GET /feedback/popup/status - should the popup be shown for this actor? */
export const getFeedbackPopupStatus = async (req: Request, res: Response): Promise<any> => {
  try {
    if (!req.userId) return res.status(401).json({ success: false, message: "Unauthorized" });
    const actor = await resolveActorState(req);
    if (!actor) return res.status(404).json({ success: false, message: "Account not found" });

    const shouldShow =
      !actor.record.feedbackReviewSubmittedAt &&
      !dismissIsStillActive(actor.record.feedbackPopupDismissedAt);

    return res.json({
      success: true,
      data: {
        shouldShow,
        lowRatingThreshold: POPUP_LOW_RATING_THRESHOLD,
      },
    });
  } catch (error) {
    console.error("getFeedbackPopupStatus error:", error);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/** POST /feedback/popup/dismiss - actor closed the popup without submitting */
export const dismissFeedbackPopup = async (req: Request, res: Response): Promise<any> => {
  try {
    if (!req.userId) return res.status(401).json({ success: false, message: "Unauthorized" });
    const now = new Date();
    if (req.actorType === "STAFF" && req.staffUserId) {
      await prisma.staffUser.update({
        where: { id: req.staffUserId },
        data: { feedbackPopupDismissedAt: now },
      });
    } else {
      await prisma.user.update({
        where: { id: req.userId },
        data: { feedbackPopupDismissedAt: now },
      });
    }
    return res.json({ success: true });
  } catch (error) {
    console.error("dismissFeedbackPopup error:", error);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/** POST /feedback/popup - submit feedback from the in-app popup */
export const submitFeedbackPopup = async (req: Request, res: Response): Promise<any> => {
  try {
    if (!req.userId) return res.status(401).json({ success: false, message: "Unauthorized" });
    const { stars, review, problems } = req.body;

    const starsNum = Number(stars);
    if (!Number.isInteger(starsNum) || starsNum < 1 || starsNum > 5) {
      return res.status(400).json({ success: false, message: "Stars must be 1 to 5" });
    }
    // The message is optional: a rating alone is enough.
    if (review != null && typeof review !== "string") {
      return res.status(400).json({ success: false, message: "Message must be text" });
    }
    const reviewText = typeof review === "string" ? review.trim() : "";
    if (reviewText.length > 2000) {
      return res.status(400).json({ success: false, message: "Message must be 2000 characters or fewer" });
    }

    let problemsValue: string | null = null;
    if (problems != null) {
      if (typeof problems !== "string" || problems.trim().length > 2000) {
        return res.status(400).json({ success: false, message: "Problems must be 2000 characters or fewer" });
      }
      const trimmed = problems.trim();
      problemsValue = trimmed.length > 0 ? trimmed : null;
    }
    // Only keep the "problems" text when the rating is actually low; otherwise
    // the field is irrelevant and we drop whatever the client sent.
    if (starsNum > POPUP_LOW_RATING_THRESHOLD) problemsValue = null;

    const isStaff = req.actorType === "STAFF" && !!req.staffUserId;

    // Identity on the review: the actor's own name/phone for attribution; the
    // owner's business and location so admins can see who the feedback is
    // "about" (the business account the staff represents).
    let identity: {
      name: string | null;
      business: string | null;
      address: string | null;
      phoneNumber: string | null;
    };
    if (isStaff) {
      const [staff, owner] = await Promise.all([
        prisma.staffUser.findUnique({
          where: { id: req.staffUserId! },
          select: { name: true, phone: true },
        }),
        prisma.user.findUnique({
          where: { id: req.userId },
          select: { companyName: true, CompanyFarmLocation: true },
        }),
      ]);
      if (!staff) return res.status(404).json({ success: false, message: "Staff not found" });
      identity = {
        name: staff.name || null,
        business: owner?.companyName || null,
        address: owner?.CompanyFarmLocation || null,
        phoneNumber: staff.phone || null,
      };
    } else {
      const user = await prisma.user.findUnique({
        where: { id: req.userId },
        select: { name: true, companyName: true, CompanyFarmLocation: true, phone: true },
      });
      if (!user) return res.status(404).json({ success: false, message: "User not found" });
      identity = {
        name: user.name || null,
        business: user.companyName || null,
        address: user.CompanyFarmLocation || null,
        phoneNumber: user.phone || null,
      };
    }

    const now = new Date();
    const created = await prisma.$transaction(async (tx) => {
      const landingReview = await tx.landingReview.create({
        data: {
          name: identity.name,
          business: identity.business,
          address: identity.address,
          phoneNumber: identity.phoneNumber,
          stars: starsNum,
          review: reviewText,
          problems: problemsValue,
          source: LandingReviewSource.POPUP,
          userId: req.userId!,
          staffUserId: isStaff ? req.staffUserId! : null,
          status: LandingReviewStatus.PENDING,
        },
        select: { id: true, stars: true, createdAt: true },
      });
      if (isStaff) {
        await tx.staffUser.update({
          where: { id: req.staffUserId! },
          data: { feedbackReviewSubmittedAt: now },
        });
      } else {
        await tx.user.update({
          where: { id: req.userId! },
          data: { feedbackReviewSubmittedAt: now },
        });
      }
      return landingReview;
    });

    return res.status(201).json({
      success: true,
      data: created,
      message: "Thanks for your feedback.",
    });
  } catch (error) {
    console.error("submitFeedbackPopup error:", error);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};
