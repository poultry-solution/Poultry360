-- CreateEnum
CREATE TYPE "LandingReviewSource" AS ENUM ('FORM', 'POPUP');

-- AlterTable: LandingReview — relax identity fields to nullable so the in-app
-- popup can submit without re-asking the logged-in user for their profile.
ALTER TABLE "LandingReview"
  ALTER COLUMN "name" DROP NOT NULL,
  ALTER COLUMN "business" DROP NOT NULL,
  ALTER COLUMN "address" DROP NOT NULL,
  ALTER COLUMN "phoneNumber" DROP NOT NULL,
  ADD COLUMN "suggestions" TEXT,
  ADD COLUMN "problems" TEXT,
  ADD COLUMN "source" "LandingReviewSource" NOT NULL DEFAULT 'FORM',
  ADD COLUMN "userId" TEXT;

-- AddForeignKey
ALTER TABLE "LandingReview"
  ADD CONSTRAINT "LandingReview_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "LandingReview_source_createdAt_idx" ON "LandingReview"("source", "createdAt");
CREATE INDEX "LandingReview_userId_idx" ON "LandingReview"("userId");

-- AlterTable: User — track popup state.
-- feedbackPopupDismissedAt resets after a cooldown (popup reappears);
-- feedbackReviewSubmittedAt is permanent once a user submits via popup.
ALTER TABLE "User"
  ADD COLUMN "feedbackPopupDismissedAt" TIMESTAMP(3),
  ADD COLUMN "feedbackReviewSubmittedAt" TIMESTAMP(3);
