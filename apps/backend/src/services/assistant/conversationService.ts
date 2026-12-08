import type { AssistantConversation, AssistantMessage, UserRole } from "@prisma/client";
import prisma from "../../utils/prisma";
import { createTextCompletion } from "./llm/openai";
import type { MessageContent, StoredMessage } from "./messageContent";

/**
 * Conversation persistence + history-window + summarisation.
 *
 * Phase 2 keeps at most the last USER_HISTORY_LIMIT user turns in the
 * LLM prompt (Phase 6a: switched from raw-row to user-turn counting so
 * "20 messages" matches the dealer's mental model of 20 questions).
 * When a conversation grows past that, we fold everything older into a
 * stored summary on the conversation row and only include the last-N
 * verbatim. Summary is regenerated lazily when the window has slid past
 * the point it was last computed for.
 */

/**
 * Phase 6a: counts USER turns, not raw message rows. A single dealer
 * question commonly produces 4 rows (user → tool_calls → tool → assistant
 * text), so a row-based limit of 20 was ~5 real exchanges. 20 user turns
 * ≈ 20 real exchanges, which is what the dealer intuits. The LLM prompt
 * still includes every tool row between kept user turns, so chains stay
 * intact.
 */
const USER_HISTORY_LIMIT = 20;

/** "YYYY-MM" from UTC — matches the Phase 5 cost cap's startOfMonth logic. */
function currentUtcYearMonth(now: Date = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export { currentUtcYearMonth };

interface ActorKey {
  userId: string;
  role: UserRole;
  actorType: "USER" | "STAFF";
  staffUserId?: string;
  businessId?: string;
}

/**
 * Phase 4 model: a single active conversation per (userId, actorStaffId). Owner
 * and each staff member each own one; sending a message appends to it, "new
 * chat" deletes it and the next message creates a fresh one.
 *
 * Multiple rows for the same actor can legitimately exist (Phase 2 left some,
 * races could create more). We pick the most-recent by lastActiveAt and treat
 * it as "current"; older rows are harmless orphans that the Phase 5 retention
 * cron will sweep.
 */
function currentConversationActorFilter(actor: ActorKey) {
  const actorStaffId =
    actor.actorType === "STAFF" ? actor.staffUserId ?? null : null;
  return {
    userId: actor.userId,
    actorStaffId,
    // Phase 5 retention: soft-archived rows are terminal history, not
    // resumable chats. Exclude them from "current" lookups.
    archivedAt: null,
  } as const;
}

export async function getOrCreateCurrentConversation(
  actor: ActorKey,
): Promise<AssistantConversation> {
  const where = currentConversationActorFilter(actor);
  const existing = await prisma.assistantConversation.findFirst({
    where,
    orderBy: { lastActiveAt: "desc" },
  });
  if (existing) return existing;

  return prisma.assistantConversation.create({
    data: {
      userId: actor.userId,
      roleSnapshot: actor.role,
      actorStaffId: where.actorStaffId,
      businessId: actor.businessId,
    },
  });
}

/**
 * Hydration for the frontend widget. Returns the actor's most-recent
 * conversation along with up to `MESSAGE_FETCH_LIMIT` of its stored messages.
 * `conversation` is `null` when none exists yet — the widget renders an empty
 * state and the next `POST /chat` creates one.
 */
const MESSAGE_FETCH_LIMIT = 50;

export async function loadCurrentConversation(
  actor: ActorKey,
): Promise<{
  conversation: { id: string; lastActiveAt: Date } | null;
  messages: StoredMessage[];
}> {
  const existing = await prisma.assistantConversation.findFirst({
    where: currentConversationActorFilter(actor),
    orderBy: { lastActiveAt: "desc" },
    select: { id: true, lastActiveAt: true },
  });
  if (!existing) return { conversation: null, messages: [] };

  const messageRows = await prisma.assistantMessage.findMany({
    where: { conversationId: existing.id },
    orderBy: { turn: "asc" },
    take: MESSAGE_FETCH_LIMIT,
  });

  return {
    conversation: { id: existing.id, lastActiveAt: existing.lastActiveAt },
    messages: messageRows.map(toStored),
  };
}

/**
 * Hard-delete every conversation belonging to this actor so "new chat" is
 * truly fresh — not the next-most-recent orphan surfacing. Cascade deletes
 * take care of AssistantMessage rows. Idempotent.
 */
export async function deleteCurrentConversation(
  actor: ActorKey,
): Promise<{ deletedCount: number }> {
  const result = await prisma.assistantConversation.deleteMany({
    where: currentConversationActorFilter(actor),
  });
  return { deletedCount: result.count };
}

function toStored(row: AssistantMessage): StoredMessage {
  return {
    role: row.role as StoredMessage["role"],
    content: row.content as unknown as MessageContent,
    id: row.id,
    feedback: row.feedback,
    feedbackAt: row.feedbackAt,
  };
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
/**
 * Record a turn's usage on both the per-conversation row (kept for the
 * admin dashboard's per-chat spend view) and the per-owner monthly ledger
 * (durable source of truth for the Phase 5 cost cap — survives a
 * `DELETE /current`). Runs in a single transaction so both stay in sync.
 */
export async function recordConversationUsage(params: {
  conversationId: string;
  userId: string;
  addTokensIn: number;
  addTokensOut: number;
  addCostCents: number;
}): Promise<void> {
  const yearMonth = currentUtcYearMonth();

  await prisma.$transaction([
    prisma.assistantConversation.update({
      where: { id: params.conversationId },
      data: {
        tokensIn: { increment: params.addTokensIn },
        tokensOut: { increment: params.addTokensOut },
        costCents: { increment: params.addCostCents },
        lastActiveAt: new Date(),
      },
    }),
    prisma.assistantMonthlyUsage.upsert({
      where: { userId_yearMonth: { userId: params.userId, yearMonth } },
      update: {
        costCents: { increment: params.addCostCents },
        tokensIn: { increment: params.addTokensIn },
        tokensOut: { increment: params.addTokensOut },
      },
      create: {
        userId: params.userId,
        yearMonth,
        costCents: params.addCostCents,
        tokensIn: params.addTokensIn,
        tokensOut: params.addTokensOut,
      },
    }),
  ]);
}

/**
 * Load the context window for an LLM call: the last USER_HISTORY_LIMIT
 * user turns verbatim (plus every tool chain in between), optionally
 * prefixed by a summary of what came before.
 *
 * Window starts at the turn of the Nth-from-last user message. Starting
 * on a user message is always a clean OpenAI boundary — no dangling tool
 * replies, no orphan tool_calls. The leading-trim loop is kept as a
 * defensive no-op in case a conversation lacks user messages entirely
 * (should never happen; cheap safety net).
 */
export async function loadContextMessages(
  conversationId: string
): Promise<{ summary?: string; messages: StoredMessage[] }> {
  const conv = await prisma.assistantConversation.findUnique({
    where: { id: conversationId },
    select: { summaryText: true, summaryUpToTurn: true },
  });
  if (!conv) return { messages: [] };

  // Load everything ordered asc. We need to count user turns and find the
  // boundary; fetching all is cheap because retention keeps conversations
  // bounded (Phase 5 cron drops at 30 days) and a very active chat is a
  // few hundred rows at most.
  const all = await prisma.assistantMessage.findMany({
    where: { conversationId },
    orderBy: { turn: "asc" },
  });

  const userTurns = all.filter((m) => m.role === "user");

  if (userTurns.length <= USER_HISTORY_LIMIT) {
    return { messages: all.map(toStored) };
  }

  // Keep the last USER_HISTORY_LIMIT user turns + every tool chain in
  // between. windowStart is the turn of the first kept user message.
  const firstKeptUser = userTurns[userTurns.length - USER_HISTORY_LIMIT];
  const windowStart = firstKeptUser.turn;
  const neededSummaryUpTo = windowStart - 1;

  let summary = conv.summaryText ?? undefined;
  if (!summary || (conv.summaryUpToTurn ?? 0) < neededSummaryUpTo) {
    summary = await regenerateSummary(conversationId, neededSummaryUpTo);
  }

  const windowRows = all.filter((m) => m.turn >= windowStart);

  // Defence-in-depth: windowStart IS a user message so the window is
  // already clean. The trim stays as a no-op safety for the implausible
  // case that a conversation starts with assistant-only rows.
  while (windowRows.length > 0) {
    const first = windowRows[0];
    const content = first.content as unknown as MessageContent;
    const isCleanStart =
      first.role === "user" ||
      (first.role === "assistant" && content?.type === "text");
    if (isCleanStart) break;
    windowRows.shift();
  }
  if (windowRows.length === 0) {
    console.warn("[assistant] loadContextMessages window empty after trim — falling back to all", { conversationId });
    return { summary, messages: all.map(toStored) };
  }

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

export { USER_HISTORY_LIMIT };
