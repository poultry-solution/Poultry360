"use client";

import { useState } from "react";
import { Button } from "@/common/components/ui/button";
import { Badge } from "@/common/components/ui/badge";
import { Star, Quote, MapPin } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/common/components/ui/dialog";
import { Input } from "@/common/components/ui/input";
import { useI18n } from "@/i18n/useI18n";
import {
  useLandingReviews,
  useCreateLandingReview,
} from "@/fetchers/public/reviewQueries";
import { toast } from "sonner";
import type { LandingReview } from "@/lib/reviews";

export default function Reviews({
  initialReviews,
}: {
  initialReviews?: LandingReview[];
}) {
  const { t } = useI18n();
  const { data, isLoading } = useLandingReviews(6, initialReviews);
  const [writeModalOpen, setWriteModalOpen] = useState(false);

  const reviews = data?.data ?? [];

  return (
    <section
      id="reviews"
      className="py-16 lg:py-24 bg-gradient-to-br from-gray-50 to-white"
    >
      <div className="max-w-7xl mx-auto px-4 lg:px-6">
        <div className="text-center mb-16">
          <Badge className="bg-primary text-primary-foreground px-4 py-2 rounded-full mb-4">
            <Star className="w-4 h-4 mr-2" />
            {t("landing.reviews.badge")}
          </Badge>
          <h2 className="text-3xl lg:text-4xl font-bold text-gray-900 mb-4">
            {t("landing.reviews.title")}
          </h2>
          <p className="text-lg text-gray-600 max-w-2xl mx-auto">
            {t("landing.reviews.subtitle")}
          </p>
        </div>

        {isLoading ? (
          <div className="text-center py-12 text-gray-500">
            Loading reviews...
          </div>
        ) : reviews.length === 0 ? (
          <div className="text-center py-12 text-gray-600 max-w-md mx-auto">
            {t("landing.reviews.emptyMessage")}
          </div>
        ) : (
          // Masonry columns: short and long reviews sit together without gaps.
          <div className="mb-12 columns-1 gap-5 md:columns-2 lg:columns-3">
            {reviews.map((r) => (
              <ReviewCard key={r.id} review={r} />
            ))}
          </div>
        )}

        {/* Stats Section - optional, keep or remove */}
        {reviews.length > 0 && (
          <div className="grid md:grid-cols-4 gap-8 bg-white rounded-2xl p-8 shadow-lg mb-12">
            <div className="text-center">
              <div className="text-3xl font-bold text-primary mb-2">
                {reviews.length}
              </div>
              <p className="text-gray-600">Reviews</p>
            </div>
            <div className="text-center">
              <div className="text-3xl font-bold text-primary mb-2">
                {(
                  reviews.reduce((a, r) => a + r.stars, 0) / reviews.length
                ).toFixed(1)}
                /5
              </div>
              <p className="text-gray-600">Average Rating</p>
            </div>
            <div className="text-center">
              <div className="text-3xl font-bold text-primary mb-2">24/7</div>
              <p className="text-gray-600">Customer Support</p>
            </div>
            <div className="text-center">
              <Button
                onClick={() => setWriteModalOpen(true)}
                variant="outline"
                className="border-primary text-primary"
              >
                {t("landing.reviews.writeReview")}
              </Button>
            </div>
          </div>
        )}

        {/* CTA Section */}
        <div className="text-center mt-12">
          <h3 className="text-2xl font-bold text-gray-900 mb-4">
            Ready to Join Our Success Stories?
          </h3>
          <p className="text-gray-600 mb-8 max-w-2xl mx-auto">
            Start your journey with Poultry360 today and transform your poultry
            farming business like hundreds of other farmers.
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <Button
              className="bg-primary hover:bg-primary/90 text-primary-foreground px-8 py-3 rounded-lg"
              asChild
            >
              <a href="/auth/signup">Start Free Trial</a>
            </Button>
            <Button
              variant="outline"
              className="border-primary text-primary hover:bg-primary hover:text-primary-foreground px-8 py-3 rounded-lg"
              onClick={() => setWriteModalOpen(true)}
            >
              {t("landing.reviews.writeReview")}
            </Button>
          </div>
        </div>
      </div>

      <WriteReviewModal
        open={writeModalOpen}
        onOpenChange={setWriteModalOpen}
      />
    </section>
  );
}

// Soft avatar colours, picked from the name so a person always gets the same one.
const AVATAR_TONES = [
  "bg-green-100 text-green-800",
  "bg-amber-100 text-amber-800",
  "bg-sky-100 text-sky-800",
  "bg-rose-100 text-rose-800",
  "bg-violet-100 text-violet-800",
  "bg-teal-100 text-teal-800",
];

function initialsOf(name: string) {
  const parts = name.split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : name.slice(0, 2);
  return letters.toUpperCase();
}

function toneOf(name: string) {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

const LONG_REVIEW = 220;

function ReviewCard({ review }: { review: LandingReview }) {
  const [expanded, setExpanded] = useState(false);
  const displayName = review.name?.trim() || "Poultry360 user";
  const isLong = review.review.length > LONG_REVIEW;

  return (
    <figure className="group relative mb-5 break-inside-avoid overflow-hidden rounded-2xl border border-gray-200/80 bg-white p-6 shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-md">
      {/* Big soft quote mark in the corner */}
      <Quote
        aria-hidden
        strokeWidth={0}
        className="pointer-events-none absolute right-4 top-4 h-12 w-12 fill-primary/[0.08] transition-colors duration-300 group-hover:fill-primary/[0.16]"
      />

      <div className="flex items-center gap-2">
        <div className="flex" aria-label={`${review.stars} out of 5 stars`}>
          {[1, 2, 3, 4, 5].map((i) => (
            <Star
              key={i}
              className={`h-4 w-4 ${i <= review.stars ? "fill-amber-400 text-amber-400" : "fill-gray-100 text-gray-200"}`}
            />
          ))}
        </div>
        <span className="text-xs font-semibold text-gray-500">{review.stars.toFixed(1)}</span>
      </div>

      <blockquote className="relative mt-4">
        <p className={`text-[15px] leading-relaxed text-gray-700 ${isLong && !expanded ? "line-clamp-5" : ""}`}>
          {review.review}
        </p>
        {isLong ? (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="mt-2 text-sm font-medium text-primary hover:underline"
          >
            {expanded ? "Show less" : "Read more"}
          </button>
        ) : null}
      </blockquote>

      <figcaption className="mt-5 flex items-center gap-3 border-t border-dashed border-gray-200 pt-4">
        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold ${toneOf(displayName)}`}
        >
          {initialsOf(displayName)}
        </span>
        <div className="min-w-0">
          <p className="truncate font-semibold text-gray-900">{displayName}</p>
          {review.business || review.address ? (
            <p className="flex items-center gap-1 truncate text-xs text-gray-500">
              {review.business ? <span className="truncate">{review.business}</span> : null}
              {review.business && review.address ? <span aria-hidden>·</span> : null}
              {review.address ? (
                <span className="inline-flex items-center gap-0.5 truncate">
                  <MapPin className="h-3 w-3 shrink-0" />
                  {review.address}
                </span>
              ) : null}
            </p>
          ) : null}
        </div>
      </figcaption>
    </figure>
  );
}

const RATING_LABEL: Record<number, string> = {
  1: "That's not good enough.",
  2: "We'll do better.",
  3: "Thanks — what should we fix?",
  4: "Glad to hear it.",
  5: "You made our day.",
};

function WriteReviewModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useI18n();
  const createReview = useCreateLandingReview();
  const [nameAndBusiness, setNameAndBusiness] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [stars, setStars] = useState(0);
  const [hoveredStar, setHoveredStar] = useState(0);
  const [review, setReview] = useState("");

  const displayedStar = hoveredStar || stars;
  const ratingLabel = displayedStar >= 1 ? RATING_LABEL[displayedStar] : null;

  const resetForm = () => {
    setNameAndBusiness("");
    setPhoneNumber("");
    setStars(0);
    setHoveredStar(0);
    setReview("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (stars < 1) {
      toast.error(t("landing.reviews.stars"));
      return;
    }
    try {
      await createReview.mutateAsync({
        name: nameAndBusiness.trim().slice(0, 100),
        phoneNumber: phoneNumber.trim(),
        stars,
        review: review.trim(),
      });
      toast.success(t("landing.reviews.submitSuccess"));
      onOpenChange(false);
      resetForm();
    } catch {
      // Error already toasted by axios/backend
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-md max-h-[90vh] overflow-y-auto"
        showCloseButton
      >
        <DialogHeader>
          <DialogTitle>How was Poultry360?</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          Your honest words shape what we build next.
        </p>
        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <div
              className="flex justify-center gap-1"
              role="radiogroup"
              aria-label="Rate your experience"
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
                        active ? "fill-primary text-primary" : "text-gray-300"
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

          <label className="block">
            <span className="text-sm font-medium text-gray-700">
              Name or business
            </span>
            <Input
              value={nameAndBusiness}
              onChange={(e) => setNameAndBusiness(e.target.value)}
              placeholder="Ram Thapa — Thapa Poultry"
              className="mt-1.5 h-11"
              maxLength={100}
              required
            />
          </label>

          <label className="block">
            <span className="text-sm font-medium text-gray-700">
              Phone
              <span className="ml-1 text-xs font-normal text-muted-foreground">
                (optional)
              </span>
            </span>
            <Input
              type="tel"
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              placeholder="98XXXXXXXX"
              className="mt-1.5 h-11"
              maxLength={30}
            />
          </label>

          <label className="block">
            <span className="text-sm font-medium text-gray-700">
              Your review
            </span>
            <textarea
              value={review}
              onChange={(e) => setReview(e.target.value)}
              placeholder="What works. What doesn't. What you'd fix first."
              className="mt-1.5 block min-h-[100px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20"
              minLength={10}
              maxLength={2000}
              required
            />
          </label>

          <Button
            type="submit"
            className="w-full bg-primary hover:bg-primary/90 text-primary-foreground"
            disabled={createReview.isPending || stars === 0}
          >
            {createReview.isPending ? "Sending" : t("landing.reviews.submit")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
