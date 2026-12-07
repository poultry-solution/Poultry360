import { Request, Response } from "express";

/**
 * Phase 0 stub. Proves the auth → global gate → per-user gate → controller
 * chain is wired without any business logic. Real orchestrator lands in
 * Phase 2. No DB writes here; the AssistantConversation/Message tables ship
 * empty until then.
 */
export const postChatStub = async (
  req: Request,
  res: Response
): Promise<any> => {
  const { message, conversationId } = req.body ?? {};

  if (typeof message !== "string" || message.trim().length === 0) {
    return res.status(400).json({ message: "message must be a non-empty string" });
  }
  if (conversationId !== undefined && typeof conversationId !== "string") {
    return res.status(400).json({ message: "conversationId must be a string" });
  }

  return res.json({
    status: "stub",
    code: "ASSISTANT_NOT_IMPLEMENTED",
    message:
      "AI assistant endpoint reachable; implementation pending (Phase 2).",
    userId: req.userId,
    role: req.role,
  });
};
