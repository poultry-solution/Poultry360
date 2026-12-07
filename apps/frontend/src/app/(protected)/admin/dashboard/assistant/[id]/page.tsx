"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Badge } from "@/common/components/ui/badge";
import { Button } from "@/common/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/common/components/ui/card";
import {
  useAdminAssistantConversationDetail,
  type AssistantConversationDetail,
} from "@/fetchers/admin/adminAssistantQueries";

/**
 * SUPER_ADMIN conversation drill-down. Shows every stored turn including
 * tool_calls / tool_result so the admin can trace what the LLM did and why.
 */
export default function AdminAssistantDetailPage() {
  const params = useParams();
  const id = typeof params?.id === "string" ? params.id : Array.isArray(params?.id) ? params.id[0] : "";
  const query = useAdminAssistantConversationDetail(id);

  if (query.isLoading) {
    return <div className="p-6 text-sm text-muted-foreground">Loading…</div>;
  }
  if (query.isError || !query.data) {
    return <div className="p-6 text-sm text-destructive">Conversation not found.</div>;
  }

  const { conversation, user, messages, totalMessageCount, messageOmittedCount } = query.data;

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex items-start justify-between gap-2">
        <div>
          <Link href="/admin/dashboard/assistant">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="size-4 mr-1" /> Back
            </Button>
          </Link>
          <h1 className="text-xl md:text-2xl font-bold mt-2">
            {user?.name ?? "Unknown user"}
          </h1>
          <div className="text-sm text-muted-foreground">
            {user?.phone ?? conversation.userId.slice(0, 12)} · role {user?.role ?? conversation.role}
          </div>
        </div>
        {conversation.archivedAt && (
          <Badge variant="secondary">Archived</Badge>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Conversation</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 md:grid-cols-4 text-sm">
          <Info label="Created" value={new Date(conversation.createdAt).toLocaleString()} />
          <Info label="Last active" value={new Date(conversation.lastActiveAt).toLocaleString()} />
          <Info label="Tokens in / out" value={`${conversation.tokensIn} / ${conversation.tokensOut}`} />
          <Info label="Spend" value={`$${(conversation.costCents / 100).toFixed(2)}`} />
        </CardContent>
      </Card>

      {conversation.summaryText && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Summary (turns ≤ {conversation.summaryUpToTurn ?? "—"})
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm whitespace-pre-wrap">
            {conversation.summaryText}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Turns</CardTitle>
          {messageOmittedCount > 0 && (
            <p className="text-xs text-muted-foreground pt-1">
              Showing most recent {messages.length} of {totalMessageCount}.
            </p>
          )}
        </CardHeader>
        <CardContent className="space-y-3">
          {messages.map((m) => (
            <TurnRow key={m.id} message={m as AssistantConversationDetail["messages"][number]} />
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div>{value}</div>
    </div>
  );
}

function TurnRow({
  message,
}: {
  message: AssistantConversationDetail["messages"][number];
}) {
  const content = message.content as { type: string; text?: string; calls?: Array<{ name: string; args: unknown }>; result?: unknown };
  const borderColor =
    message.role === "user"
      ? "border-l-blue-500"
      : message.role === "assistant"
        ? "border-l-emerald-500"
        : "border-l-amber-500";

  return (
    <div className={`border-l-4 pl-3 ${borderColor}`}>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>#{message.turn}</span>
        <span className="font-medium uppercase">{message.role}</span>
        <span>{new Date(message.createdAt).toLocaleString()}</span>
        {message.model && <Badge variant="secondary">{message.model}</Badge>}
        {(message.tokensIn || message.tokensOut) && (
          <span>
            {message.tokensIn ?? 0}↓ {message.tokensOut ?? 0}↑
          </span>
        )}
        {message.latencyMs != null && <span>{message.latencyMs}ms</span>}
        {message.error && (
          <span className="rounded bg-destructive/10 px-1.5 py-0.5 text-destructive">{message.error}</span>
        )}
        {message.feedback === 1 && (
          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-emerald-700">👍</span>
        )}
        {message.feedback === -1 && (
          <span className="rounded bg-rose-100 px-1.5 py-0.5 text-rose-700">👎</span>
        )}
      </div>
      <div className="mt-1 text-sm">
        {content?.type === "text" && (
          <div className="whitespace-pre-wrap">{content.text ?? ""}</div>
        )}
        {content?.type === "tool_calls" && (
          <div>
            Calls:{" "}
            {content.calls?.map((c, i) => (
              <code key={i} className="rounded bg-muted px-1 py-0.5 text-xs mr-1">
                {c.name}
              </code>
            ))}
            <pre className="mt-1 whitespace-pre-wrap rounded bg-muted p-2 text-xs max-h-48 overflow-auto">
              {JSON.stringify(content.calls, null, 2)}
            </pre>
          </div>
        )}
        {content?.type === "tool_result" && (
          <pre className="whitespace-pre-wrap rounded bg-muted p-2 text-xs max-h-64 overflow-auto">
            {JSON.stringify(content.result, null, 2)}
          </pre>
        )}
        {!["text", "tool_calls", "tool_result"].includes(content?.type ?? "") && (
          <span className="italic text-muted-foreground">Unknown content type: {content?.type}</span>
        )}
      </div>
    </div>
  );
}
