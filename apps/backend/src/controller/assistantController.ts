import { Request, Response } from "express";
import { UserRole } from "@prisma/client";
import { z } from "zod";
import { getNepalBsTodayString } from "../utils/nepalBsDate";
import { isAssistantGloballyEnabled } from "../config/assistantGate";
import {
  ACCOUNT_FEATURE_KEYS,
  isAccountFeatureEnabled,
} from "../services/accountFeatureService";
import {
  OpenAiKeyMissingError,
  runOrchestrator,
} from "../services/assistant/orchestrator";
import {
  deleteCurrentConversation,
  loadCurrentConversation,
} from "../services/assistant/conversationService";
import type { ToolContext } from "../services/assistant/tools/types";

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

  try {
    const result = await runOrchestrator({
      ctx,
      userMessage: parsed.data.message,
    });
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
