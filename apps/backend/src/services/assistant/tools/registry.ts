import { UserRole } from "@prisma/client";
import type { Tool } from "./types";

/**
 * Role-aware tool registry. Tools register themselves at module load via
 * `registerTool(...)`. The executor and the (future) LLM prompt-builder
 * read from here.
 *
 * Importing the registry alone does not load any tools — see
 * `./index.ts`, which performs the side-effect imports.
 */

const registry = new Map<string, Tool>();

export function registerTool(tool: Tool): void {
  if (registry.has(tool.name)) {
    throw new Error(`Tool "${tool.name}" is already registered`);
  }
  registry.set(tool.name, tool);
}

/** Raw lookup by name. Role authorisation is the executor's concern. */
export function getToolByName(name: string): Tool | null {
  return registry.get(name) ?? null;
}

/** All tools available to a given role (used by Phase 2 prompt builder). */
export function getToolsForRole(role: UserRole): Tool[] {
  return Array.from(registry.values()).filter((tool) =>
    tool.roles.includes(role)
  );
}
