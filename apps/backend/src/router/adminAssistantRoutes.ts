import { Router } from "express";
import { UserRole } from "@prisma/client";
import {
  getConversationDetail,
  getStats,
  listConversations,
} from "../controller/adminAssistantController";
import { authMiddleware } from "../middelware/middelware";

const router = Router();

// Every route in this file requires SUPER_ADMIN.
router.use((req, res, next) => authMiddleware(req, res, next, [UserRole.SUPER_ADMIN]));

router.get("/stats", getStats);
router.get("/conversations", listConversations);
router.get("/conversations/:id", getConversationDetail);

export default router;
