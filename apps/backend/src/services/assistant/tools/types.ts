import { StaffPermission, UserRole } from "@prisma/client";
import type { z } from "zod";

/**
 * Trusted execution context for a tool, built once per request by the
 * executor's caller from the authenticated session. The LLM (or any
 * untrusted caller) cannot influence any field here — scope is server-side.
 */
export interface ToolContext {
  userId: string;
  role: UserRole;
  businessId?: string;
  actorType: "USER" | "STAFF";
  /** Staff identity when actorType === "STAFF"; used for conversation attribution. */
  staffUserId?: string;
  /** Operational permissions for the staff member; undefined for owner. */
  staffPermissions?: StaffPermission[];
  now: Date;
  /** Today's BS calendar day as "YYYY-MM-DD" in Nepal wall-clock time. */
  todayBs: string;
}

/**
 * Discriminated union every tool handler effectively returns. The executor
 * normalises thrown errors into the `{ok: false}` branch, so callers of
 * `executeTool` never have to try/catch.
 */
export type ToolResult<T = unknown> =
  | { ok: true; data: T }
  | {
      ok: false;
      error: {
        code: string;
        message: string;
        details?: unknown;
      };
    };

/**
 * A tool is just data: name + description + role restriction + a zod schema
 * for its args + the handler. There is no base class or framework.
 */
export interface Tool<Args = any, Data = any> {
  name: string;
  description: string;
  roles: UserRole[];
  schema: z.ZodType<Args>;
  handler: (
    ctx: ToolContext,
    args: Args
  ) => Promise<Data | ToolResult<Data>>;
}

/** Canonical error codes used by the executor. */
export const TOOL_ERROR_CODES = {
  TOOL_NOT_FOUND: "TOOL_NOT_FOUND",
  TOOL_NOT_ALLOWED_FOR_ROLE: "TOOL_NOT_ALLOWED_FOR_ROLE",
  INVALID_ARGS: "INVALID_ARGS",
  TOOL_HANDLER_ERROR: "TOOL_HANDLER_ERROR",
} as const;
