"use client";

import { useEffect, useMemo, useState } from "react";
import { Star } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/common/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/common/components/ui/dialog";
import { useAuthStore } from "@/common/store/store";
import { useI18n } from "@/i18n/useI18n";
import {
  useDismissFeedbackPopup,
  useFeedbackPopupStatus,
  useSubmitFeedbackPopup,
} from "@/fetchers/feedbackPopupQueries";

// Mirrors the backend POPUP_DISMISS_RESET_DAYS. Anonymous (not-logged-in)
// users track their dismissal client-side with a 7-day cooldown; logged-in
// users are tracked on User.feedbackPopupDismissedAt.
const ANON_DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
const ANON_DISMISS_KEY = "poultry360.feedbackPopup.dismissedAt";
const ANON_SUBMITTED_KEY = "poultry360.feedbackPopup.submittedAt";
// Delay before opening so the popup doesn't hijack the first paint.
const INITIAL_SHOW_DELAY_MS = 6000;
// Fallback threshold if the status endpoint hasn't resolved yet.
const DEFAULT_LOW_RATING_THRESHOLD = 3;

// Short human sentence shown below the stars — same tone as the shareable
// form page so both surfaces feel like the same product.
const RATING_LABEL: Record<number, string> = {
  1: "That's not good enough.",
  2: "We'll do better.",
  3: "Thanks — what should we fix?",
  4: "Glad to hear it.",
  5: "You made our day.",
};

export default function FeedbackPopup() {
  const { t } = useI18n();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const statusQuery = useFeedbackPopupStatus(isAuthenticated);
  const submitMutation = useSubmitFeedbackPopup();
  const dismissMutation = useDismissFeedbackPopup();

  const [open, setOpen] = useState(false);
  const [stars, setStars] = useState(0);
  const [hoveredStar, setHoveredStar] = useState(0);
  const [message, setMessage] = useState("");

  const displayedStar = hoveredStar || stars;
  const ratingLabel = displayedStar >= 1 ? RATING_LABEL[displayedStar] : null;

  const lowRatingThreshold =
    statusQuery.data?.data?.lowRatingThreshold ?? DEFAULT_LOW_RATING_THRESHOLD;
  const isLowRating = stars > 0 && stars <= lowRatingThreshold;

  // Anonymous eligibility — read localStorage once per mount.
  const shouldShowAnonymously = useMemo(() => {
    if (isAuthenticated) return false;
    if (typeof window === "undefined") return false;
    try {
      if (window.localStorage.getItem(ANON_SUBMITTED_KEY)) return false;
      const dismissedAt = window.localStorage.getItem(ANON_DISMISS_KEY);
      if (!dismissedAt) return true;
      const ts = Number(dismissedAt);
      if (!Number.isFinite(ts)) return true;
      return Date.now() - ts >= ANON_DISMISS_COOLDOWN_MS;
    } catch {
      return false;
    }
  }, [isAuthenticated]);

  const shouldShow = isAuthenticated
    ? statusQuery.data?.data?.shouldShow === true
    : shouldShowAnonymously;

  useEffect(() => {
    if (!shouldShow) return;
    const timer = window.setTimeout(() => setOpen(true), INITIAL_SHOW_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [shouldShow]);

  const handleDismiss = () => {
    setOpen(false);
    if (isAuthenticated) {
      dismissMutation.mutate();
    } else if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(ANON_DISMISS_KEY, String(Date.now()));
      } catch {
        // Private mode / quota — nothing we can do but silently skip.
      }
    }
  };

  const resetForm = () => {
    setStars(0);
    setHoveredStar(0);
    setMessage("");
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (stars < 1 || stars > 5) {
      toast.error(t("landing.reviews.stars"));
      return;
    }
    // The message is optional; a rating alone can be sent.
    const trimmedMessage = message.trim();
    // Low ratings mirror the same text into `problems` so admins get the
    // signal in the dedicated column without asking the user twice.
    const problemsPayload = isLowRating && trimmedMessage ? trimmedMessage : undefined;

    try {
      if (isAuthenticated) {
        await submitMutation.mutateAsync({
          stars,
          review: trimmedMessage,
          problems: problemsPayload,
        });
      } else {
        // Anonymous visitors on the homepage: reuse the public form endpoint
        // with the single field they provided.
        const { publicApi } = await import("@/common/lib/axios");
        await publicApi.post("/public/reviews", {
          name: "Website visitor",
          business: "Website visitor",
          address: "N/A",
          phoneNumber: "N/A",
          stars,
          review: trimmedMessage,
          fromPopup: true,
        });
        if (typeof window !== "undefined") {
          try {
            window.localStorage.setItem(ANON_SUBMITTED_KEY, String(Date.now()));
          } catch {
            // ignore
          }
        }
      }
      toast.success(t("landing.reviews.popupThankYou"));
      setOpen(false);
      resetForm();
    } catch (error: any) {
      // Logged-in calls already show a toast (axios interceptor); the public
      // client has none, so show the reason here instead of failing silently.
      if (!isAuthenticated) {
        toast.error(error?.response?.data?.message || "Could not send feedback. Please try again.");
      }
    }
  };

  const isSubmitting = submitMutation.isPending;
  const messageLabel = isLowRating
    ? t("landing.reviews.popupProblemsLabel")
    : t("landing.reviews.popupMessageLabel");
  const messagePlaceholder = isLowRating
    ? t("landing.reviews.popupProblemsPlaceholder")
    : t("landing.reviews.popupMessagePlaceholder");

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) handleDismiss();
      }}
    >
      <DialogContent
        className="max-h-[90vh] overflow-y-auto sm:max-w-md"
        showCloseButton
        // Don't focus the first star on open: focus lights it up and looks like
        // a 1-star rating was already picked.
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{t("landing.reviews.popupTitle")}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          {t("landing.reviews.popupSubtitle")}
        </p>
        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <div
              className="flex justify-center gap-1"
              role="radiogroup"
              aria-label={t("landing.reviews.stars")}
              onMouseLeave={() => setHoveredStar(0)}
            >
              {[1, 2, 3, 4, 5].map((value) => {
                const active = value <= displayedStar;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setStars(value)}
                    onMouseEnter={() => setHoveredStar(value)}
                    onFocus={() => setHoveredStar(value)}
                    onBlur={() => setHoveredStar(0)}
                    aria-checked={value === stars}
                    role="radio"
                    className="rounded p-1 transition-transform duration-150 ease-out hover:-translate-y-0.5 focus:-translate-y-0.5 focus:outline-none"
                  >
                    <Star
                      strokeWidth={1.25}
                      className={`h-10 w-10 transition-colors duration-150 ${
                        active ? "fill-primary text-primary" : "text-muted-foreground/40"
                      }`}
                    />
                  </button>
                );
              })}
            </div>
            <p className="mt-2 h-5 text-center text-sm text-muted-foreground">
              {ratingLabel ?? ""}
            </p>
          </div>

          <div>
            <label className="text-sm font-medium">{messageLabel}</label>
            <textarea
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              placeholder={messagePlaceholder}
              className="mt-1 min-h-[96px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20"
              maxLength={2000}
            />
          </div>

          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={handleDismiss}
            >
              {t("landing.reviews.popupDismiss")}
            </Button>
            <Button
              type="submit"
              className="flex-1"
              disabled={stars === 0 || isSubmitting}
            >
              {isSubmitting ? "..." : t("landing.reviews.popupSubmit")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
