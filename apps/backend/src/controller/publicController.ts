import { Request, Response } from "express";
import { LandingReviewSource, LandingReviewStatus } from "@prisma/client";
import prisma from "../utils/prisma";

// ==================== LANDING REVIEWS (PUBLIC, NO AUTH) ====================

/** GET /public/reviews - List reviews for landing page (phone not included) */
export const getLandingReviews = async (req: Request, res: Response): Promise<any> => {
  try {
    const limit = Math.min(Number(req.query.limit) || 20, 50);
    const reviews = await prisma.landingReview.findMany({
      // Rating-only reviews (no text) are kept for admins but not shown on the site.
      where: { status: LandingReviewStatus.APPROVED, review: { not: "" } },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        id: true,
        name: true,
        business: true,
        address: true,
        stars: true,
        review: true,
        suggestions: true,
        createdAt: true,
      },
    });
    return res.json({ success: true, data: reviews });
  } catch (error) {
    console.error("Get landing reviews error:", error);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/** POST /public/reviews - Submit a review (no auth; shareable form, source=FORM) */
export const createLandingReview = async (req: Request, res: Response): Promise<any> => {
  try {
    const { name, business, address, phoneNumber, stars, review, suggestions, fromPopup } = req.body;
    // The in-app popup (for visitors who are not logged in) asks for a rating
    // and an optional message; the shareable form still needs a written review.
    const isPopup = fromPopup === true;

    if (!name || typeof name !== "string" || name.trim().length === 0 || name.trim().length > 100) {
      return res.status(400).json({ success: false, message: "Name must be between 1 and 100 characters" });
    }
    // Business and address are both optional on the shareable form — it asks
    // for a combined "name or business" field only. The homepage modal still
    // sends both separately and continues to work.
    let businessValue: string | null = null;
    if (business != null && typeof business === "string") {
      const trimmed = business.trim();
      if (trimmed.length > 150) {
        return res.status(400).json({ success: false, message: "Business must be 150 characters or fewer" });
      }
      businessValue = trimmed.length > 0 ? trimmed : null;
    }
    let addressValue: string | null = null;
    if (address != null && typeof address === "string") {
      const trimmed = address.trim();
      if (trimmed.length > 150) {
        return res.status(400).json({ success: false, message: "Address must be 150 characters or fewer" });
      }
      addressValue = trimmed.length > 0 ? trimmed : null;
    }
    // Phone is optional — label framed as "(optional)" so users don't feel
    // interrogated; schema is nullable.
    let phoneValue: string | null = null;
    if (phoneNumber != null && typeof phoneNumber === "string") {
      const trimmed = phoneNumber.trim();
      if (trimmed.length > 30) {
        return res.status(400).json({ success: false, message: "Phone number must be 30 characters or fewer" });
      }
      phoneValue = trimmed.length > 0 ? trimmed : null;
    }
    const starsNum = Number(stars);
    if (!Number.isInteger(starsNum) || starsNum < 1 || starsNum > 5) {
      return res.status(400).json({ success: false, message: "Stars must be 1 to 5" });
    }
    if (isPopup) {
      if (review != null && (typeof review !== "string" || review.trim().length > 2000)) {
        return res.status(400).json({ success: false, message: "Message must be 2000 characters or fewer" });
      }
    } else if (!review || typeof review !== "string" || review.trim().length < 10 || review.trim().length > 2000) {
      return res.status(400).json({ success: false, message: "Review must be between 10 and 2000 characters" });
    }
    let suggestionsValue: string | null = null;
    if (suggestions != null) {
      if (typeof suggestions !== "string" || suggestions.trim().length > 2000) {
        return res.status(400).json({ success: false, message: "Suggestions must be 2000 characters or fewer" });
      }
      const trimmed = suggestions.trim();
      suggestionsValue = trimmed.length > 0 ? trimmed : null;
    }

    const created = await prisma.landingReview.create({
      data: {
        name: name.trim(),
        business: businessValue,
        address: addressValue,
        phoneNumber: phoneValue,
        stars: starsNum,
        review: typeof review === "string" ? review.trim() : "",
        suggestions: suggestionsValue,
        ...(isPopup ? { source: LandingReviewSource.POPUP } : {}),
        status: LandingReviewStatus.PENDING,
      },
      select: {
        id: true,
        name: true,
        business: true,
        address: true,
        stars: true,
        review: true,
        suggestions: true,
        createdAt: true,
      },
    });
    return res.status(201).json({
      success: true,
      data: created,
      message: "Thank you. Your review was submitted for approval.",
    });
  } catch (error) {
    console.error("Create landing review error:", error);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

// ==================== LANDING CONTACT SUBMISSIONS (PUBLIC, NO AUTH) ====================

/** GET /public/contacts - List all contact form submissions (SUPER_ADMIN only) */
export const getLandingContacts = async (req: Request, res: Response): Promise<any> => {
  if ((req as any).role !== "SUPER_ADMIN") {
    return res.status(403).json({ success: false, message: "Access denied" });
  }
  try {
    const limit = Math.min(Number(req.query.limit) || 100, 500);
    const contacts = await prisma.landingContact.findMany({
      orderBy: { createdAt: "desc" },
      take: limit,
    });
    return res.json({ success: true, data: contacts });
  } catch (error) {
    console.error("Get landing contacts error:", error);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/** POST /public/contacts - Submit contact form (no auth) */
export const createLandingContact = async (req: Request, res: Response): Promise<any> => {
  try {
    const { firstName, lastName, email, phone, farmType, message } = req.body;

    if (!firstName || typeof firstName !== "string" || firstName.trim().length === 0) {
      return res.status(400).json({ success: false, message: "First name is required" });
    }
    if (!lastName || typeof lastName !== "string" || lastName.trim().length === 0) {
      return res.status(400).json({ success: false, message: "Last name is required" });
    }
    if (!email || typeof email !== "string" || email.trim().length === 0) {
      return res.status(400).json({ success: false, message: "Email is required" });
    }
    if (!message || typeof message !== "string" || message.trim().length === 0) {
      return res.status(400).json({ success: false, message: "Message is required" });
    }

    const created = await prisma.landingContact.create({
      data: {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: email.trim(),
        phone: phone != null && typeof phone === "string" ? phone.trim() || null : null,
        farmType: farmType != null && typeof farmType === "string" ? farmType.trim() || null : null,
        message: message.trim(),
      },
    });
    return res.status(201).json({ success: true, data: created });
  } catch (error) {
    console.error("Create landing contact error:", error);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};
