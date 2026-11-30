import type { Metadata } from "next";
import ReviewForm from "@/components/landing/ReviewForm";

export const metadata: Metadata = {
  title: "Share your review | Poultry360",
  description:
    "Share your experience with Poultry360. Your star rating, review, and suggestions help other farmers trust Poultry360.",
  alternates: {
    canonical: "/review",
  },
  robots: { index: false, follow: false },
};

export default function PublicReviewPage() {
  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 to-white">
      <ReviewForm />
    </div>
  );
}
