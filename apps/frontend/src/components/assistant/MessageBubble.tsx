"use client";

import ReactMarkdown from "react-markdown";
import type { AssistantMessage } from "@/fetchers/assistantQueries";

/**
 * Single message bubble. Dispatches on `content.type`:
 *   - "text"       → markdown rendering with the app's typography scale
 *   - any other    → fallback "Unsupported message" placeholder so a newer
 *                    backend content type (tables, actions, confirmations,
 *                    which are deferred to Phase 5+) won't break old clients.
 *
 * `tool_calls` and `tool_result` turns are already filtered out in
 * `MessageList`, so the fallback only fires for truly unknown types.
 */
export function MessageBubble({ message }: { message: AssistantMessage }) {
  const isUser = message.role === "user";
  const align = isUser ? "self-end" : "self-start";
  const bg = isUser
    ? "bg-primary text-primary-foreground"
    : "bg-muted text-foreground";

  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className={[
          "rounded-2xl px-3 py-2 text-sm leading-relaxed",
          "max-w-[85%] md:max-w-[90%]",
          "shadow-sm break-words",
          bg,
          align,
        ].join(" ")}
      >
        <Content message={message} />
      </div>
    </div>
  );
}

function Content({ message }: { message: AssistantMessage }) {
  const { content } = message;
  if (content.type === "text") {
    return <MarkdownBody text={(content as { text: string }).text} />;
  }

  // Tool-call bookkeeping is hidden by MessageList; anything else is a type
  // the backend introduced that this client hasn't shipped renderers for.
  return (
    <span className="italic opacity-70">
      Unsupported message. Update the app.
    </span>
  );
}

function MarkdownBody({ text }: { text: string }) {
  return (
    <ReactMarkdown
      components={{
        p: ({ children }) => <p className="my-1 first:mt-0 last:mb-0">{children}</p>,
        strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
        em: ({ children }) => <em className="italic">{children}</em>,
        ul: ({ children }) => <ul className="my-1 ml-4 list-disc space-y-0.5">{children}</ul>,
        ol: ({ children }) => <ol className="my-1 ml-4 list-decimal space-y-0.5">{children}</ol>,
        li: ({ children }) => <li className="leading-snug">{children}</li>,
        a: ({ href, children }) => (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2"
          >
            {children}
          </a>
        ),
        code: ({ children }) => (
          <code className="rounded bg-background/40 px-1 py-0.5 text-[0.85em]">
            {children}
          </code>
        ),
        h1: ({ children }) => <h1 className="font-semibold mt-1 mb-1">{children}</h1>,
        h2: ({ children }) => <h2 className="font-semibold mt-1 mb-1">{children}</h2>,
        h3: ({ children }) => <h3 className="font-semibold mt-1 mb-1">{children}</h3>,
      }}
    >
      {text}
    </ReactMarkdown>
  );
}
