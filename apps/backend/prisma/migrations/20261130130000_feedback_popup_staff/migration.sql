-- AlterTable: StaffUser — track the feedback popup state per staff identity,
-- never shared with the owner (otherwise one staff dismissing the popup would
-- silence it for everyone sharing the owner account).
ALTER TABLE "StaffUser"
  ADD COLUMN "feedbackPopupDismissedAt" TIMESTAMP(3),
  ADD COLUMN "feedbackReviewSubmittedAt" TIMESTAMP(3);

-- AlterTable: LandingReview — record which staff identity submitted the
-- review (if any). userId remains the owner (the tenant); staffUserId is the
-- actual author when the popup was triggered by a staff account.
ALTER TABLE "LandingReview"
  ADD COLUMN "staffUserId" TEXT;

-- AddForeignKey
ALTER TABLE "LandingReview"
  ADD CONSTRAINT "LandingReview_staffUserId_fkey"
  FOREIGN KEY ("staffUserId") REFERENCES "StaffUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "LandingReview_staffUserId_idx" ON "LandingReview"("staffUserId");
