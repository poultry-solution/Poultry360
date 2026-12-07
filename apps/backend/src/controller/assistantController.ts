import { Request, Response } from "express";
import { UserRole } from "@prisma/client";
import { z } from "zod";
import { getNepalBsTodayString } from "../utils/nepalBsDate";
import { isAssistantGloballyEnabled } from "../config/assistantGate";
import {
  ACCOUNT_FEATURE_KEYS,
  isAccountFeatureEnabled,
} from "../services/accountFeatureService";
import prisma from "../utils/prisma";
import {
  OpenAiKeyMissingError,
  runOrchestrator,
} from "../services/assistant/orchestrator";
import {
  deleteCurrentConversation,
  loadCurrentConversation,
} from "../services/assistant/conversationService";
import {
  getMonthlyCostCents,
  isOverMonthlyCap,
  justCrossed80Percent,
} from "../services/assistant/guardrails/costTracker";
import { CircuitOpenError } from "../services/assistant/guardrails/circuitBreaker";
import { writeBusinessAudit } from "../services/businessAuditService";
import type { ToolContext } from "../services/assistant/tools/types";

const COST_THRESHOLD_80_ACTION = "ASSISTANT_COST_THRESHOLD_80";

/**
 * Build the trusted actor identity from the authenticated request. Shared by
 * all per-actor endpoints so the "actor" key (owner vs each staff member)
 * stays consistent across chat / current / delete.
 */
function actorFromRequest(req: Request) {
  return {
    userId: req.userId!,
    role: req.role as UserRole,
    actorType: (req.actorType ?? "USER") as "USER" | "STAFF",
    staffUserId: req.staffUserId,
    businessId: req.businessId,
  };
}

/**
 * GET /api/v1/assistant/access
 *
 * Always 200 with `{ enabled: boolean }` — never 403/404 — so the frontend
 * widget can silently hide instead of rendering an error. This endpoint is
 * intentionally NOT behind `assistantAccessMiddleware`; the whole point is
 * to tell the caller whether the gate is open.
 */
export const getAccess = async (req: Request, res: Response): Promise<any> => {
  try {
    if (!req.userId) {
      return res.status(200).json({ enabled: false });
    }
    if (!isAssistantGloballyEnabled()) {
      return res.status(200).json({ enabled: false });
    }
    const accountEnabled = await isAccountFeatureEnabled(
      req.userId,
      ACCOUNT_FEATURE_KEYS.AI_ASSISTANT,
    );
    return res.status(200).json({ enabled: accountEnabled });
  } catch (error) {
    console.error("assistant access check:", error);
    // Fail closed — if anything blew up, hide the feature.
    return res.status(200).json({ enabled: false });
  }
};

/**
 * GET /api/v1/assistant/current
 *
 * Returns the actor's single active conversation and its messages for
 * widget hydration. `conversation` is null when none exists.
 */
export const getCurrent = async (req: Request, res: Response): Promise<any> => {
  try {
    const result = await loadCurrentConversation(actorFromRequest(req));
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    console.error("assistant current load:", error);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * DELETE /api/v1/assistant/current
 *
 * Hard-deletes the actor's current conversation (cascades to messages).
 * Idempotent — a second call just returns `{ deletedId: null }`.
 */
export const deleteCurrent = async (req: Request, res: Response): Promise<any> => {
  try {
    const result = await deleteCurrentConversation(actorFromRequest(req));
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    console.error("assistant current delete:", error);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * POST /api/v1/assistant/messages/:id/feedback
 *
 * Record or clear a 👍 / 👎 on a single assistant text message.
 *
 * Scope: the message must belong to a conversation owned by req.userId (the
 * owner id for both owners and staff). Unknown ids and other-user ids both
 * return 404 — never 403 — so an adversary can't enumerate message ids.
 * Only `role === "assistant"` messages with a `text` content type are
 * feedbackable; tool bookkeeping turns are rejected with 400.
 */
const FEEDBACK_BODY = z
  .object({ value: z.union([z.literal(1), z.literal(-1), z.null()]) })
  .strict();

export const postMessageFeedback = async (
  req: Request,
  res: Response,
): Promise<any> => {
  const parsed = FEEDBACK_BODY.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: parsed.error.issues[0]?.message || "Invalid feedback payload",
    });
  }

  try {
    const { id } = req.params;
    const message = await prisma.assistantMessage.findUnique({
      where: { id },
      select: {
        id: true,
        role: true,
        content: true,
        conversation: { select: { userId: true } },
      },
    });

    if (!message || message.conversation.userId !== req.userId) {
      return res.status(404).json({
        success: false,
        code: "MESSAGE_NOT_FOUND",
        message: "Message not found",
      });
    }

    const contentType =
      typeof message.content === "object" && message.content !== null
        ? (message.content as { type?: string }).type
        : undefined;
    if (message.role !== "assistant" || contentType !== "text") {
      return res.status(400).json({
        success: false,
        code: "MESSAGE_NOT_FEEDBACKABLE",
        message: "Only assistant text messages accept feedback",
      });
    }

    const next = parsed.data.value;
    await prisma.assistantMessage.update({
      where: { id: message.id },
      data: {
        feedback: next,
        feedbackAt: next === null ? null : new Date(),
      },
    });

    return res.status(200).json({
      success: true,
      data: { id: message.id, feedback: next },
    });
  } catch (error) {
    console.error("assistant feedback:", error);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

/**
 * POST /api/v1/assistant/chat
 *
 * Phase 4: no `conversationId` in the body — there's only ever one active
 * conversation per actor, resolved server-side.
 */
const CHAT_BODY = z
  .object({
    message: z.string().trim().min(1, "message is required"),
  })
  .strict();

export const postChat = async (
  req: Request,
  res: Response,
): Promise<any> => {
  const parsed = CHAT_BODY.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: parsed.error.issues[0]?.message || "Invalid chat payload",
    });
  }

  const ctx: ToolContext = {
    userId: req.userId!,
    role: req.role as UserRole,
    businessId: req.businessId,
    actorType: req.actorType ?? "USER",
    staffUserId: req.staffUserId,
    staffPermissions: req.staffPermissions,
    now: new Date(),
    todayBs: getNepalBsTodayString(),
  };

  // Cost cap check — before we spend tokens. Per-owner monthly budget.
  const capStatusBefore = await isOverMonthlyCap(req.userId!);
  if (capStatusBefore.over) {
    return res.status(503).json({
      success: false,
      code: "ASSISTANT_BUDGET_REACHED",
      message: "Your business reached this month's AI budget. Ask your admin.",
    });
  }

  try {
    const result = await runOrchestrator({
      ctx,
      userMessage: parsed.data.message,
    });

    // After a successful turn, see if we just crossed 80% for the first
    // time this month. Idempotent via an existence check on BusinessAudit.
    await maybeWarn80Percent(req, capStatusBefore.usedCents, capStatusBefore.capCents);

    return res.status(200).json({ success: true, data: result });
  } catch (error: any) {
    if (error instanceof OpenAiKeyMissingError) {
      console.error("assistant chat:", error.message);
      return res.status(503).json({
        success: false,
        code: "ASSISTANT_UNAVAILABLE",
        message: "Assistant is not configured on this environment.",
      });
    }
    if (error instanceof CircuitOpenError) {
      return res.status(503).json({
        success: false,
        code: "ASSISTANT_UNAVAILABLE",
        message: "Assistant is briefly unavailable. Try again in a few minutes.",
      });
    }
    if (isOpenAiUpstreamError(error)) {
      console.error("assistant chat upstream:", error?.name, error?.message);
      return res.status(503).json({
        success: false,
        code: "ASSISTANT_UNAVAILABLE",
        message: "Assistant is busy. Please try again shortly.",
      });
    }
    console.error("assistant chat error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

async function maybeWarn80Percent(
  req: Request,
  prevCents: number,
  capCents: number,
): Promise<void> {
  try {
    const nowCents = await getMonthlyCostCents(req.userId!);
    if (!justCrossed80Percent(prevCents, nowCents, capCents)) return;

    // Idempotent: one warning per owner per calendar month.
    const monthStart = new Date(
      Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1),
    );
    const existing = await prisma.businessAuditLog.findFirst({
      where: {
        accountOwnerId: req.userId!,
        action: COST_THRESHOLD_80_ACTION,
        createdAt: { gte: monthStart },
      },
      select: { id: true },
    });
    if (existing) return;

    await writeBusinessAudit(req, {
      action: COST_THRESHOLD_80_ACTION,
      targetType: "AssistantCostCap",
      targetId: req.userId!,
      description: `Assistant monthly spend crossed 80% (used ${nowCents}¢ of ${capCents}¢).`,
      businessType: req.role ?? "ACCOUNT",
      metadata: { usedCents: nowCents, capCents },
    });
  } catch (error) {
    console.error("assistant cost warn:", error);
  }
}

function isOpenAiUpstreamError(error: any): boolean {
  if (!error) return false;
  const name = error?.name ?? "";
  const status: number | undefined = error?.status;
  if (
    name === "APIConnectionError" ||
    name === "APIConnectionTimeoutError" ||
    name === "APIError"
  )
    return true;
  // 5xx: OpenAI side. 401/403: key/scope/billing on our side, but from the
  // dealer's perspective the service is unavailable, not malformed input.
  // 429: rate-limited or quota exhausted — same user-facing shape.
  if (typeof status === "number") {
    if (status >= 500 && status < 600) return true;
    if (status === 401 || status === 403 || status === 429) return true;
  }
  return false;
}
