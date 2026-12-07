import type { AssistantConversation, AssistantMessage, UserRole } from "@prisma/client";
import prisma from "../../utils/prisma";
import { createTextCompletion } from "./llm/openai";
import type { MessageContent, StoredMessage } from "./messageContent";

/**
 * Conversation persistence + history-window + summarisation.
 *
 * Phase 2 keeps at most the last HISTORY_LIMIT messages in the LLM prompt.
 * When a conversation grows past that, we fold everything older into a
 * stored summary on the conversation row and only include the last-N
 * verbatim. Summary is regenerated lazily when the window has slid past
 * the point it was last computed for.
 */

const HISTORY_LIMIT = 20;

export async function getOrCreateConversation(params: {
  requestedId?: string;
  userId: string;
  role: UserRole;
  actorType: "USER" | "STAFF";
  staffUserId?: string;
  businessId?: string;
}): Promise<AssistantConversation> {
  if (params.requestedId) {
    const existing = await prisma.assistantConversation.findUnique({
      where: { id: params.requestedId },
    });
    // Scope guard: a conversation only belongs to the owner it was created for.
    // If the id is unknown or mis-targeted, we silently start a fresh one so
    // adversarial IDs leak nothing about other users' conversations.
    if (existing && existing.userId === params.userId) return existing;
  }

  return prisma.assistantConversation.create({
    data: {
      userId: params.userId,
      roleSnapshot: params.role,
      actorStaffId: params.actorType === "STAFF" ? params.staffUserId ?? null : null,
      businessId: params.businessId,
    },
  });
}

/**
 * Insert the next turn for a conversation. `turn` is assigned inside a
 * transaction (SELECT MAX + INSERT) so two concurrent appends never collide
 * on the `(conversationId, turn)` unique index.
 */
export async function appendMessage(params: {
  conversationId: string;
  role: "user" | "assistant" | "tool";
  content: MessageContent;
  model?: string;
  tokensIn?: number;
  tokensOut?: number;
  latencyMs?: number;
  error?: string;
}): Promise<AssistantMessage> {
  return prisma.$transaction(async (tx) => {
    const last = await tx.assistantMessage.findFirst({
      where: { conversationId: params.conversationId },
      orderBy: { turn: "desc" },
      select: { turn: true },
    });
    const nextTurn = (last?.turn ?? 0) + 1;

    return tx.assistantMessage.create({
      data: {
        conversationId: params.conversationId,
        turn: nextTurn,
        role: params.role,
        content: params.content as object, // prisma Json
        model: params.model,
        tokensIn: params.tokensIn,
        tokensOut: params.tokensOut,
        latencyMs: params.latencyMs,
        error: params.error,
      },
    });
  });
}

/** Push the running tally and lastActiveAt after a turn completes. */
export async function recordConversationUsage(params: {
  conversationId: string;
  addTokensIn: number;
  addTokensOut: number;
  addCostCents: number;
}): Promise<void> {
  await prisma.assistantConversation.update({
    where: { id: params.conversationId },
    data: {
      tokensIn: { increment: params.addTokensIn },
      tokensOut: { increment: params.addTokensOut },
      costCents: { increment: params.addCostCents },
      lastActiveAt: new Date(),
    },
  });
}

/**
 * Load the context window for an LLM call: up to the last HISTORY_LIMIT
 * messages verbatim, plus (if there are older messages) a stored summary
 * that covers them.
 */
export async function loadContextMessages(
  conversationId: string
): Promise<{ summary?: string; messages: StoredMessage[] }> {
  const conv = await prisma.assistantConversation.findUnique({
    where: { id: conversationId },
    select: { summaryText: true, summaryUpToTurn: true },
  });
  if (!conv) return { messages: [] };

  const totalTurn = await prisma.assistantMessage
    .findFirst({
      where: { conversationId },
      orderBy: { turn: "desc" },
      select: { turn: true },
    })
    .then((m) => m?.turn ?? 0);

  if (totalTurn <= HISTORY_LIMIT) {
    const all = await prisma.assistantMessage.findMany({
      where: { conversationId },
      orderBy: { turn: "asc" },
    });
    return { messages: all.map(toStored) };
  }

  const windowStart = totalTurn - HISTORY_LIMIT + 1;
  const neededSummaryUpTo = windowStart - 1;

  let summary = conv.summaryText ?? undefined;
  if (!summary || (conv.summaryUpToTurn ?? 0) < neededSummaryUpTo) {
    summary = await regenerateSummary(conversationId, neededSummaryUpTo);
  }

  const windowRows = await prisma.assistantMessage.findMany({
    where: { conversationId, turn: { gte: windowStart } },
    orderBy: { turn: "asc" },
  });

  return { summary, messages: windowRows.map(toStored) };
}

/**
 * Condense all messages with `turn <= upToTurn` into a single summary string
 * and persist it. Uses the same model (gpt-4o-mini) with a tight max-tokens
 * budget — summarising is cheap compared to re-sending the raw history.
 */
async function regenerateSummary(
  conversationId: string,
  upToTurn: number
): Promise<string> {
  const rows = await prisma.assistantMessage.findMany({
    where: { conversationId, turn: { lte: upToTurn } },
    orderBy: { turn: "asc" },
  });

  const transcript = rows
    .map((r) => {
      const content = r.content as MessageContent;
      if (content.type === "text") return `${r.role.toUpperCase()}: ${content.text}`;
      if (content.type === "tool_calls") {
        return `ASSISTANT called: ${content.calls.map((c) => c.name).join(", ")}`;
      }
      if (content.type === "tool_result") {
        const summary = content.result.ok
          ? `(data returned)`
          : `(error: ${content.result.error.code})`;
      return `TOOL ${summary}`;
      }
      return "";
    })
    .filter(Boolean)
    .join("\n");

  const { text } = await createTextCompletion({
    system:
      "You condense dealer-ERP assistant conversations so the next reply has context. " +
      "Preserve specific entities (customer names, amounts, dates), open questions, and " +
      "the user's language of preference. Output a single paragraph under 180 words.",
    user: transcript || "(empty transcript)",
    maxTokens: 300,
  });

  const summary = text.trim() || "(conversation history too short to summarise)";

  await prisma.assistantConversation.update({
    where: { id: conversationId },
    data: { summaryText: summary, summaryUpToTurn: upToTurn },
  });

  return summary;
}

function toStored(row: AssistantMessage): StoredMessage {
  return {
    role: row.role as StoredMessage["role"],
    content: row.content as unknown as MessageContent,
  };
}

export { HISTORY_LIMIT };
