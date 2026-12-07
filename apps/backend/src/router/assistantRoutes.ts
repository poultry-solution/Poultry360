import { Router } from "express";
import { postChatStub } from "../controller/assistantController";
import { authMiddleware } from "../middelware/middelware";
import { assistantAccessMiddleware } from "../middelware/assistantAccessMiddleware";

const router = Router();

router.use((req, res, next) => authMiddleware(req, res, next));
router.post("/chat", assistantAccessMiddleware, postChatStub);

export default router;
