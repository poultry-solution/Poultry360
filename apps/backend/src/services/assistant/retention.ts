import prisma from "../../utils/prisma";

/**
 * Retention cron for assistant conversations.
 *
 * - Soft-archive conversations whose `lastActiveAt` is > 7 days old by
 *   setting `archivedAt = NOW()`. Archived rows are excluded from the
 *   "current conversation" lookup (see conversationService).
 * - Hard-delete conversations whose `lastActiveAt` is > 30 days old. The
 *   AssistantMessage FK cascades on delete, so all turns go too.
 *
 * Mirrors the `startReminderDispatcher` / `startBusinessAuditArchiver`
 * pattern: setInterval with a `running` flag so overlapping ticks can't
 * pile up if a run takes longer than the interval. Runs once at boot and
 * every hour thereafter.
 */

const TICK_MS = 60 * 60 * 1000; // 1h
const SOFT_DAYS = 7;
const HARD_DAYS = 30;

let running = false;
let started = false;

export function startAssistantRetention(): void {
  if (started) return;
  started = true;

  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const now = Date.now();
      const softCutoff = new Date(now - SOFT_DAYS * 24 * 60 * 60 * 1000);
      const hardCutoff = new Date(now - HARD_DAYS * 24 * 60 * 60 * 1000);

      const [softResult, hardResult] = await Promise.all([
        prisma.assistantConversation.updateMany({
          where: { lastActiveAt: { lt: softCutoff }, archivedAt: null },
          data: { archivedAt: new Date() },
        }),
        prisma.assistantConversation.deleteMany({
          where: { lastActiveAt: { lt: hardCutoff } },
        }),
      ]);

      if (softResult.count > 0 || hardResult.count > 0) {
        console.log(
          JSON.stringify({
            level: "info",
            service: "assistant",
            action: "retention",
            archived: softResult.count,
            deleted: hardResult.count,
          }),
        );
      }
    } catch (error) {
      console.error("[assistant retention] tick failed", error);
    } finally {
      running = false;
    }
  };

  // First tick runs soon after boot, then every hour.
  setTimeout(tick, 5000);
  setInterval(tick, TICK_MS);
}
