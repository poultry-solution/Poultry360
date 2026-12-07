import { NextFunction, Request, Response } from "express";
import { isAssistantGloballyEnabled } from "../config/assistantGate";
import {
  ACCOUNT_FEATURE_KEYS,
  type AccountFeatureKey,
} from "../services/accountFeatureService";
import { requireAccountFeature } from "./accountFeatureMiddleware";

/**
 * Composed access gate for the AI assistant endpoint.
 *
 * Order matters:
 *   1. 401 if no userId (defence in depth — authMiddleware normally runs first).
 *   2. 404 if the platform-wide env flag is off, so disabled accounts cannot
 *      infer the feature exists.
 *   3. Delegate to requireAccountFeature(AI_ASSISTANT) for the 403 shape when
 *      an account has the feature switched off by admin.
 */
const AI_ASSISTANT: AccountFeatureKey = ACCOUNT_FEATURE_KEYS.AI_ASSISTANT;
const requireAiAssistantFeature = requireAccountFeature(AI_ASSISTANT);

export const assistantAccessMiddleware = (
  req: Request,
  res: Response,
  next: NextFunction
): any => {
  if (!req.userId) return res.status(401).json({ message: "Unauthorized" });

  if (!isAssistantGloballyEnabled()) {
    return res.status(404).json({ code: "ASSISTANT_FEATURE_DISABLED" });
  }

  return requireAiAssistantFeature(req, res, next);
};
