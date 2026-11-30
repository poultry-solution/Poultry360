import { Router } from "express";
import {
  dismissFeedbackPopup,
  getFeedbackPopupStatus,
  submitFeedbackPopup,
} from "../controller/feedbackPopupController";
import { authMiddleware } from "../middelware/middelware";

const router = Router();

router.use((req, res, next) => authMiddleware(req, res, next));

router.get("/status", getFeedbackPopupStatus);
router.post("/", submitFeedbackPopup);
router.post("/dismiss", dismissFeedbackPopup);

export default router;
