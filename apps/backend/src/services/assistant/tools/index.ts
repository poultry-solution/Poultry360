/**
 * Single import path that forces every tool module to load. Each tool file
 * calls `registerTool(...)` at top level, so merely importing it is enough —
 * the side effects populate the registry.
 *
 * Add new tool imports here as they ship. If a tool is not imported from this
 * file, `executeTool` will return TOOL_NOT_FOUND for it.
 */

// Shared tools (available to multiple roles).
import "./shared/resolve_date_range";

// Dealer tools.
import "./dealer/get_profit_loss";
