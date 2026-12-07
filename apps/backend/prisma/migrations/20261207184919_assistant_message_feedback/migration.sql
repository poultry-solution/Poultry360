-- AlterTable
ALTER TABLE "public"."AssistantMessage" ADD COLUMN     "feedback" INTEGER,
ADD COLUMN     "feedbackAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "AssistantMessage_feedback_idx" ON "public"."AssistantMessage"("feedback");
