import { Request, Response } from "express";
import { Prisma } from "@prisma/client";
import prisma from "../utils/prisma";

/**
 * SUPER_ADMIN-only endpoints for the AI assistant admin dashboard.
 * Route guard enforced in `router/adminAssistantRoutes.ts`.
 *
 * Shapes:
 *   GET /admin/assistant/stats → overview cards + daily spend + top tools
 *   GET /admin/assistant/conversations → paginated list with filters
 *   GET /admin/assistant/conversations/:id → full drill-down
 */

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const MESSAGE_DETAIL_CAP = 200;

// ─── GET /stats ──────────────────────────────────────────────────────────────

export const getStats = async (_req: Request, res: Response): Promise<any> => {
  try {
    const now = new Date();
    const fourteenDaysAgo = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);

    const [totals, conversations, dailyRows, topToolRows, failedToolRows, feedbackRows, recentNegativeRows] =
      await Promise.all([
        prisma.assistantConversation.aggregate({
          _count: { _all: true },
          _sum: { costCents: true, tokensIn: true, tokensOut: true },
        }),
        prisma.assistantConversation.findMany({
          where: { createdAt: { gte: fourteenDaysAgo } },
          select: { createdAt: true, costCents: true, userId: true },
        }),
        // Per-day cost for the chart. We do the bucket in JS because
        // Prisma's groupBy can't truncate a DateTime to day cross-DB.
        Promise.resolve(null),
        prisma.assistantMessage.findMany({
          where: {
            role: "assistant",
            content: { path: ["type"], equals: "tool_calls" },
            createdAt: { gte: fourteenDaysAgo },
          },
          select: { content: true },
          take: 5000,
        }),
        prisma.assistantMessage.findMany({
          where: {
            role: "tool",
            content: { path: ["result", "ok"], equals: false },
            createdAt: { gte: fourteenDaysAgo },
          },
          select: { content: true },
          take: 5000,
        }),
        prisma.assistantMessage.groupBy({
          by: ["feedback"],
          where: {
            feedback: { not: null },
            feedbackAt: { gte: fourteenDaysAgo },
          },
          _count: { _all: true },
        }),
        prisma.assistantMessage.findMany({
          where: { feedback: -1, feedbackAt: { gte: fourteenDaysAgo } },
          orderBy: { feedbackAt: "desc" },
          take: 20,
          select: {
            id: true,
            feedbackAt: true,
            conversationId: true,
            conversation: {
              select: {
                userId: true,
                user: { select: { name: true, phone: true } },
              },
            },
          },
        }),
      ]);

    // Spend bucketed by day.
    const spendByDay = new Map<string, number>();
    for (const row of conversations) {
      const day = row.createdAt.toISOString().slice(0, 10);
      spendByDay.set(day, (spendByDay.get(day) ?? 0) + row.costCents);
    }
    const dailySpend = Array.from(spendByDay.entries())
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([day, costCents]) => ({ day, costCents }));

    // Top caller tools — aggregate by name across tool_calls message rows.
    const toolCallCounts = new Map<string, number>();
    for (const row of topToolRows) {
      const content = row.content as { type: string; calls?: Array<{ name: string }> };
      if (content?.type !== "tool_calls" || !Array.isArray(content.calls)) continue;
      for (const call of content.calls) {
        toolCallCounts.set(call.name, (toolCallCounts.get(call.name) ?? 0) + 1);
      }
    }
    const topTools = Array.from(toolCallCounts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    // Top failed tools — tool_result rows where ok === false.
    const failedCounts = new Map<string, number>();
    for (const row of failedToolRows) {
      const content = row.content as {
        type: string;
        tool_call_id?: string;
        result?: { ok: boolean; error?: { code: string } };
      };
      if (content?.type !== "tool_result" || content?.result?.ok !== false) continue;
      const code = content.result?.error?.code ?? "UNKNOWN";
      failedCounts.set(code, (failedCounts.get(code) ?? 0) + 1);
    }
    const failedTools = Array.from(failedCounts.entries())
      .map(([errorCode, count]) => ({ errorCode, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    // Biggest spender (last 14d).
    const spendByUser = new Map<string, number>();
    for (const row of conversations) {
      spendByUser.set(row.userId, (spendByUser.get(row.userId) ?? 0) + row.costCents);
    }
    const topSpenderId =
      Array.from(spendByUser.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const topSpender = topSpenderId
      ? await prisma.user.findUnique({
          where: { id: topSpenderId },
          select: { id: true, name: true, phone: true },
        })
      : null;

    void dailyRows; // placeholder index unused; kept for future per-row breakdowns

    const feedbackCounts = { positive: 0, negative: 0 };
    for (const row of feedbackRows) {
      if (row.feedback === 1) feedbackCounts.positive = row._count._all;
      else if (row.feedback === -1) feedbackCounts.negative = row._count._all;
    }

    const recentNegative = recentNegativeRows.map((r) => ({
      messageId: r.id,
      conversationId: r.conversationId,
      userId: r.conversation.userId,
      userName: r.conversation.user?.name ?? null,
      userPhone: r.conversation.user?.phone ?? null,
      feedbackAt: r.feedbackAt,
    }));

    return res.status(200).json({
      success: true,
      data: {
        totalConversations: totals._count._all,
        totalCostCents: totals._sum.costCents ?? 0,
        totalTokensIn: totals._sum.tokensIn ?? 0,
        totalTokensOut: totals._sum.tokensOut ?? 0,
        dailySpend,
        topTools,
        failedTools,
        topSpender: topSpender && {
          userId: topSpender.id,
          name: topSpender.name,
          phone: topSpender.phone,
          costCents: spendByUser.get(topSpender.id) ?? 0,
        },
        feedbackCounts,
        recentNegative,
      },
    });
  } catch (error) {
    console.error("admin assistant stats:", error);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

// ─── GET /conversations ──────────────────────────────────────────────────────

export const listConversations = async (req: Request, res: Response): Promise<any> => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(MAX_LIMIT, Math.max(1, Number(req.query.limit) || DEFAULT_LIMIT));
    const userId = typeof req.query.userId === "string" && req.query.userId ? req.query.userId : undefined;
    const dateFrom = typeof req.query.dateFrom === "string" ? req.query.dateFrom : undefined;
    const dateTo = typeof req.query.dateTo === "string" ? req.query.dateTo : undefined;
    const hasError = req.query.hasError === "true";
    const hasNegativeFeedback = req.query.hasNegativeFeedback === "true";

    const where: Prisma.AssistantConversationWhereInput = {};
    if (userId) where.userId = userId;
    if (dateFrom || dateTo) {
      where.createdAt = {};
      if (dateFrom) where.createdAt.gte = new Date(dateFrom);
      if (dateTo) where.createdAt.lte = new Date(dateTo);
    }
    // Both filters compose into a single AND on `messages`.
    const messageConditions: Prisma.AssistantMessageWhereInput[] = [];
    if (hasError) messageConditions.push({ error: { not: null } });
    if (hasNegativeFeedback) messageConditions.push({ feedback: -1 });
    if (messageConditions.length === 1) {
      where.messages = { some: messageConditions[0] };
    } else if (messageConditions.length > 1) {
      where.AND = messageConditions.map((condition) => ({
        messages: { some: condition },
      }));
    }

    const [rows, total] = await Promise.all([
      prisma.assistantConversation.findMany({
        where,
        orderBy: { lastActiveAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          userId: true,
          actorStaffId: true,
          roleSnapshot: true,
          tokensIn: true,
          tokensOut: true,
          costCents: true,
          createdAt: true,
          lastActiveAt: true,
          archivedAt: true,
          _count: { select: { messages: true } },
          user: { select: { name: true, phone: true } },
        },
      }),
      prisma.assistantConversation.count({ where }),
    ]);

    // Error + feedback counts per shown conversation — two aggregate queries.
    const ids = rows.map((r) => r.id);
    const [errorCounts, feedbackCounts] = ids.length
      ? await Promise.all([
          prisma.assistantMessage.groupBy({
            by: ["conversationId"],
            where: { conversationId: { in: ids }, error: { not: null } },
            _count: { _all: true },
          }),
          prisma.assistantMessage.groupBy({
            by: ["conversationId", "feedback"],
            where: { conversationId: { in: ids }, feedback: { not: null } },
            _count: { _all: true },
          }),
        ])
      : [[], []];
    const errorsById = new Map(errorCounts.map((r) => [r.conversationId, r._count._all]));
    const posById = new Map<string, number>();
    const negById = new Map<string, number>();
    for (const row of feedbackCounts) {
      const bucket = row.feedback === 1 ? posById : row.feedback === -1 ? negById : null;
      if (bucket) bucket.set(row.conversationId, row._count._all);
    }

    const data = rows.map((r) => ({
      id: r.id,
      userId: r.userId,
      userName: r.user?.name ?? null,
      userPhone: r.user?.phone ?? null,
      actorStaffId: r.actorStaffId,
      role: r.roleSnapshot,
      tokensIn: r.tokensIn,
      tokensOut: r.tokensOut,
      costCents: r.costCents,
      messageCount: r._count.messages,
      errorCount: errorsById.get(r.id) ?? 0,
      positiveFeedbackCount: posById.get(r.id) ?? 0,
      negativeFeedbackCount: negById.get(r.id) ?? 0,
      createdAt: r.createdAt,
      lastActiveAt: r.lastActiveAt,
      archivedAt: r.archivedAt,
    }));

    return res.status(200).json({
      success: true,
      data,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error("admin assistant list:", error);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

// ─── GET /conversations/:id ──────────────────────────────────────────────────

export const getConversationDetail = async (req: Request, res: Response): Promise<any> => {
  try {
    const { id } = req.params;
    const conversation = await prisma.assistantConversation.findUnique({
      where: { id },
      include: { user: { select: { id: true, name: true, phone: true, role: true } } },
    });
    if (!conversation) {
      return res.status(404).json({ success: false, message: "Conversation not found" });
    }

    const totalMessageCount = await prisma.assistantMessage.count({
      where: { conversationId: id },
    });

    const messages = await prisma.assistantMessage.findMany({
      where: { conversationId: id },
      orderBy: { turn: "asc" },
      take: MESSAGE_DETAIL_CAP,
    });

    return res.status(200).json({
      success: true,
      data: {
        conversation: {
          id: conversation.id,
          userId: conversation.userId,
          actorStaffId: conversation.actorStaffId,
          role: conversation.roleSnapshot,
          tokensIn: conversation.tokensIn,
          tokensOut: conversation.tokensOut,
          costCents: conversation.costCents,
          summaryText: conversation.summaryText,
          summaryUpToTurn: conversation.summaryUpToTurn,
          createdAt: conversation.createdAt,
          lastActiveAt: conversation.lastActiveAt,
          archivedAt: conversation.archivedAt,
        },
        user: conversation.user,
        messages,
        totalMessageCount,
        messageOmittedCount: Math.max(0, totalMessageCount - messages.length),
      },
    });
  } catch (error) {
    console.error("admin assistant detail:", error);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};
