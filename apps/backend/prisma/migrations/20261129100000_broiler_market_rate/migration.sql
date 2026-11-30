-- Broiler "Bird cost": market rate per kg typed by the farmer. Additive only (nullable).
ALTER TABLE "Batch" ADD COLUMN "marketRatePerKg" DECIMAL(10,2),
ADD COLUMN "marketRateDate" TIMESTAMP(3);
