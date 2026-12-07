# AI Assistant — scope contract

This folder owns the AI-assistant pipeline. Every tool handler runs inside a
trusted `ToolContext { userId, role, actorType, staffUserId?, ... }` that is
built by the controller from JWT-verified request fields. The LLM cannot set
any `ctx` field. All data access flows from `ctx.userId` outward.

The product runs for multiple businesses on a single database. **Every read
must be scoped** or two businesses end up seeing each other's data.

## The rule (in one sentence)

> Resolve the scope anchor from `ctx.userId` **first**, then pass that anchor
> as a filter on **every** subsequent `where`, `include`, and `join` — never
> look anything up by foreign id alone.

## How services must be written

```ts
export async function computeSomething(userId: string, args: …) {
  // 1. Resolve the scope anchor from the owner's id.
  const dealer = await prisma.dealer.findUnique({
    where: { ownerId: userId },
    select: { id: true },
  });
  if (!dealer) throw new DealerNotFoundError();

  // 2. Every subsequent query carries the anchor.
  return prisma.someTable.findMany({
    where: { dealerId: dealer.id, /* … */ },
  });
}
```

The patterns to **never** use:

- `prisma.table.findMany({ where: { id: { in: ids } } })` — if `ids` came
  from an earlier query that was dealer-scoped, you still need the dealer
  filter here. A leaked id elsewhere could surface another business's row.
- `prisma.table.findUnique({ where: { id } })` from an id in the LLM args
  without first re-validating the row belongs to the acting dealer.
- `include: { children: true }` without confirming the parent's where clause
  already pins the dealer.

## Two lines of defense

1. **Role gate in `tools/executor.ts`** — a tool is only called if
   `ctx.role` is in its `roles` list. The LLM cannot invoke a dealer tool
   as a farmer or vice versa.
2. **Service scope** — the service itself re-anchors on `ctx.userId`.
   Even if the role gate were bypassed, the data query is still scoped.

## Staff vs owner

`authMiddleware` sets `req.userId = staff.ownerId` for staff logins. From the
services' point of view there is no "staff mode" — scope is always the
owner's id. `staffUserId` is only used for conversation attribution
(`AssistantConversation.actorStaffId`).

## Audit cadence

Every new service in this folder is reviewed for scope. The Phase 3 audit
(after Phases 1–4) found two one-line leaks in `dealerSalesSummaryService` and
`dealerPurchaseSummaryService` where name-lookup `findMany`s were unscoped;
both were patched. Treat every new service as audit-eligible.

## Operational guarantees documented here

- **Single-process rate limiter** (`middelware/assistantRateLimiter.ts`).
  Multi-process deploys need a shared store.
- **Single-process circuit breaker** (`guardrails/circuitBreaker.ts`). Same
  caveat.
- **Cost cap** is per owner (per business). Staff share the owner's quota.
- **Retention** archives at 7 days, hard-deletes at 30 days. See
  `retention.ts`.
