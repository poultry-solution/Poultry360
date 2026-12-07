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
import "./shared/find_customer_by_name";
import "./shared/find_supplier_by_name";

// Dealer tools.
import "./dealer/get_profit_loss";
import "./dealer/get_sales_summary";
import "./dealer/get_purchase_summary";
import "./dealer/get_cash_balance";
import "./dealer/get_pending_dues";
import "./dealer/get_customer_statement";
import "./dealer/get_supplier_statement";
import "./dealer/get_inventory_snapshot";
import "./dealer/get_sales_trend";
import "./dealer/get_purchase_trend";
import "./dealer/get_profit_trend";
