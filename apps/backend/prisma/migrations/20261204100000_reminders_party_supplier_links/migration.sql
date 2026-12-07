-- AlterTable
ALTER TABLE "public"."Reminder" ADD COLUMN     "farmerCustomerId" TEXT,
ADD COLUMN     "farmerSupplierId" TEXT,
ADD COLUMN     "hatcherySupplierId" TEXT;

-- CreateIndex
CREATE INDEX "Reminder_farmerCustomerId_idx" ON "public"."Reminder"("farmerCustomerId");

-- CreateIndex
CREATE INDEX "Reminder_farmerSupplierId_idx" ON "public"."Reminder"("farmerSupplierId");

-- CreateIndex
CREATE INDEX "Reminder_hatcherySupplierId_idx" ON "public"."Reminder"("hatcherySupplierId");

-- AddForeignKey
ALTER TABLE "public"."Reminder" ADD CONSTRAINT "Reminder_farmerCustomerId_fkey" FOREIGN KEY ("farmerCustomerId") REFERENCES "public"."Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Reminder" ADD CONSTRAINT "Reminder_farmerSupplierId_fkey" FOREIGN KEY ("farmerSupplierId") REFERENCES "public"."Dealer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Reminder" ADD CONSTRAINT "Reminder_hatcherySupplierId_fkey" FOREIGN KEY ("hatcherySupplierId") REFERENCES "public"."HatcherySupplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

