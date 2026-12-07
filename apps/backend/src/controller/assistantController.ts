import { Request, Response } from "express";
import { UserRole } from "@prisma/client";
import { z } from "zod";
import { getNepalBsTodayString } from "../utils/nepalBsDate";
import {
  OpenAiKeyMissingError,
  runOrchestrator,
} from "../services/assistant/orchestrator";
import type { ToolContext } from "../services/assistant/tools/types";

const BODY = z.object({
  message: z.string().trim().min(1, "message is required"),
  conversationId: z.string().uuid().optional(),
});

/**
 * POST /api/v1/assistant/chat
 *
 * Real implementation (Phase 2). Builds the trusted ToolContext from the
 * JWT-verified request, runs the orchestrator loop, and maps its failure
 * modes to concrete HTTP responses.
 *
 * Access is already gated by assistantAccessMiddleware (global switch +
 * per-account AI_ASSISTANT flag) by the time we're here, so we focus on
 * body shape and orchestrator errors.
 */
export const postChat = async (
  req: Request,
  res: Response
): Promise<any> => {
  const parsed = BODY.safeParse(req.body);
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
      conversationId: parsed.data.conversationId,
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
