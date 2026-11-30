"use client";

import { useState } from "react";
import Link from "next/link";
import { Star } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/common/components/ui/button";
import { Input } from "@/common/components/ui/input";
import { useI18n } from "@/i18n/useI18n";
import { useCreateLandingReview } from "@/fetchers/public/reviewQueries";

const RATING_LABEL: Record<number, string> = {
  1: "That's not good enough.",
  2: "We'll do better.",
  3: "Thanks — what should we fix?",
  4: "Glad to hear it.",
  5: "You made our day.",
};

export default function ReviewForm() {
  const { t } = useI18n();
  const createReview = useCreateLandingReview();
  const [stars, setStars] = useState(0);
  const [hoveredStar, setHoveredStar] = useState(0);
  const [nameAndBusiness, setNameAndBusiness] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [feedback, setFeedback] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const displayedStar = hoveredStar || stars;
  const ratingLabel = displayedStar >= 1 ? RATING_LABEL[displayedStar] : " ";

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (stars < 1) {
      toast.error("Please tap a star rating");
      return;
    }
    const nameValue = nameAndBusiness.trim();
    const feedbackValue = feedback.trim();
    if (nameValue.length === 0 || feedbackValue.length < 10) {
      toast.error("Add your name and a few words of feedback");
      return;
    }
    try {
      await createReview.mutateAsync({
        name: nameValue.slice(0, 100),
        phoneNumber: phoneNumber.trim(),
        stars,
        review: feedbackValue,
      });
      setSubmitted(true);
    } catch {
      // axios interceptor surfaces the error toast
    }
  };

  const resetForAnother = () => {
    setStars(0);
    setHoveredStar(0);
    setNameAndBusiness("");
    setPhoneNumber("");
    setFeedback("");
    setSubmitted(false);
  };

  return (
    <div className="min-h-[100dvh] bg-gradient-to-b from-emerald-50/60 via-background to-background text-foreground antialiased">
      <style>{`
        @keyframes p360-rise {
          from { opacity: 0; transform: translateY(6px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .p360-rise { animation: p360-rise 420ms ease-out both; }
        @keyframes p360-star-set {
          0% { transform: scale(1); }
          40% { transform: scale(1.18); }
          100% { transform: scale(1); }
        }
        .p360-star-set { animation: p360-star-set 240ms cubic-bezier(.34,1.56,.64,1); }
      `}</style>

      <main className="mx-auto flex min-h-[100dvh] max-w-xl flex-col px-5 py-5 sm:px-10 sm:py-12">
        <header className="flex items-center justify-between">
          <Link
            href="/"
            className="font-[family-name:var(--font-caveat)] text-2xl leading-none text-primary transition-opacity hover:opacity-70 sm:text-3xl"
          >
            Poultry360
          </Link>
          <span className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground sm:text-xs">
            Reviews
          </span>
        </header>

        {submitted ? (
          <ThankYou onAnother={resetForAnother} />
        ) : (
          <section className="mt-5 flex flex-1 flex-col sm:mt-12">
            <div className="p360-rise">
              <h1 className="text-[1.75rem] font-semibold leading-[1.05] tracking-tight sm:text-5xl">
                How was Poultry360?
              </h1>
              <p className="mt-2 text-sm leading-snug text-muted-foreground sm:mt-4 sm:max-w-lg sm:text-base">
                Your honest words shape what we build next.
              </p>
            </div>

            <form
              onSubmit={handleSubmit}
              className="mt-4 flex flex-1 flex-col gap-4 sm:mt-10 sm:gap-6"
            >
              {/* The one dealt moment: the star picker as the hero gesture. */}
              <div>
                <div
                  className="-ml-1 flex justify-center gap-0.5 sm:justify-start sm:gap-1"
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
                        className="p-1.5 transition-transform duration-150 ease-out hover:-translate-y-0.5 focus:-translate-y-0.5 focus:outline-none sm:p-2"
                      >
                        <Star
                          key={`${value}-${stars === value ? "set" : "idle"}`}
                          strokeWidth={1.25}
                          className={`h-11 w-11 transition-colors duration-150 sm:h-12 sm:w-12 ${
                            active
                              ? `fill-primary text-primary ${value === stars ? "p360-star-set" : ""}`
                              : "text-muted-foreground/40"
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1 h-5 text-center text-sm text-muted-foreground sm:text-left">
                  {ratingLabel}
                </p>
              </div>

              <div className="space-y-3 sm:space-y-4">
                <label className="block">
                  <span className="text-sm font-medium text-foreground">
                    Name or business
                  </span>
                  <Input
                    value={nameAndBusiness}
                    onChange={(event) => setNameAndBusiness(event.target.value)}
                    placeholder="Ram Thapa — Thapa Poultry"
                    className="mt-1.5 h-11 border-border bg-background text-base placeholder:text-muted-foreground/60 focus-visible:border-primary focus-visible:ring-primary/20"
                    maxLength={100}
                    required
                  />
                </label>
                <label className="block">
                  <span className="text-sm font-medium text-foreground">
                    Phone
                    <span className="ml-1 text-xs font-normal text-muted-foreground">
                      (private, for verification)
                    </span>
                  </span>
                  <Input
                    type="tel"
                    value={phoneNumber}
                    onChange={(event) => setPhoneNumber(event.target.value)}
                    placeholder="98XXXXXXXX"
                    className="mt-1.5 h-11 border-border bg-background text-base placeholder:text-muted-foreground/60 focus-visible:border-primary focus-visible:ring-primary/20"
                    maxLength={30}
                    required
                  />
                </label>
                <label className="block">
                  <span className="text-sm font-medium text-foreground">
                    Your review
                  </span>
                  <textarea
                    value={feedback}
                    onChange={(event) => setFeedback(event.target.value)}
                    placeholder="What works. What doesn't. What you'd fix first."
                    className="mt-1.5 block min-h-[96px] w-full resize-y rounded-md border border-border bg-background px-3 py-2 text-base leading-relaxed placeholder:text-muted-foreground/60 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 sm:min-h-[140px]"
                    minLength={10}
                    maxLength={2000}
                    required
                  />
                </label>
              </div>

              <div className="mt-auto flex items-center justify-between gap-3 pt-2">
                <p className="text-xs text-muted-foreground sm:text-sm">
                  Built for Nepal&apos;s poultry farmers, dealers &amp;
                  hatcheries.
                </p>
                <Button
                  type="submit"
                  className="h-11 rounded-full bg-primary px-6 text-sm font-medium text-primary-foreground shadow-none transition-transform duration-150 hover:-translate-y-0.5 hover:bg-primary active:translate-y-0 sm:h-12 sm:px-8"
                  disabled={createReview.isPending}
                >
                  {createReview.isPending ? "Sending" : "Send review"}
                </Button>
              </div>
            </form>
          </section>
        )}
      </main>
    </div>
  );
}

function ThankYou({ onAnother }: { onAnother: () => void }) {
  return (
    <section className="mt-12 flex flex-1 flex-col sm:mt-24">
      <div className="p360-rise">
        <h1 className="text-[2rem] font-semibold leading-tight tracking-tight text-primary sm:text-5xl">
          Thank you.
        </h1>
        <p className="mt-4 max-w-md text-sm leading-relaxed text-muted-foreground sm:mt-6 sm:text-lg">
          We read every review before it goes up. You&apos;ll see it on the
          homepage once it&apos;s approved.
        </p>
      </div>

      <div className="mt-8 flex flex-wrap items-center gap-5 sm:mt-12 sm:gap-6">
        <Button
          onClick={onAnother}
          className="h-11 rounded-full bg-primary px-6 text-sm font-medium text-primary-foreground shadow-none transition-transform duration-150 hover:-translate-y-0.5 hover:bg-primary active:translate-y-0 sm:h-12 sm:px-8"
        >
          Leave another
        </Button>
        <Link
          href="/"
          className="text-sm text-foreground underline underline-offset-4 decoration-muted-foreground/40 transition-colors hover:decoration-primary"
        >
          Back to homepage
        </Link>
      </div>
    </section>
  );
}
