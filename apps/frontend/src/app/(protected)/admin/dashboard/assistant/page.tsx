"use client";

import Link from "next/link";
import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/common/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/common/components/ui/card";
import {
  useAdminAssistantConversations,
  useAdminAssistantStats,
  type ConversationFilters,
} from "@/fetchers/admin/adminAssistantQueries";

/**
 * SUPER_ADMIN dashboard: overview + paginated conversation list.
 * Protected by (protected)/admin/layout.tsx AuthGuard.
 */
export default function AdminAssistantPage() {
  const stats = useAdminAssistantStats();
  const [filters, setFilters] = useState<ConversationFilters>({ page: 1, limit: 20 });
  const [userIdInput, setUserIdInput] = useState("");
  const conversations = useAdminAssistantConversations(filters);

  const applyFilters = () => {
    setFilters({
      page: 1,
      limit: 20,
      userId: userIdInput.trim() || undefined,
      hasError: filters.hasError,
      hasNegativeFeedback: filters.hasNegativeFeedback,
    });
  };

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div>
        <h1 className="text-2xl md:text-3xl font-bold">AI Assistant</h1>
        <p className="text-sm text-muted-foreground">
          Conversations, cost, and tool usage across every dealer account.
        </p>
      </div>

      {/* Overview cards */}
      <div className="grid gap-4 grid-cols-2 md:grid-cols-4">
        <StatCard label="Total conversations" value={formatInt(stats.data?.totalConversations)} />
        <StatCard label="Total spend" value={formatCents(stats.data?.totalCostCents)} />
        <StatCard
          label="Feedback (14d)"
          value={
            stats.data
              ? `👍 ${stats.data.feedbackCounts.positive}  👎 ${stats.data.feedbackCounts.negative}`
              : "—"
          }
        />
        <StatCard
          label="Top spender (14d)"
          value={
            stats.data?.topSpender
              ? `${stats.data.topSpender.name ?? "Unknown"} · ${formatCents(stats.data.topSpender.costCents)}`
              : "—"
          }
        />
      </div>

      {/* Recent 👎 feedback */}
      {stats.data && stats.data.recentNegative.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent 👎 feedback (last 14 days)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            {stats.data.recentNegative.slice(0, 10).map((row) => (
              <Link
                key={row.messageId}
                href={`/admin/dashboard/assistant/${row.conversationId}`}
                className="flex items-center justify-between rounded-md px-2 py-1.5 hover:bg-muted/60 text-sm"
              >
                <div>
                  <div className="font-medium">{row.userName ?? "Unknown"}</div>
                  <div className="text-xs text-muted-foreground">
                    {row.userPhone ?? row.userId.slice(0, 8)}
                  </div>
                </div>
                <div className="text-xs text-muted-foreground">
                  {new Date(row.feedbackAt).toLocaleString()}
                </div>
              </Link>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Charts */}
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Daily spend (last 14 days)</CardTitle>
          </CardHeader>
          <CardContent className="h-48">
            {stats.data && stats.data.dailySpend.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={stats.data.dailySpend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
                  <XAxis dataKey="day" tick={{ fontSize: 10 }} />
                  <YAxis
                    tick={{ fontSize: 10 }}
                    tickFormatter={(v) => `$${(Number(v) / 100).toFixed(2)}`}
                  />
                  <Tooltip
                    formatter={(v: number) => `$${(Number(v) / 100).toFixed(2)}`}
                    labelFormatter={(l) => `Day ${l}`}
                  />
                  <Line type="monotone" dataKey="costCents" stroke="#2563eb" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <EmptyChart />
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Top tools (last 14 days)</CardTitle>
          </CardHeader>
          <CardContent className="h-48">
            {stats.data && stats.data.topTools.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats.data.topTools} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
                  <XAxis type="number" tick={{ fontSize: 10 }} />
                  <YAxis dataKey="name" type="category" width={140} tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#059669" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <EmptyChart />
            )}
          </CardContent>
        </Card>
      </div>

      {/* Conversation list */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Conversations</CardTitle>
          <div className="flex flex-wrap items-end gap-2 pt-2">
            <div className="flex flex-col">
              <label className="text-xs text-muted-foreground">Filter by user id</label>
              <input
                value={userIdInput}
                onChange={(e) => setUserIdInput(e.target.value)}
                placeholder="user id"
                className="h-9 w-64 rounded-md border bg-background px-3 text-sm"
              />
            </div>
            <label className="flex items-center gap-1.5 text-sm">
              <input
                type="checkbox"
                checked={!!filters.hasError}
                onChange={(e) => setFilters((f) => ({ ...f, hasError: e.target.checked, page: 1 }))}
              />
              Has errors
            </label>
            <label className="flex items-center gap-1.5 text-sm">
              <input
                type="checkbox"
                checked={!!filters.hasNegativeFeedback}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, hasNegativeFeedback: e.target.checked, page: 1 }))
                }
              />
              Has 👎
            </label>
            <Button size="sm" onClick={applyFilters}>
              Apply
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setUserIdInput("");
                setFilters({ page: 1, limit: 20 });
              }}
            >
              Reset
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted-foreground border-b">
                  <th className="py-2 pr-2 font-medium">User</th>
                  <th className="py-2 pr-2 font-medium">Role</th>
                  <th className="py-2 pr-2 font-medium">Last active</th>
                  <th className="py-2 pr-2 font-medium">Msgs</th>
                  <th className="py-2 pr-2 font-medium">Errors</th>
                  <th className="py-2 pr-2 font-medium">👍 / 👎</th>
                  <th className="py-2 pr-2 font-medium">Spend</th>
                  <th className="py-2 pr-2 font-medium" />
                </tr>
              </thead>
              <tbody>
                {conversations.data?.data.map((row) => (
                  <tr key={row.id} className="border-b hover:bg-muted/40">
                    <td className="py-2 pr-2">
                      <div className="font-medium">{row.userName ?? "Unknown"}</div>
                      <div className="text-xs text-muted-foreground">{row.userPhone ?? row.userId.slice(0, 8)}</div>
                    </td>
                    <td className="py-2 pr-2">{row.role}</td>
                    <td className="py-2 pr-2 text-xs">{new Date(row.lastActiveAt).toLocaleString()}</td>
                    <td className="py-2 pr-2">{row.messageCount}</td>
                    <td className="py-2 pr-2">
                      {row.errorCount > 0 ? (
                        <span className="rounded bg-destructive/10 px-1.5 py-0.5 text-xs text-destructive">
                          {row.errorCount}
                        </span>
                      ) : (
                        "0"
                      )}
                    </td>
                    <td className="py-2 pr-2 text-xs">
                      <span className="text-emerald-700">👍 {row.positiveFeedbackCount}</span>
                      <span className="mx-1 text-muted-foreground">/</span>
                      <span className={row.negativeFeedbackCount > 0 ? "text-rose-700 font-medium" : ""}>
                        👎 {row.negativeFeedbackCount}
                      </span>
                    </td>
                    <td className="py-2 pr-2">{formatCents(row.costCents)}</td>
                    <td className="py-2 pr-2 text-right">
                      <Link href={`/admin/dashboard/assistant/${row.id}`}>
                        <Button size="sm" variant="outline">
                          View
                        </Button>
                      </Link>
                    </td>
                  </tr>
                ))}
                {!conversations.isLoading && conversations.data?.data.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-6 text-center text-muted-foreground">
                      No conversations match these filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {/* Pagination */}
          {conversations.data && conversations.data.pagination.totalPages > 1 && (
            <div className="flex items-center justify-between pt-3 text-sm">
              <span className="text-muted-foreground">
                Page {conversations.data.pagination.page} of {conversations.data.pagination.totalPages} ·{" "}
                {conversations.data.pagination.total} total
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={filters.page === 1}
                  onClick={() => setFilters((f) => ({ ...f, page: Math.max(1, (f.page ?? 1) - 1) }))}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={filters.page === conversations.data.pagination.totalPages}
                  onClick={() => setFilters((f) => ({ ...f, page: (f.page ?? 1) + 1 }))}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent className="pt-4">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="mt-1 text-lg font-semibold">{value}</div>
      </CardContent>
    </Card>
  );
}

function EmptyChart() {
  return (
    <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
      Not enough data yet.
    </div>
  );
}

function formatInt(n: number | undefined): string {
  if (n == null) return "—";
  return n.toLocaleString();
}

function formatCents(cents: number | undefined): string {
  if (cents == null) return "—";
  return `$${(cents / 100).toFixed(2)}`;
}
