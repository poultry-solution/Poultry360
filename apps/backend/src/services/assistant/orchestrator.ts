import type {
  ChatCompletionMessageParam,
  ChatCompletionTool,
} from "openai/resources/chat/completions";
import { z } from "zod";
import prisma from "../../utils/prisma";
import { getNepalBsTodayString } from "../../utils/nepalBsDate";
import { getAccountBusiness } from "../staffAccountService";
import {
  appendMessage,
  getOrCreateCurrentConversation,
  loadContextMessages,
  recordConversationUsage,
} from "./conversationService";
import {
  ASSISTANT_MODEL,
  createChatCompletion,
  OpenAiKeyMissingError,
} from "./llm/openai";
import {
  assistantMessageFromOpenAi,
  toOpenAiMessage,
  type StoredMessage,
} from "./messageContent";
import { buildSystemPrompt } from "./prompts/loader";
import { executeTool } from "./tools/executor";
import { getToolsForRole } from "./tools/registry";
import type { ToolContext } from "./tools/types";

// Side-effect import so all tools are registered before first call.
import "./tools";

/**
 * Orchestrator: the ≤5-iteration tool-calling loop.
 *
 * Each iteration persists its turn before the next OpenAI call so a crash
 * mid-chain leaves the DB consistent. The next user request resumes from
 * whatever shape the conversation was in — Phase 2 doesn't actively replay
 * dangling tool_call rows (the LLM just sees them and continues naturally).
 */

const MAX_ITER = 5;

// Rough gpt-4o-mini pricing (2026): $0.15 / 1M input, $0.60 / 1M output.
// Expressed in millicents so we can keep costCents as an int on the row.
const INPUT_MILLICENTS_PER_TOKEN = 0.015;  // 0.15 ¢ / 1k tokens / 1000 = …
const OUTPUT_MILLICENTS_PER_TOKEN = 0.060;

export { OpenAiKeyMissingError };

export interface ChatReply {
  conversationId: string;
  reply: {
    text: string;
    toolCallsCount: number;
    latencyMs: number;
  };
  tokensIn: number;
  tokensOut: number;
}

export async function runOrchestrator(params: {
  ctx: ToolContext;
  userMessage: string;
}): Promise<ChatReply> {
  const { ctx, userMessage } = params;
  const overallStart = Date.now();

  // 1. Open / resume the actor's single active conversation.
  const conversation = await getOrCreateCurrentConversation({
    userId: ctx.userId,
    role: ctx.role,
    actorType: ctx.actorType,
    staffUserId: ctx.staffUserId,
    businessId: ctx.businessId,
  });

  // 2. Record the user's turn immediately.
  await appendMessage({
    conversationId: conversation.id,
    role: "user",
    content: { type: "text", text: userMessage },
  });

  // 3. Build the OpenAI prompt: system + optional summary + windowed history.
  const [{ summary, messages }, businessName] = await Promise.all([
    loadContextMessages(conversation.id),
    resolveBusinessName(ctx.userId, ctx.role),
  ]);

  const systemPrompt = buildSystemPrompt(ctx.role, {
    TODAY_BS: getNepalBsTodayString(),
    TODAY_AD: toAdDayKey(ctx.now),
    BUSINESS_NAME: businessName,
  });

  const openAiMessages: ChatCompletionMessageParam[] = [
    { role: "system", content: systemPrompt },
    ...(summary
      ? ([{ role: "system", content: `Prior conversation summary:\n${summary}` }] as ChatCompletionMessageParam[])
      : []),
    ...messages.map(toOpenAiMessage),
  ];

  // 4. Tools for this role, converted to OpenAI's function-tool shape.
  const tools = buildOpenAiTools(ctx.role);

  // Running totals across the whole request so we persist once at the end.
  let totalTokensIn = 0;
  let totalTokensOut = 0;
  let toolCallsCount = 0;

  // 5. The loop.
  for (let iter = 0; iter < MAX_ITER; iter++) {
    const t0 = Date.now();
    const response = await createChatCompletion({
      messages: openAiMessages,
      tools,
    });
    const latencyMs = Date.now() - t0;

    const inUsage = response.usage?.prompt_tokens ?? 0;
    const outUsage = response.usage?.completion_tokens ?? 0;
    totalTokensIn += inUsage;
    totalTokensOut += outUsage;

    const message = response.choices[0]?.message;
    if (!message) throw new Error("OpenAI returned no choices");

    const parsed = assistantMessageFromOpenAi(message);

    // Persist the assistant turn.
    await appendMessage({
      conversationId: conversation.id,
      role: "assistant",
      content: parsed.content,
      model: ASSISTANT_MODEL,
      tokensIn: inUsage,
      tokensOut: outUsage,
      latencyMs,
      error: parsed.hadParseError ? "tool_call_arguments_parse_error" : undefined,
    });
    openAiMessages.push(toOpenAiMessage({ role: "assistant", content: parsed.content }));

    // If it was a plain text reply, we're done.
    if (parsed.content.type === "text") {
      const costCents = computeCostCents(totalTokensIn, totalTokensOut);
      await recordConversationUsage({
        conversationId: conversation.id,
        userId: conversation.userId,
        addTokensIn: totalTokensIn,
        addTokensOut: totalTokensOut,
        addCostCents: costCents,
      });
      const totalLatencyMs = Date.now() - overallStart;
      logTurn({
        convId: conversation.id,
        userId: ctx.userId,
        model: ASSISTANT_MODEL,
        toolCallsCount,
        tokensIn: totalTokensIn,
        tokensOut: totalTokensOut,
        costCents,
        latencyMs: totalLatencyMs,
      });
      return {
        conversationId: conversation.id,
        reply: {
          text: parsed.content.text,
          toolCallsCount,
          latencyMs: totalLatencyMs,
        },
        tokensIn: totalTokensIn,
        tokensOut: totalTokensOut,
      };
    }

    // Otherwise it's a tool_calls turn — run them, persist each result, loop.
    toolCallsCount += parsed.content.calls.length;
    for (const call of parsed.content.calls) {
      const result = await executeTool(call.name, call.args, ctx);
      if (!result.ok) {
        console.log(
          JSON.stringify({
            level: "warn",
            ts: new Date().toISOString(),
            service: "assistant",
            event: "tool_error",
            convId: conversation.id,
            userId: ctx.userId,
            toolName: call.name,
            errorCode: result.error.code,
          }),
        );
      }
      const toolResultContent: StoredMessage["content"] = {
        type: "tool_result",
        tool_call_id: call.id,
        result,
      };
      await appendMessage({
        conversationId: conversation.id,
        role: "tool",
        content: toolResultContent,
      });
      openAiMessages.push(
        toOpenAiMessage({ role: "tool", content: toolResultContent })
      );
    }
    // Continue outer loop.
  }

  // 6. Loop ran out — synthesise a graceful apology and persist it.
  const giveUp =
    "I'm having trouble completing this request. Please narrow your question and try again.";
  await appendMessage({
    conversationId: conversation.id,
    role: "assistant",
    content: { type: "text", text: giveUp },
    model: ASSISTANT_MODEL,
    tokensIn: 0,
    tokensOut: 0,
    error: "max_iterations_reached",
  });
  const costCents = computeCostCents(totalTokensIn, totalTokensOut);
  await recordConversationUsage({
    conversationId: conversation.id,
    userId: conversation.userId,
    addTokensIn: totalTokensIn,
    addTokensOut: totalTokensOut,
    addCostCents: costCents,
  });
  const totalLatencyMs = Date.now() - overallStart;
  logTurn({
    convId: conversation.id,
    userId: ctx.userId,
    model: ASSISTANT_MODEL,
    toolCallsCount,
    tokensIn: totalTokensIn,
    tokensOut: totalTokensOut,
    costCents,
    latencyMs: totalLatencyMs,
    errorCode: "max_iterations_reached",
  });
  return {
    conversationId: conversation.id,
    reply: {
      text: giveUp,
      toolCallsCount,
      latencyMs: totalLatencyMs,
    },
    tokensIn: totalTokensIn,
    tokensOut: totalTokensOut,
  };
}

function logTurn(params: {
  convId: string;
  userId: string;
  model: string;
  toolCallsCount: number;
  tokensIn: number;
  tokensOut: number;
  costCents: number;
  latencyMs: number;
  errorCode?: string;
}): void {
  console.log(
    JSON.stringify({
      level: params.errorCode ? "warn" : "info",
      ts: new Date().toISOString(),
      service: "assistant",
      event: "turn",
      ...params,
    }),
  );
}

// ─── helpers ─────────────────────────────────────────────────────────────────

function buildOpenAiTools(role: ToolContext["role"]): ChatCompletionTool[] {
  return getToolsForRole(role).map((tool) => ({
    type: "function",
    function: {
      name: tool.name,
      description: tool.description,
      parameters: toOpenAiParameters(tool.schema),
    },
  }));
}

function toOpenAiParameters(schema: z.ZodType): Record<string, unknown> {
  // zod v4 ships a native JSON Schema converter. It emits `$schema` which
  // OpenAI tolerates but doesn't need, so we strip it for cleanliness.
  const full = z.toJSONSchema(schema) as Record<string, unknown>;
  const { $schema, ...rest } = full as any;
  return rest;
}

async function resolveBusinessName(userId: string, role: ToolContext["role"]): Promise<string> {
  try {
    const business = await getAccountBusiness(userId, role);
    if (business && typeof (business as any).name === "string" && (business as any).name) {
      return (business as any).name;
    }
  } catch {
    // fall through
  }
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true },
  });
  return user?.name || "your business";
}

function toAdDayKey(date: Date): string {
  // Reuse the AD-day-key convention used elsewhere; shift into Nepal wall clock.
  const nepalOffsetMs = (5 * 60 + 45) * 60 * 1000;
  return new Date(date.getTime() + nepalOffsetMs).toISOString().slice(0, 10);
}

function computeCostCents(tokensIn: number, tokensOut: number): number {
  const millicents =
    tokensIn * INPUT_MILLICENTS_PER_TOKEN + tokensOut * OUTPUT_MILLICENTS_PER_TOKEN;
  // 1 cent = 1000 millicents (SI prefix). Phase 6a hotfix: previously
  // divided by 10 which stored every value 100x too high; a $0.20 real
  // spend hit the $20 cap.
  return Math.round(millicents / 1000);
}
