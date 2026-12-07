import type {
  ChatCompletionAssistantMessageParam,
  ChatCompletionMessageParam,
  ChatCompletionToolMessageParam,
  ChatCompletionUserMessageParam,
} from "openai/resources/chat/completions";
import type { ChatCompletionMessage } from "openai/resources/chat/completions";
import type { ToolResult } from "./tools/types";

/**
 * Message content stored on AssistantMessage.content (jsonb). One of three
 * shapes depending on the message role. Keeping this as our own discriminated
 * union — rather than persisting OpenAI's shape directly — lets us swap LLM
 * providers later by only rewriting the translators below.
 */
export type MessageContent =
  | { type: "text"; text: string }
  | { type: "tool_calls"; calls: StoredToolCall[] }
  | { type: "tool_result"; tool_call_id: string; result: ToolResult };

export interface StoredToolCall {
  id: string;
  name: string;
  /** Parsed args (we parse once at store time so we never re-parse on read). */
  args: unknown;
}

export interface StoredMessage {
  role: "user" | "assistant" | "tool";
  content: MessageContent;
  /** Present when the message is hydrated from the DB; absent for in-memory
   *  construction in the orchestrator loop. Used by the widget to target
   *  feedback POSTs. */
  id?: string;
  feedback?: number | null;
  feedbackAt?: Date | null;
}

// ─── Our → OpenAI ────────────────────────────────────────────────────────────

/**
 * Translate a stored message into the OpenAI chat-completion message shape.
 * Note: a single stored "assistant" message with content.type === "tool_calls"
 * maps to exactly one OpenAI assistant message with a `tool_calls` array.
 */
export function toOpenAiMessage(msg: StoredMessage): ChatCompletionMessageParam {
  if (msg.role === "user" && msg.content.type === "text") {
    const out: ChatCompletionUserMessageParam = {
      role: "user",
      content: msg.content.text,
    };
    return out;
  }
  if (msg.role === "assistant" && msg.content.type === "text") {
    const out: ChatCompletionAssistantMessageParam = {
      role: "assistant",
      content: msg.content.text,
    };
    return out;
  }
  if (msg.role === "assistant" && msg.content.type === "tool_calls") {
    const out: ChatCompletionAssistantMessageParam = {
      role: "assistant",
      content: null,
      tool_calls: msg.content.calls.map((c) => ({
        id: c.id,
        type: "function",
        function: {
          name: c.name,
          arguments: JSON.stringify(c.args ?? {}),
        },
      })),
    };
    return out;
  }
  if (msg.role === "tool" && msg.content.type === "tool_result") {
    const out: ChatCompletionToolMessageParam = {
      role: "tool",
      tool_call_id: msg.content.tool_call_id,
      content: JSON.stringify(
        msg.content.result.ok
          ? { ok: true, data: msg.content.result.data }
          : { ok: false, error: msg.content.result.error }
      ),
    };
    return out;
  }

  // Combination not expected — defensive log, drop the message.
  throw new Error(
    `Invalid stored message shape: role=${msg.role} content.type=${(msg.content as any)?.type}`
  );
}

// ─── OpenAI → Our ────────────────────────────────────────────────────────────

/**
 * Translate an OpenAI assistant message back into our stored shape. Only
 * assistant messages come from OpenAI; tool and user messages come from our
 * own code (tool executor / user input).
 *
 * `arguments` JSON strings are parsed here with try/catch so malformed tool
 * calls surface as a flagged result rather than crashing the orchestrator.
 */
export function assistantMessageFromOpenAi(
  msg: ChatCompletionMessage
): {
  // Tightened: an OpenAI assistant reply is always either a text message or a
  // batch of tool_calls. Never a tool_result (those come from our executor).
  content:
    | { type: "text"; text: string }
    | { type: "tool_calls"; calls: StoredToolCall[] };
  /** True if any tool_call had unparseable JSON arguments. */
  hadParseError: boolean;
} {
  if (msg.tool_calls && msg.tool_calls.length > 0) {
    let hadParseError = false;
    const calls: StoredToolCall[] = msg.tool_calls
      // Narrow to "function" tool calls — v7 SDK's union also includes a
      // "custom" variant we don't use.
      .filter((c): c is Extract<typeof c, { type: "function" }> => c.type === "function")
      .map((c) => {
        let args: unknown = {};
        try {
          args = c.function.arguments ? JSON.parse(c.function.arguments) : {};
        } catch {
          hadParseError = true;
          args = { __unparseable__: c.function.arguments };
        }
        return { id: c.id, name: c.function.name, args };
      });
    return {
      content: { type: "tool_calls", calls },
      hadParseError,
    };
  }

  return {
    content: { type: "text", text: msg.content ?? "" },
    hadParseError: false,
  };
}
