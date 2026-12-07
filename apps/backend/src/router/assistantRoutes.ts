import { Router } from "express";
import { UserRole } from "@prisma/client";
import {
  deleteCurrent,
  getAccess,
  getCurrent,
  postChat,
  postMessageFeedback,
} from "../controller/assistantController";
import { postDebugInvoke } from "../controller/assistantDebugController";
import { authMiddleware } from "../middelware/middelware";
import { assistantAccessMiddleware } from "../middelware/assistantAccessMiddleware";
import { assistantChatLimiter } from "../middelware/assistantRateLimiter";

const router = Router();

router.use((req, res, next) => authMiddleware(req, res, next));

// Access probe — MUST NOT run through assistantAccessMiddleware. Always 200
// with a boolean; the widget silently hides when enabled=false.
router.get("/access", getAccess);

router.post("/chat", assistantAccessMiddleware, assistantChatLimiter, postChat);
router.get("/current", assistantAccessMiddleware, getCurrent);
router.delete("/current", assistantAccessMiddleware, deleteCurrent);
router.post("/messages/:id/feedback", assistantAccessMiddleware, postMessageFeedback);

// Dev-only tool-invocation endpoint. Not attached in production builds;
// additionally guarded by SUPER_ADMIN auth even in dev. See
// controller/assistantDebugController.ts for the impersonation contract.
if (process.env.NODE_ENV !== "production") {
  router.post(
    "/_debug/invoke",
    (req, res, next) => authMiddleware(req, res, next, [UserRole.SUPER_ADMIN]),
    postDebugInvoke
  );
}

export default router;
