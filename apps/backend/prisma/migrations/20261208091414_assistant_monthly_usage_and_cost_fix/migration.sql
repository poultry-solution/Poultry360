-- gen_random_uuid() is built-in since Postgres 13; pgcrypto provides it on
-- older versions. Harmless safety net — IF NOT EXISTS is a no-op when
-- already available.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- CreateTable
CREATE TABLE "public"."AssistantMonthlyUsage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "yearMonth" TEXT NOT NULL,
    "costCents" INTEGER NOT NULL DEFAULT 0,
    "tokensIn" INTEGER NOT NULL DEFAULT 0,
    "tokensOut" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssistantMonthlyUsage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AssistantMonthlyUsage_userId_yearMonth_idx" ON "public"."AssistantMonthlyUsage"("userId", "yearMonth");

-- CreateIndex
CREATE UNIQUE INDEX "AssistantMonthlyUsage_userId_yearMonth_key" ON "public"."AssistantMonthlyUsage"("userId", "yearMonth");

-- Backfill 1/2: correct the 100x-inflated costCents on every existing
-- conversation. Phase 6a cost math fix (orchestrator was dividing
-- millicents by 10 instead of 1000). Must run BEFORE the monthly ledger
-- seed below.
UPDATE "public"."AssistantConversation"
   SET "costCents" = ROUND("costCents"::numeric / 100.0)::int;

-- Backfill 2/2: seed the monthly ledger from the now-corrected
-- conversation totals so this month's remaining cap is accurate the
-- moment this migration applies.
INSERT INTO "public"."AssistantMonthlyUsage"
  ("id", "userId", "yearMonth", "costCents", "tokensIn", "tokensOut", "createdAt", "updatedAt")
SELECT
  gen_random_uuid()::text,
  "userId",
  to_char("createdAt" AT TIME ZONE 'UTC', 'YYYY-MM'),
  SUM("costCents"),
  SUM("tokensIn"),
  SUM("tokensOut"),
  NOW(),
  NOW()
FROM "public"."AssistantConversation"
GROUP BY "userId", to_char("createdAt" AT TIME ZONE 'UTC', 'YYYY-MM');
