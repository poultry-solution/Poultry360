import { Request, Response } from "express";
import { UserRole } from "@prisma/client";
import { z } from "zod";
import prisma from "../utils/prisma";
import { getNepalBsTodayString } from "../utils/nepalBsDate";
import { executeTool } from "../services/assistant/tools/executor";
import type { ToolContext } from "../services/assistant/tools/types";

// Side-effect import: force every tool to register itself before the first
// invocation. See services/assistant/tools/index.ts.
import "../services/assistant/tools";

/**
 * Dev-only debug endpoint for invoking any registered tool by name.
 *
 * Route mounting at /assistant/_debug/invoke is guarded by TWO gates:
 *   1. NODE_ENV !== "production" at route-registration time (see
 *      assistantRoutes.ts) — the handler is never attached in prod.
 *   2. authMiddleware(..., [SUPER_ADMIN]) — only platform admins can call it.
 *
 * `as_user_id` lets a SUPER_ADMIN impersonate any owner-type user so dealer
 * tools (which require role=DEALER) can be exercised without logging in as
 * a dealer. The admin's own JWT is still required; this is testing
 * ergonomics, not an auth bypass.
 */

const BODY = z.object({
  tool_name: z.string().min(1),
  args: z.unknown().optional(),
  as_user_id: z.string().optional(),
});

export const postDebugInvoke = async (
  req: Request,
  res: Response
): Promise<any> => {
  const parsed = BODY.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      message: parsed.error.issues[0]?.message || "Invalid debug invoke payload",
    });
  }

  const { tool_name, args, as_user_id } = parsed.data;

  let ctx: ToolContext;
  if (as_user_id) {
    const impersonated = await prisma.user.findUnique({
      where: { id: as_user_id },
      select: { id: true, role: true },
    });
    if (!impersonated) {
      return res.status(404).json({
        success: false,
        message: `as_user_id ${as_user_id} not found`,
      });
    }
    ctx = {
      userId: impersonated.id,
      role: impersonated.role,
      actorType: "USER",
      now: new Date(),
      todayBs: getNepalBsTodayString(),
    };
  } else {
    ctx = {
      userId: req.userId!,
      role: req.role as UserRole,
      businessId: req.businessId,
      actorType: req.actorType ?? "USER",
      staffUserId: req.staffUserId,
      staffPermissions: req.staffPermissions,
      now: new Date(),
      todayBs: getNepalBsTodayString(),
    };
  }

  const result = await executeTool(tool_name, args ?? {}, ctx);
  return res.status(200).json(result);
};
