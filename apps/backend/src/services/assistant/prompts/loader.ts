import { readFileSync } from "fs";
import { join } from "path";
import { UserRole } from "@prisma/client";

/**
 * Prompt loader. Reads markdown prompt files from this directory and caches
 * them at first use. Templates `{{VAR}}` placeholders with runtime values.
 *
 * NOTE: caching persists for the life of the process. Restart the backend
 * after editing a .md file in this folder for the change to take effect.
 *
 * KNOWN: `tsc` does not copy .md files to dist/. Dev (nodemon + ts-node)
 * reads from src/ via __dirname, so it works today. Prod rollout (Phase 7)
 * will need either a postbuild copy step or inlining prompts as string
 * constants — out of scope for Phase 2 dogfood.
 */

const cache = new Map<string, string>();

function readPrompt(name: string): string {
  const cached = cache.get(name);
  if (cached !== undefined) return cached;
  const text = readFileSync(join(__dirname, name), "utf-8");
  cache.set(name, text);
  return text;
}

type TemplateVars = {
  TODAY_BS: string;
  TODAY_AD: string;
  BUSINESS_NAME: string;
};

function render(template: string, vars: TemplateVars): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    const value = (vars as Record<string, string | undefined>)[key];
    return value ?? `{{${key}}}`;
  });
}

const ROLE_PROMPTS: Partial<Record<UserRole, string>> = {
  [UserRole.DEALER]: "system_dealer.md",
};

/**
 * Build the complete system prompt for a role. Returns a single string
 * concatenating shared + role-specific prompts, with all placeholders filled.
 */
export function buildSystemPrompt(role: UserRole, vars: TemplateVars): string {
  const shared = readPrompt("system_shared.md");
  const rolePromptFile = ROLE_PROMPTS[role];
  const parts = [shared];
  if (rolePromptFile) {
    parts.push(readPrompt(rolePromptFile));
  }
  return render(parts.join("\n\n"), vars);
}
