import prisma from "../../../utils/prisma";

/**
 * Per-business monthly cost cap for the AI assistant.
 *
 * Budget is tracked on `AssistantConversation.costCents`, summed per owner
 * (userId) for the current calendar month (UTC). Staff share the owner's
 * quota — this matches the Phase 4 "one business, one chat" mental model.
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

function startOfMonthUtc(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/** Sum of costCents for the owner's conversations this calendar month. */
export async function getMonthlyCostCents(userId: string): Promise<number> {
  const result = await prisma.assistantConversation.aggregate({
    where: { userId, createdAt: { gte: startOfMonthUtc() } },
    _sum: { costCents: true },
  });
  return result._sum.costCents ?? 0;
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
