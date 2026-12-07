import { Router } from "express";
import { UserRole } from "@prisma/client";
import { postChatStub } from "../controller/assistantController";
import { postDebugInvoke } from "../controller/assistantDebugController";
import { authMiddleware } from "../middelware/middelware";
import { assistantAccessMiddleware } from "../middelware/assistantAccessMiddleware";

const router = Router();

router.use((req, res, next) => authMiddleware(req, res, next));
router.post("/chat", assistantAccessMiddleware, postChatStub);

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
