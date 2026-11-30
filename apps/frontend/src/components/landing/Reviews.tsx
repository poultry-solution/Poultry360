"use client";

import { useState } from "react";
import { Button } from "@/common/components/ui/button";
import { Badge } from "@/common/components/ui/badge";
import { Star, Quote } from "lucide-react";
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
          <div className="grid lg:grid-cols-3 gap-8 mb-12">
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

function ReviewCard({ review }: { review: LandingReview }) {
  const displayName = review.name?.trim() || "Poultry360 user";
  const initial = displayName.charAt(0).toUpperCase() || "?";
  return (
    <div className="relative bg-white rounded-2xl p-8 shadow-xl border border-gray-100 hover:shadow-2xl transition-all duration-300 transform hover:-translate-y-2">
      <div className="absolute -top-4 left-8">
        <div className="w-16 h-16 bg-primary rounded-full flex items-center justify-center">
          <span className="text-primary-foreground font-bold text-xl">
            {initial}
          </span>
        </div>
      </div>
      <div className="flex items-center mb-4 mt-4">
        {[1, 2, 3, 4, 5].map((i) => (
          <Star
            key={i}
            className={`w-5 h-5 ${i <= review.stars ? "text-yellow-400 fill-current" : "text-gray-200"}`}
          />
        ))}
      </div>
      <Quote className="w-8 h-8 text-primary mb-4 opacity-50" />
      <p className="text-gray-700 mb-6 leading-relaxed">
        &ldquo;{review.review}&rdquo;
      </p>
      <div className="border-t border-gray-100 pt-4">
        <h4 className="font-semibold text-gray-900">{displayName}</h4>
        {(review.business || review.address) && (
          <p className="text-sm text-gray-600">
            {review.business || ""}
            {review.business && review.address ? ", " : ""}
            {review.address || ""}
          </p>
        )}
      </div>
    </div>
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
