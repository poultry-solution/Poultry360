-- Chick cost settings on hatchery parent batches. Additive only (nullable).
ALTER TABLE "public"."HatcheryBatch" ADD COLUMN "plannedSellAgeWeeks" INTEGER;
ALTER TABLE "public"."HatcheryBatch" ADD COLUMN "expectedSpentBirdValue" DECIMAL(14,2);
