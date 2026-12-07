# AI Assistant Implementation Plan — Poultry360

> High-level plan + architecture for the in-app AI assistant.
> Review and edit freely. Code lives under `apps/backend/src/services/assistant/`.

---

## Finalized Decisions (v1)

| Decision | Choice |
|---|---|
| LLM provider | **GPT-4o-mini only** (no fallback chain in v1) |
| Chat surface | **Bottom-right floating widget** |
| Conversation retention | **7 days rolling**, soft delete, hard purge at day 30 |
| Global admin kill switch | **Env var `ASSISTANT_ENABLED`** (one platform-wide boolean read by `config/assistantGate.ts`). OFF → 404 so the feature appears absent. Promote to a DB row later if runtime UI toggle is needed. |
| Per-user access toggle | **Reuses existing `AccountFeature` system** — new `AI_ASSISTANT` feature key, admin-configurable, `defaultEnabled: false`, `applicableRoles: [DEALER]`. No new User column. Staff inherit owner's flag automatically. |
| Phase 1 scope | **Read-only Q&A** for Dealer role only |
| Phase 2 | Guided writes (AI pre-fills form, user confirms) + roll out to Farmer, Hatchery |
| Language | Nepali + English mix |

---

## Scope

- **Phase 1:** Read-only Q&A on reports/data for Dealer users
- **Phase 2:** Guided writes + farmer/hatchery/admin rollout
- Must be modular so farmer/hatchery/admin get it later with minimal change

---

## 1. Mental Model

Production ERP/SaaS assistants converge on **tool calling with a curated registry**. The LLM never sees raw APIs or SQL. It picks from a short, vetted list of "tools" and fills params.

```
User message
   ↓
LLM (classifier + slot filler) ←— sees a CURATED TOOL REGISTRY
   ↓
Picks one tool + fills params (or asks a follow-up question)
   ↓
Backend executes the tool (authenticated, scoped to THIS user)
   ↓
Returns structured data
   ↓
LLM phrases the answer in natural language (Nepali/English)
```

Why this pattern: security (LLM can't escape scope), swappability (LLM is a dependency, not a design), testability (each tool is a pure function).

---

## 2. Component Diagram

```
┌─────────────────────────────────────────────────────────────────────┐
│                         FRONTEND (React)                            │
│  ┌──────────────┐   ┌────────────────────────────────────────────┐  │
│  │ Chat widget  │──▶│  POST /api/assistant/chat                  │  │
│  │ (bottom-right│   │  { message, conversationId }               │  │
│  │  renders only│   └────────────────────────────────────────────┘  │
│  │  if user is  │                                                   │
│  │  assistant-  │                                                   │
│  │  enabled)    │                                                   │
│  └──────────────┘                                                   │
└──────────────────────────────┬──────────────────────────────────────┘
                               │ JWT (existing authMiddleware)
                               ▼
┌─────────────────────────────────────────────────────────────────────┐
│                         BACKEND (Express)                           │
│                                                                     │
│  ┌───────────────────────────────────────────────────────────────┐  │
│  │ assistantAccessMiddleware                                     │  │
│  │   1. req.userId set?                 else → 401               │  │
│  │   2. ASSISTANT_ENABLED env === "true"? else → 404             │  │
│  │   3. AccountFeature AI_ASSISTANT on?  else → 403              │  │
│  │   (Phase 5 adds: rate limit → 429, circuit breaker)           │  │
│  └─────────────────────────────┬─────────────────────────────────┘  │
│                                ▼                                    │
│  ┌───────────────────────────────────────────────────────────────┐  │
│  │ assistantController  (thin: ~80 lines)                        │  │
│  │   - load/create conversation                                  │  │
│  │   - append user msg                                           │  │
│  │   - call orchestrator                                         │  │
│  │   - persist result, return                                    │  │
│  └─────────────────────────────┬─────────────────────────────────┘  │
│                                ▼                                    │
│  ┌───────────────────────────────────────────────────────────────┐  │
│  │ orchestrator.ts  (the loop, max 5 iterations)                 │  │
│  │                                                               │  │
│  │   1. send history + tools → OpenAI                            │  │
│  │   2. response = text OR tool_call OR clarify question         │  │
│  │   3. if tool_call → execute → feed result → loop              │  │
│  │   4. if text → persist and return                             │  │
│  └──────┬──────────────────────────────────────┬─────────────────┘  │
│         ▼                                      ▼                    │
│  ┌──────────────────┐             ┌──────────────────────────────┐  │
│  │ llm/openai.ts    │             │ tools/executor.ts            │  │
│  │ GPT-4o-mini only │             │   - lookup by name           │  │
│  │                  │             │   - zod validate args        │  │
│  │ One interface:   │             │   - inject ctx (userId,role) │  │
│  │ chat(messages,   │             │   - run handler              │  │
│  │ tools) → msg     │             │   - wrap errors              │  │
│  └──────────────────┘             └──────────┬───────────────────┘  │
│                                              ▼                      │
│  ┌───────────────────────────────────────────────────────────────┐  │
│  │ Tool Registry (data, not logic)                               │  │
│  │                                                               │  │
│  │   tools/shared/     resolve_date_range, find_customer_by_name │  │
│  │   tools/dealer/     get_profit_loss, get_customer_statement…  │  │
│  │   tools/farmer/     (Phase 2)                                 │  │
│  │   tools/hatchery/   (Phase 2)                                 │  │
│  │                                                               │  │
│  │   Each tool = { name, desc, schema, roles, handler }          │  │
│  └─────────────────────────────┬─────────────────────────────────┘  │
│                                ▼                                    │
│  ┌───────────────────────────────────────────────────────────────┐  │
│  │ EXISTING services/*.ts  ← handlers CALL these, never dup logic│  │
│  │   dealerCashflowService, dealerFarmerAccountService, etc.     │  │
│  └───────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────┘
```

**Hard architectural rule:** tool handlers do not import Prisma. They only call existing service functions. This is how we avoid duplicating business logic.

---

## 3. Request Flow — the happy path

```
User: "ram ko this month ko balance?"
   │
   ▼
1. accessMiddleware passes (both toggles ON, under rate limit)
2. controller loads conversation (last 10 turns)
3. orchestrator starts loop:

   Iteration 1:
     → OpenAI(history + dealer tool registry + system prompt)
     ← tool_call: find_customer_by_name({ query: "ram" })
     executor validates ✓
     handler → dealerFarmerAccountService.findByName(userId, "ram")
     → [{id:1,"Ram Sharma"},{id:2,"Ram Thapa"}]

   Iteration 2:
     → OpenAI(history + tool_result)
     ← text: "Which Ram — Sharma or Thapa?"
     persist, return to user

User: "sharma"
   Iteration 3:
     ← tool_call: get_customer_statement({
         customer_id: 1, from: "2026-12-01", to: "2026-12-07"
       })
     handler → dealerLedgerService.getCustomerStatement(...)
     → { opening: 1200, closing: 850, movements: [...] }

   Iteration 4:
     ← text: "Ram Sharma ko this month ko balance:
              opening Rs 1,200 → closing Rs 850.
              Last payment: Dec 3, Rs 500.
              ⓘ Open full statement →"
     DONE.
```

Each iteration is persisted before the next LLM call. Mid-chain crashes do not corrupt state.

---

## 4. Access Control Layers (defence in depth)

```
┌─────────────────────────────────────────────────┐
│ Layer 1: Platform-wide kill switch              │
│   - Env var ASSISTANT_ENABLED === "true"        │
│   - Read by config/assistantGate.ts             │
│   - OFF → backend returns 404 (feature absent)  │
│   - OFF → frontend widget never renders         │
├─────────────────────────────────────────────────┤
│ Layer 2: Per-account AccountFeature             │
│   - AI_ASSISTANT feature key in existing table  │
│   - defaultEnabled: false (v1 beta)             │
│   - adminConfigurable: true, applicableRoles:   │
│       [DEALER]. Staff inherit owner via         │
│       authMiddleware's owner propagation.       │
│   - OFF → backend returns 403                   │
│   - OFF → frontend widget never renders         │
├─────────────────────────────────────────────────┤
│ Layer 3: Standard auth (existing)               │
│   - JWT required, authMiddleware sets req.userId│
├─────────────────────────────────────────────────┤
│ Layer 4: Role scoping                           │
│   - Tool.roles must include req.role            │
│   - Dealer tools unavailable to farmer, etc.    │
├─────────────────────────────────────────────────┤
│ Layer 5: Row-level scoping (existing)           │
│   - Service functions filter by req.userId      │
│   - Enforced in services, NOT in tool handlers  │
├─────────────────────────────────────────────────┤
│ Layer 6: Rate + cost limits (Phase 5)           │
│   - 100 msgs/user/day (soft cap)                │
│   - $X/business/month (hard cap, admin alert)   │
└─────────────────────────────────────────────────┘
```

Every layer is enforced in backend. Frontend hides UI as a courtesy; it is not a security boundary.

### 4a. UX principle — silent for unauthorized

A user who does not have access must **never see** an error, modal, or disabled-state message about the assistant. The feature should simply **not appear** for them. Rationale: half the point of the per-user toggle is beta/billing control — showing "access denied" to a user whose admin hasn't enabled it turns the gate into a sales pitch we didn't intend.

Concretely:

- The widget component reads an access flag at mount; if false it returns `null`. No button, no tooltip, no "coming soon".
- No toast, no error banner, no console error on failed access.
- The access flag comes from a dedicated `GET /api/v1/assistant/access` endpoint added in Phase 4. It always returns 200 with `{ enabled: boolean }` — never 403/404. (The chat endpoint still 403/404s, but the widget never reaches it because of the flag.)
- If the chat endpoint ever does return 403/404 (race condition — admin flipped mid-session), the widget silently hides itself and shows nothing. No error toast.
- The existing `GET /api/v1/account-features` endpoint already lists enabled features for the current user and could serve this purpose too — Phase 4 picks the cleaner option.

---

## 5. The Tool Contract (one shape, enforced)

```
Tool {
  name:        "get_customer_statement"
  description: "Returns opening/closing balance + movements for a customer"
  roles:       [UserRole.DEALER]   // staff login propagates as DEALER
  schema:      zod schema { customer_id, from, to }
  handler:     async (ctx, args) => { ... }
}

ctx (built once per request — the LLM cannot influence this):
  {
    userId:     req.userId      ← from JWT
    role:       req.role        ← from JWT
    businessId: req.businessId  ← from JWT
    actorType:  USER | STAFF    ← for audit
    now:        Date
    todayBs:    "2082-08-21"    ← pre-resolved BS date
  }

args (from LLM — UNTRUSTED):
  zod validate → typed object OR validation error
```

Every tool, every role, same shape.

---

## 6. Slot Filling / Clarifying Questions

Not a hand-rolled state machine. The LLM does it when the system prompt says:

> "If a tool requires a parameter you don't have, DO NOT call the tool. Ask the user a clarifying question first. Prefer suggesting common options (this week, last month) over open-ended questions."

Dates are handled by one shared tool to keep parsing in one place (reuses existing `nepalBsDate.ts`):

```
resolve_date_range({ expression: "this month" | "mangsir" | "last week" })
  → { from: "2026-12-01", to: "2026-12-07", label: "This month (Mangsir)" }
```

Every data tool then takes `from`/`to` as resolved ISO strings only.

---

## 7. Failure Modes (v1 — single provider, no fallback)

| Failure | Handling |
|---|---|
| OpenAI timeout | Retry once (500ms backoff). Still fails → "Assistant is busy, try again shortly." Log. |
| OpenAI returns 5xx | Same as timeout. |
| OpenAI returns malformed tool call | Executor rejects → reply to LLM with validation error in `tool_result`. One retry. Still bad → apologise, log for prompt tuning. |
| LLM invents tool name | "tool not found" in `tool_result`. One retry. |
| Tool handler throws | Logged with full args + stack. `tool_result: { error }` sent to LLM so it can tell user. Conversation not corrupted. |
| Tool chain hits 5-step limit | Hard stop. Return partial result, suggest user narrow the question. |
| User exceeds 100 msgs/day | 429 with reset time. |
| Business exceeds monthly $ cap | Admin alert. Assistant disabled with explanation. |
| OpenAI outage detected (>10% failures in 5-min window) | **Circuit breaker opens.** Assistant auto-disabled for all users, admin alerted. Auto-recovers after 5 minutes if healthy. |
| LLM hallucinates numbers | Every answer watermarked: *"AI-generated. Open [report] to verify."* with link to the real report. |
| Wrong-tenant data leak | Cannot happen — row-level scoping is in service layer, same code your UI already uses. |

---

## 8. Database Changes

Only additions. Zero changes to existing tables. Toggles live outside the DB (env var) or in the existing `AccountFeature` table (per-account).

```prisma
// Shipped in Phase 0 — empty until Phase 2 writes to them.
model AssistantConversation {
  id            String    @id @default(uuid())
  userId        String    // owner id — staff logins resolve here too
  actorStaffId  String?   // staff who started it; null for owner
  roleSnapshot  UserRole  // audit-stable snapshot at creation
  businessId    String?
  title         String?
  tokensIn      Int       @default(0)
  tokensOut     Int       @default(0)
  costCents     Int       @default(0)
  archivedAt    DateTime? // Phase 5 cron writes this (soft delete)
  purgedAt      DateTime? // Phase 5 cron writes this (hard delete marker)
  createdAt     DateTime  @default(now())
  lastActiveAt  DateTime  @default(now())

  @@index([userId, lastActiveAt])
  @@index([lastActiveAt])   // retention cron scan
  @@index([archivedAt])
}

model AssistantMessage {
  id             String   @id @default(uuid())
  conversationId String
  turn           Int      // monotonic per-conversation
  role           String   // "user" | "assistant" | "tool"
  content        Json     // shape finalized in Phase 2
  model          String?
  tokensIn       Int?
  tokensOut      Int?
  latencyMs      Int?
  error          String?
  createdAt      DateTime @default(now())

  @@unique([conversationId, turn])
  @@index([conversationId, createdAt])
}
```

**No new column on `User`.** Per-user access lives in the existing `AccountFeature` table as feature key `AI_ASSISTANT`. Admin flips it via the existing `PUT /api/v1/admin/users/{accountId}/features/AI_ASSISTANT` endpoint.

**No new business-settings column.** The platform-wide kill switch is env var `ASSISTANT_ENABLED` (read by `apps/backend/src/config/assistantGate.ts`).

Retention job (Phase 5): cron purges `AssistantConversation` + messages where `lastActiveAt < NOW() - 7 days` (soft delete) and hard deletes at 30 days.

---

## 9. File Layout

```
apps/backend/src/
├── controller/
│   └── assistantController.ts           NEW (~80 lines)
├── router/
│   └── assistantRoutes.ts               NEW
├── middelware/
│   └── assistantAccessMiddleware.ts     NEW
├── services/assistant/                  NEW folder — everything AI lives here
│   ├── orchestrator.ts                  the loop
│   ├── llm/
│   │   └── openai.ts                    GPT-4o-mini client
│   ├── tools/
│   │   ├── types.ts                     Tool interface, ctx type
│   │   ├── registry.ts                  role-aware lookup
│   │   ├── executor.ts                  validate + dispatch + wrap errors
│   │   ├── shared/
│   │   │   ├── resolve_date_range.ts
│   │   │   ├── find_customer_by_name.ts
│   │   │   └── find_supplier_by_name.ts
│   │   └── dealer/
│   │       ├── get_profit_loss.ts
│   │       ├── get_customer_statement.ts
│   │       ├── get_supplier_statement.ts
│   │       ├── get_pending_dues.ts
│   │       ├── get_cash_balance.ts
│   │       └── get_sales_summary.ts
│   ├── guardrails/
│   │   ├── rateLimiter.ts               per-user daily cap
│   │   ├── costTracker.ts               per-business monthly cap
│   │   └── circuitBreaker.ts            global health check
│   ├── retention/
│   │   └── purgeJob.ts                  cron, 7-day soft / 30-day hard
│   └── prompts/
│       ├── system_dealer.md
│       └── system_shared.md
```

apps/frontend (React):
```
components/assistant/
├── AssistantWidget.tsx                  bottom-right floating button + panel
├── ChatPanel.tsx                        message list + input
├── MessageBubble.tsx
├── ToolCallIndicator.tsx                "Looking up customer…" indicator
└── useAssistantAccess.ts                hook: checks both toggles; hides widget if off
```

Admin panel: add toggle rows to existing business settings page and user management page. No new admin screens required for v1.

---

## 10. DRY Principles (how we avoid repeating ourselves)

| Risk | How we kill it |
|---|---|
| Duplicating business logic in tool handlers | Hard rule: handlers call existing services. CR rejects Prisma imports in `tools/`. |
| Each tool reinventing date parsing | One `resolve_date_range` shared tool. Data tools take ISO strings only. |
| Each role rewriting the orchestrator | One orchestrator parameterized by `role`. Dealer loads `[...shared, ...dealer]`, farmer loads `[...shared, ...farmer]`. Same code. |
| Each tool defining schema in prose | zod everywhere. One `zodToJsonSchema` call generates what the LLM sees. Single source of truth. |
| Formatting profit/statement inline per tool | Shared formatters (`formatCurrency`, `formatBsDate`, `formatStatementSummary`). Already partially exist in your statement download code — reuse. |
| Retry/error handling per tool | Executor wraps every handler in uniform try/catch. Handlers just throw. |
| Access check in multiple places | One `assistantAccessMiddleware` runs before controller. Controller has zero auth logic. |

### 10a. The aggregation rule (never ask the LLM to sum rows)

Every list-returning tool **must** expose a DB-aggregated total that covers EVERY matching row, not just the top-N slice it returns. The LLM is never a source of truth for totals — even perfect arithmetic on 20 of 42 rows is still the wrong answer for "total payments received".

Pattern:

```ts
const [rows, aggregate] = await Promise.all([
  prisma.table.findMany({ where, take: LIMIT, orderBy: {...} }),
  prisma.table.aggregate({ where, _sum: {...}, _count: {_all: true} }),
  // or groupBy for per-category totals
]);
return { rows, totalBalance: aggregate._sum.x, totalCount: aggregate._count._all, omittedCount: ... };
```

Bugs this rule exists to prevent (Phase 5 polish found two):

- `get_pending_dues` initially returned top-25 rows with no `totalBalance` → LLM summed the visible rows, reporting Rs 685,969 when the true aggregate across all 8 owing customers was Rs 684,524.20. Fixed by adding a `_sum: { balance }` aggregate that always covers EVERY owing party, regardless of the 25-row cap.
- `get_customer_statement` initially returned `totalAmountInWindow` (gross sum of a positive `amount` field, mixing debits + credits = semantically meaningless) + last 20 movements. A dealer asking "how much did Ram pay this month?" would have the LLM sum PAYMENT_RECEIVED rows from the 20-row slice, missing anything beyond. Fixed with `totalsByType: Record<LedgerEntryType, {amount, count}>` via `groupBy` over every movement in the window.

Operational guidance:

- Tool `description` declares the row cap ("up to 25", "up to 20 most recent") so the LLM knows the list is partial.
- Every PR that adds a list-returning tool is reviewed against this rule.
- Tools audited clean today: `get_profit_loss`, `get_sales_summary`, `get_purchase_summary`, `get_cash_balance`, `get_supplier_statement`, `get_inventory_snapshot` — all already compute totals over full tables.

---

## 11. Observability

Every message turn logs:
```
{ convId, turn, role, model, toolName, toolArgs, toolDurationMs,
  tokensIn, tokensOut, costUsd, errorCode? }
```

Admin dashboard (v1, minimal):
- Conversation list (filter by user, date, error)
- Open conversation → every turn, every tool call + args + result
- Daily spend chart
- Top 10 called tools / top 10 failed tools (for prompt tuning)

When a dealer says "the AI gave me wrong number" you can see exactly what happened.

---

## 12. Budget Estimate

GPT-4o-mini at **$0.15 input / $0.60 output** per 1M tokens.

Assumptions for v1 dealer pilot:
- 50 active dealers
- 20 messages per dealer per day
- Average 2 tool-call iterations per message
- ~2k input tokens, ~300 output tokens per iteration (including tool registry overhead)

Rough monthly: **~$5–10/month**, flat. Scales linearly.

Monthly cost cap per business recommended: **$20**. Buffer absorbs power users without bill shock.

---

## 13. Phased Build Plan

Each phase is a discrete, ship-worthy milestone. We finish a phase before starting the next. Detailed sub-plans come later, per phase.

---

### Phase 0 — Access Scaffolding (prod-safe stub) ✅ SHIPPED LOCAL

**Goal:** Land the on/off switches and DB structure *before* any user-visible feature exists. Every later phase is revertible by flipping a toggle, with no rollback needed.

**What shipped:**
- Prisma migration `20261207124537_assistant_scaffolding` — `AssistantConversation`, `AssistantMessage` tables (empty) + `User.assistantConversations` inverse relation. No new User column.
- `AI_ASSISTANT` feature key added to the existing `AccountFeature` system (`services/accountFeatureService.ts`) — `defaultEnabled: false`, `adminConfigurable: true`, `applicableRoles: [DEALER]`.
- `config/assistantGate.ts` — reads env var `ASSISTANT_ENABLED` for the platform-wide kill switch.
- `middelware/assistantAccessMiddleware.ts` — composes 401 → 404 (global) → 403 (per-account) in that order.
- `controller/assistantController.ts` + `router/assistantRoutes.ts` — stub `POST /api/v1/assistant/chat` returning `{ code: "ASSISTANT_NOT_IMPLEMENTED" }` behind the middleware chain.
- Mounted at `/assistant` in `router/index.ts`.

**Verified when:** Backend typechecks clean. Verification curls (see plan file at `/home/sidd/.claude/plans/lets-plan-for-phase-polymorphic-sedgewick.md`) return 401 / 404 / 403 / 200 in the right scenarios.

**Admin UI:** zero changes required — the existing user-detail page auto-renders the new toggle for DEALER users via the data-driven feature list.

**Size:** S

---

### Phase 1 — Tool Infrastructure + First Tool (no LLM yet)

**Goal:** Prove the deterministic half of the pipeline end-to-end before we add the stochastic LLM on top.

**What ships:**
- `services/assistant/tools/types.ts` — `Tool` interface, `ctx` type
- `services/assistant/tools/executor.ts` — validates args with zod, injects ctx, runs handler, wraps errors
- `services/assistant/tools/registry.ts` — role-aware lookup
- `tools/shared/resolve_date_range.ts` — using existing `nepalBsDate` utils
- `tools/dealer/get_profit_loss.ts` — wraps existing dealer P&L service
- Internal dev-only endpoint `/api/assistant/_debug/invoke` to call a tool by name (behind admin role)

**Done when:** We can `curl` the debug endpoint and get real profit/loss numbers for a dealer account. No LLM anywhere.

**Depends on:** Phase 0.

**Size:** M

---

### Phase 2 — LLM Orchestrator (dev dogfood)

**Goal:** Connect OpenAI, implement the loop, verify end-to-end chat for one dev account.

**What ships:**
- `services/assistant/llm/openai.ts` — single-provider client, chat + tool-calling
- `services/assistant/orchestrator.ts` — the ≤5-iteration loop
- `prompts/system_dealer.md`, `prompts/system_shared.md`
- `assistantController` + `assistantRoutes` — real implementation of `POST /api/assistant/chat`
- Conversation + message persistence
- Dev account flipped ON via per-user toggle; global still ON

**Done when:** Sidd can open a REST client, send 5+ varied questions in Nepali/English, get correct answers backed by real data. Mid-chain crashes do not corrupt state.

**Depends on:** Phase 1.

**Size:** M

---

### Phase 3 — Full Dealer Tool Bank

**Goal:** Expand capability from 1 question type to the full Phase-1 dealer surface.

**What ships (all with zod schemas + prompt examples):**
- `tools/shared/find_customer_by_name`, `find_supplier_by_name`
- `tools/dealer/get_customer_statement`, `get_supplier_statement`
- `tools/dealer/get_pending_dues`, `get_cash_balance`
- `tools/dealer/get_sales_summary`, `get_purchase_summary`, `get_inventory_snapshot`

**Done when:** All ~10 question types work end-to-end from REST client. Slot-filling (disambiguation, missing dates) behaves correctly.

**Depends on:** Phase 2.

**Size:** M

---

### Phase 4 — Frontend Widget

**Goal:** Give it a real UI. User-facing but still gated by per-user toggle, so blast radius is controlled.

**What ships:**
- `GET /api/v1/assistant/access` — always 200 `{ enabled: boolean }`, never errors. Powers the silent-UX rule from section 4a.
- `AssistantWidget.tsx` — bottom-right floating button. Returns `null` when access flag is false. No error states, no "coming soon" message.
- `ChatPanel.tsx` — message list, input, tool-call indicator
- `useAssistantAccess.ts` — hook that reads the access endpoint; widget subscribes
- Chat-endpoint errors (403/404 from a mid-session toggle flip) silently hide the widget — no toast, no banner
- "AI-generated, verify in reports →" watermark with deep links to real reports
- Nepali/English input works, markdown rendering of responses

**Done when:** Chat works end-to-end from the widget for a dev account. Widget is invisible — no visible errors or UI leftovers — for users without the per-user flag.

**Depends on:** Phase 3.

**Size:** M

---

### Phase 5 — Guardrails + Observability

**Goal:** Everything needed to safely open to real users.

**What ships:**
- `guardrails/rateLimiter.ts` — 100 msgs/user/day
- `guardrails/costTracker.ts` — per-business monthly $ cap + admin alert at 80%
- `guardrails/circuitBreaker.ts` — auto-disables assistant if >10% OpenAI failures in 5-min window
- Admin debug dashboard: conversation list + drill-down (every turn, every tool call, every arg/result)
- Retention cron: soft-delete at 7 days, hard-delete at 30
- Spend chart + top-tools chart

**Done when:** Circuit breaker verified with simulated outage, rate limit returns 429, admin can inspect any conversation, cron deletes old convos.

**Depends on:** Phase 4.

**Size:** M

---

### Phase 6 — Dealer Beta (closed)

**Goal:** Real usage with a small blast radius. Iterate on prompts and tools from real feedback.

**What ships:**
- 2–3 real dealer accounts enabled via per-user toggle
- In-widget 👍/👎 feedback button on each assistant response
- Weekly review of flagged conversations → prompt + tool fixes
- No new code except bug fixes and prompt tuning

**Done when:** Beta runs for 2+ weeks, no critical bugs, dealers report trust in answers, cost per user is in budget.

**Depends on:** Phase 5.

**Size:** S (time-boxed, mostly operational)

---

### Phase 7 — General Dealer Rollout

**Goal:** Ship to all dealers.

**What ships:**
- `AI_ASSISTANT` definition flips `defaultEnabled` to `true` in `accountFeatureService.ts`
- Optional: admin-side script that bulk-inserts an enabled `AccountFeature` row for every existing dealer so the flag is explicit rather than implicit
- Onboarding copy / changelog entry
- Monitoring dashboards on-call ready

**Done when:** All dealer users have it, 2 weeks of stable operation at full load, cost tracking matches estimate.

**Depends on:** Phase 6.

**Size:** S

---

### Phase 8 (future) — Guided Writes

**Goal:** Expand from read-only Q&A to AI-composed, user-confirmed writes.

**Scope sketch (detail later):**
- New tool category: `compose_*` tools (e.g., `compose_sale`, `compose_mortality_log`) that return a **draft payload**, not a commit
- Widget renders the draft in a confirmation form; user taps Confirm → existing write endpoint runs
- Write audit tags the entry as AI-assisted

**Depends on:** Phase 7.

---

### Phase 9 (future) — Farmer + Hatchery Rollout

**Goal:** Copy the dealer success to the other roles.

**Scope sketch:**
- `tools/farmer/*` tool bank (Avash owns UX)
- `tools/hatchery/*` tool bank
- Same orchestrator, same guardrails, same widget — only the tool registry differs
- Separate per-user rollout per role

**Depends on:** Phase 7 (optionally Phase 8).

---

### Phase size legend

- **S** — 1–2 focused days
- **M** — 3–6 focused days
- **L** — 1–2 weeks
- *(Estimates assume reuse of existing services; each phase has its own detailed plan before we start.)*

---

## Sources

- [DeepSeek API pricing](https://api-docs.deepseek.com/quick_start/pricing) *(reference — not used in v1)*
- [DeepSeek function calling reliability (independent eval)](https://github.com/deepseek-ai/DeepSeek-V3/issues/1108) *(why we chose GPT-4o-mini)*
- [LLM pricing comparison 2026](https://aicostcheck.com/blog/ai-cost-per-million-tokens-2026)
- [Cheapest LLMs for function calling 2026](https://llmtest.io/blog/cheapest-llms-function-calling-2026)
- [Nepali LLM benchmark](https://www.researchgate.net/publication/408986977_How_Well_Does_AI_Understand_Nepali_A_Multi-Task_Benchmark_of_Large_Language_Models_and_Embedding_Models_on_a_Low-Resource_Language)
