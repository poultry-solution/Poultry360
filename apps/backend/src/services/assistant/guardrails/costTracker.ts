import prisma from "../../../utils/prisma";
import { currentUtcYearMonth } from "../conversationService";

/**
 * Per-business monthly cost cap for the AI assistant.
 *
 * Phase 6a: source of truth moved from `AssistantConversation.costCents`
 * (which vanishes when a dealer taps "+ New chat" and we DELETE /current)
 * to the dedicated `AssistantMonthlyUsage` ledger — one row per owner per
 * UTC calendar month. Staff share the owner's quota (matches Phase 4).
 *
 * Cap value comes from `ASSISTANT_MONTHLY_CENTS_CAP` env (default 2000¢ =
 * $20). A single env knob for v1; per-business overrides can land later.
 */

const DEFAULT_CAP_CENTS = 2000;

function getCapCents(): number {
  const raw = process.env.ASSISTANT_MONTHLY_CENTS_CAP;
  if (!raw) return DEFAULT_CAP_CENTS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_CAP_CENTS;
  return Math.floor(parsed);
}

/** This month's spend for the owner, from the durable ledger. */
export async function getMonthlyCostCents(userId: string): Promise<number> {
  const row = await prisma.assistantMonthlyUsage.findUnique({
    where: { userId_yearMonth: { userId, yearMonth: currentUtcYearMonth() } },
    select: { costCents: true },
  });
  return row?.costCents ?? 0;
}

export interface CapStatus {
  over: boolean;
  usedCents: number;
  capCents: number;
}

export async function isOverMonthlyCap(userId: string): Promise<CapStatus> {
  const capCents = getCapCents();
  const usedCents = await getMonthlyCostCents(userId);
  return { over: usedCents >= capCents, usedCents, capCents };
}

/**
 * Returns true when the usage transitions from <80% to >=80% this call.
 * Caller is responsible for writing the audit row — we don't take a `req`
 * here so this service stays HTTP-agnostic.
 *
 * Idempotency is the caller's concern (one audit per owner per month). The
 * controller consults `businessAudit` for existing ASSISTANT_COST_THRESHOLD_80
 * rows before writing.
 */
export function justCrossed80Percent(prevCents: number, nowCents: number, capCents: number): boolean {
  const threshold = Math.floor(capCents * 0.8);
  return prevCents < threshold && nowCents >= threshold;
}
