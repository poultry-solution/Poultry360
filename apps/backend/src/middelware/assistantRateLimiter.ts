import type { Request } from "express";
import rateLimit from "express-rate-limit";

/**
 * 100 messages per rolling 24h per actor on `POST /assistant/chat`.
 *
 * Key = `${req.userId}:${req.staffUserId ?? "owner"}` so an owner and each
 * staff member get their own quota. Must run AFTER `authMiddleware` so the
 * key fields are populated — the route composes them in that order.
 *
 * Returns 429 with a specific user-facing code so the widget can show a
 * clear message instead of the generic "try again shortly".
 */
export const assistantChatLimiter = rateLimit({
  windowMs: 24 * 60 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === "test",
  keyGenerator: (req: Request) => {
    const owner = req.userId ?? "anon";
    const staff = req.staffUserId ?? "owner";
    return `${owner}:${staff}`;
  },
  message: {
    code: "ASSISTANT_RATE_LIMITED",
    message: "You've asked 100 questions today. Come back tomorrow.",
  },
});
