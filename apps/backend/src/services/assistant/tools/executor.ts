import { getToolByName } from "./registry";
import { TOOL_ERROR_CODES, type ToolContext, type ToolResult } from "./types";

/**
 * Execute a registered tool by name with raw args and a trusted context.
 *
 * Contract:
 *   - Looks up the tool — missing → TOOL_NOT_FOUND.
 *   - Rejects if the caller's role is not in `tool.roles` →
 *     TOOL_NOT_ALLOWED_FOR_ROLE.
 *   - zod-validates `rawArgs` against the tool's schema — INVALID_ARGS on fail,
 *     with the raw zod issues attached.
 *   - Calls the handler inside try/catch. Thrown errors become
 *     TOOL_HANDLER_ERROR; handlers that explicitly return `{ok:false,...}`
 *     pass through verbatim.
 *   - Always returns a `ToolResult`. Never throws.
 */
export async function executeTool(
  name: string,
  rawArgs: unknown,
  ctx: ToolContext
): Promise<ToolResult> {
  const tool = getToolByName(name);
  if (!tool) {
    return {
      ok: false,
      error: {
        code: TOOL_ERROR_CODES.TOOL_NOT_FOUND,
        message: `Unknown tool "${name}"`,
      },
    };
  }

  if (!tool.roles.includes(ctx.role)) {
    return {
      ok: false,
      error: {
        code: TOOL_ERROR_CODES.TOOL_NOT_ALLOWED_FOR_ROLE,
        message: `Tool "${name}" is not available for role ${ctx.role}`,
      },
    };
  }

  const parsed = tool.schema.safeParse(rawArgs);
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: TOOL_ERROR_CODES.INVALID_ARGS,
        message: "Invalid arguments",
        details: parsed.error.issues,
      },
    };
  }

  // Dev-time defense-in-depth check: scope anchor must be populated. Every
  // service relies on `ctx.userId` as its tenant key. If a caller ever built
  // a context without it, services would query unscoped and leak across
  // tenants. This is an invariant the controller guarantees; the warning
  // just catches regressions early.
  assertCtxScoped(name, ctx);

  try {
    const result = await tool.handler(ctx, parsed.data);

    // Allow handlers to return a pre-shaped ToolResult OR a raw data value.
    if (
      result &&
      typeof result === "object" &&
      "ok" in (result as object) &&
      typeof (result as any).ok === "boolean"
    ) {
      return result as ToolResult;
    }

    return { ok: true, data: result };
  } catch (error: any) {
    console.error(`Tool "${name}" handler threw:`, error);
    return {
      ok: false,
      error: {
        code: TOOL_ERROR_CODES.TOOL_HANDLER_ERROR,
        message: error?.message ?? "Tool handler failed",
      },
    };
  }
}

function assertCtxScoped(toolName: string, ctx: ToolContext): void {
  const missing: string[] = [];
  if (!ctx.userId) missing.push("userId");
  if (!ctx.role) missing.push("role");
  if (!ctx.actorType) missing.push("actorType");
  if (missing.length === 0) return;
  // In production: log loudly. We don't throw — keeping the service's own
  // scope-first rule (see services/assistant/README.md) as the authoritative
  // defense. This warning catches controller regressions that produce an
  // under-populated ctx.
  console.error(
    `[assistant] tool "${toolName}" called with un-scoped ctx; missing: ${missing.join(", ")}`,
  );
}
