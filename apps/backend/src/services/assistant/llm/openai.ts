import OpenAI from "openai";
import type {
  ChatCompletion,
  ChatCompletionMessageParam,
  ChatCompletionTool,
} from "openai/resources/chat/completions";
import {
  CircuitOpenError,
  isOpen as isCircuitOpen,
  recordOutcome,
} from "../guardrails/circuitBreaker";

/**
 * Thin wrapper around the OpenAI SDK for the assistant.
 *
 * Single provider (gpt-4o-mini) by design — Phase 2's locked decision. If
 * we later swap models or providers, this file is the only place that
 * changes; messageContent.ts owns the shape translation.
 *
 * Construction is lazy so a dev server without OPENAI_API_KEY can still
 * boot and serve unrelated endpoints; only chat calls will fail.
 */

const MODEL = "gpt-4o-mini";
const REQUEST_TIMEOUT_MS = 30_000;
const RETRY_DELAY_MS = 500;

export class OpenAiKeyMissingError extends Error {
  constructor() {
    super("OPENAI_API_KEY is not set");
    this.name = "OpenAiKeyMissingError";
  }
}

let cached: OpenAI | null = null;

function getClient(): OpenAI {
  if (cached) return cached;
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new OpenAiKeyMissingError();
  cached = new OpenAI({ apiKey: key });
  return cached;
}

/**
 * Create a chat completion with tool calling. Returns the raw SDK response
 * so callers can read `choices[0].message` and `usage` as they need.
 *
 * Retries once on transient network/5xx errors with a 500ms backoff. Does
 * not retry on 4xx — those are caller problems (bad messages, invalid
 * tools) and should surface quickly.
 */
export async function createChatCompletion(params: {
  messages: ChatCompletionMessageParam[];
  tools?: ChatCompletionTool[];
}): Promise<ChatCompletion> {
  if (isCircuitOpen()) throw new CircuitOpenError();

  const client = getClient();
  const request = {
    model: MODEL,
    messages: params.messages,
    ...(params.tools && params.tools.length > 0
      ? { tools: params.tools, tool_choice: "auto" as const }
      : {}),
  };

  try {
    const response = await attemptCompletion(client, request);
    recordOutcome(true);
    return response;
  } catch (error) {
    recordOutcome(false);
    throw error;
  }
}

async function attemptCompletion(
  client: OpenAI,
  request: Parameters<OpenAI["chat"]["completions"]["create"]>[0],
): Promise<ChatCompletion> {
  try {
    return (await client.chat.completions.create(request, {
      timeout: REQUEST_TIMEOUT_MS,
    })) as ChatCompletion;
  } catch (error: any) {
    if (!isTransient(error)) throw error;
    await sleep(RETRY_DELAY_MS);
    return (await client.chat.completions.create(request, {
      timeout: REQUEST_TIMEOUT_MS,
    })) as ChatCompletion;
  }
}

/**
 * Small text-only completion for internal use (summarisation, future
 * classification). No tools, no history translation layer needed.
 */
export async function createTextCompletion(params: {
  system: string;
  user: string;
  maxTokens?: number;
}): Promise<{ text: string; tokensIn: number; tokensOut: number }> {
  if (isCircuitOpen()) throw new CircuitOpenError();

  const client = getClient();
  const request = {
    model: MODEL,
    messages: [
      { role: "system" as const, content: params.system },
      { role: "user" as const, content: params.user },
    ],
    max_tokens: params.maxTokens ?? 500,
  };

  let response: ChatCompletion;
  try {
    response = (await client.chat.completions.create(request, {
      timeout: REQUEST_TIMEOUT_MS,
    })) as ChatCompletion;
    recordOutcome(true);
  } catch (error) {
    recordOutcome(false);
    throw error;
  }

  return {
    text: response.choices[0]?.message?.content ?? "",
    tokensIn: response.usage?.prompt_tokens ?? 0,
    tokensOut: response.usage?.completion_tokens ?? 0,
  };
}

function isTransient(error: any): boolean {
  if (!error) return false;
  // openai SDK surfaces network errors as APIConnectionError / APIError with status.
  const name = error?.name ?? "";
  const status: number | undefined = error?.status;
  if (name === "APIConnectionError" || name === "APIConnectionTimeoutError") return true;
  if (typeof status === "number" && status >= 500 && status < 600) return true;
  return false;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export { MODEL as ASSISTANT_MODEL };
