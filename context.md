# Poultry360 — Project Context

> Last checked: 2026-10-04. This is the main long-term work note. When a feature plan is done or
> replaced, move its useful result and any open work here, then remove the old plan file.

## Overview

**Poultry360** is a three-tier management system for the poultry supply chain:

| Tier | Role | Key Features |
|------|------|--------------|
| **Company** | Independent business | Product catalog, company sales, supplier and dealer records |
| **Dealer** | Independent business | Inventory, manual customers and suppliers, product sales, Broiler settlement |
| **Farmer** | Independent business | Farm operations, batch tracking, sales and expenses |
| **Admin** | System | Cross-tier management and reporting |

Each business account owns its own data. The system supports inventory, sales, payments,
vaccinations, reminders, staff access, and push notifications without automatic cross-account
sales, payment requests, or balance updates.

---

## Project Structure

```
Poultry360/
├── apps/
│   ├── backend/          # Express 5 API, Prisma
│   └── frontend/         # Next.js 15 App Router
├── pnpm-workspace.yaml   # pnpm workspaces config
└── package.json
```

> **Note:** The `/packages/` folder is deprecated and no longer used. Do not import from or modify it.

**Stack:** Next.js 15, React 19, TanStack Query, Zustand, Express 5, Prisma, PostgreSQL, Tailwind CSS, Radix UI

**Run:** `pnpm install && pnpm dev` from repo root

---

## Key Documentation

| Document | Purpose |
|----------|---------|
| [README.md](./README.md) | Project setup and main commands |
| [DEPLOYMENT.md](./DEPLOYMENT.md) | Subdomain config, env vars, build process |
| `apps/frontend/src/fetchers/README.md` | TanStack Query patterns |
| `apps/frontend/src/common/README.md` | Shared frontend code |
| `apps/backend/TESTING_SETUP.md` | Backend test setup |

---

## Independent Business Accounts (Critical)

The current product direction is independent accounts. A Company, Dealer, Farmer, Hatchery, or
other business account must not automatically create, update, or settle records in another
account.

- Sales, purchases, inventory, balances, and payments belong to the account that records them.
- Use manual customers and manual suppliers for Dealer operations.
- Do not add new connection requests, shared carts, consignment flows, payment-request flows, or
  cross-account balance synchronization.
- Older connection-related models, routes, and service code remain only for historical data and
  backwards compatibility. Do not extend them for new work.
- One active exception must be handled with care: Company-owned dealer sales and payments still
  use `CompanyDealerAccount`, `CompanyDealerPayment`, and `CompanyDealerAccountService`. This is
  the Company's own ledger flow. Do not remove it just because its model name joins Company and
  Dealer. It must not create a new request, approval, or two-way sync flow.

---

## Authentication & Authorization

### Flow

1. **Login** `POST /auth/login` → returns `accessToken` + sets `refreshToken` as httpOnly cookie
2. **Frontend** stores `accessToken` in Zustand (persisted to localStorage)
3. **Axios interceptor** adds `Authorization: Bearer <token>` to requests
4. **On 401:** interceptor calls `/auth/refresh-token` (uses httpOnly cookie), retries request
5. **On refresh failure:** clears auth, redirects to `/auth/login`

### Roles

| Role | Route Prefix | Default Dashboard |
|------|--------------|-------------------|
| `OWNER` | `/farmer/*` | `/farmer/dashboard/home` |
| `DEALER` | `/dealer/*` | `/dealer/dashboard/home` |
| `COMPANY` | `/company/*` | `/company/dashboard/home` |
| `HATCHERY` | `/hatchery/*` | `/hatchery/dashboard/home` |
| `SUPER_ADMIN` | `/admin/*` | `/admin/dashboard` |

Backend enforces roles via `authMiddleware(req, res, next, [allowedRoles])`. Frontend uses `AuthGuard` + `RoleBasedMiddleware` for route protection. The `MANAGER` role was removed on 2026-10-18 (migration `20261018000000_remove_manager_role`); it was never surfaced in any UI and left prod with zero rows.

Ownership is enforced at the handler level, not just the route. Farmer by-id and list handlers compose `batchScopedBy(userId, role)` / `farmScopedBy(userId, role)` from `apps/backend/src/services/ownershipService.ts` into their Prisma `where`, and list filters (`?farmId=`, `?batchId=`) are pre-checked with `userOwnsFarm` / `userOwnsBatch`. Non-matching requests return 404 (not 403), to prevent id enumeration. `SUPER_ADMIN` returns an empty where fragment (admin bypass).

### Account Relationships

Do not treat account relationships as a live workflow. New records are independent; any older
linked-account data must remain readable without causing new side effects in another account.

### Onboarding Approval

`User.status = ACTIVE` and onboarding approval are separate checks. A new account with a
`UserOnboardingPayment` record remains blocked while `lockedUntilApproved` is true and its state
is not `PAYMENT_APPROVED`. Super Admin must approve it from **Payment Approvals**; that approval
unlocks the account as well as setting the user status active. Demo and clean local seeds create
approved onboarding records so their accounts can log in immediately.

---

## Frontend Routing

### Subdomain Strategy

Production uses subdomain-based routing. Middleware (`apps/frontend/middleware.ts`) rewrites paths:

| Subdomain | Internal Path |
|-----------|---------------|
| `farmer.p360.com/dashboard` | `/farmer/dashboard` |
| `dealer.p360.com/dashboard` | `/dealer/dashboard` |
| `company.p360.com/dashboard` | `/company/dashboard` |
| `admin.p360.com/dashboard` | `/admin/dashboard` |

**Local dev:** Access routes directly at `localhost:3000/farmer/*`, etc.

### Layout Hierarchy

```
Root Layout (providers)
  └─ Role Layout (AuthGuard)
      └─ Dashboard Layout (Sidebar, Topbar, MobileBottomNav)
          └─ Page
```

### Provider Stack (order matters)

```
AuthProvider → QueryProvider → InventoryProvider → ToastProvider → LoadingProvider → RoleBasedMiddleware → AuthGuard
```

---

## State Management

### TanStack Query (Server State)

API data uses TanStack Query hooks in `apps/frontend/src/fetchers/`. Keep one typed key family per
domain. Create invalidates list and scoped-list keys; update invalidates detail and related lists;
delete removes the detail key and invalidates lists. See the fetcher README for examples.

### Zustand (Auth State)

`apps/frontend/src/common/store/store.ts` holds `user`, `accessToken`, `isAuthenticated`. Persisted to localStorage.

### React Context

- **InventoryContext:** Local UI state for inventory views

---

## Backend Architecture

### API Structure

All routes prefixed with `/api/v1`. Organized by domain in `apps/backend/src/router/`.

| Category | Routes | Purpose |
|----------|--------|---------|
| Auth | `/auth` | Login, register, refresh, logout |
| Dealer | `/dealer/*` | Products, sales, cart, ledger |
| Company | `/company/*` | Products, sales, analytics |
| Farms/Batches | `/farms`, `/batches` | Farm and batch CRUD |
| Inventory | `/inventory` | Stock tracking |
| Notifications | `/notifications`, `/reminder-notifications` | Push + reminders |

### Controller-Service Pattern

```
Request → authMiddleware → Controller (validate, extract userId/role) → Service (business logic) → Prisma → Response
```

Services handle transactions, state machines, and domain logic. Controllers handle HTTP concerns.

### Key Services

| Service | Purpose |
|---------|---------|
| `CompanyDealerAccountService` | Active Company-owned dealer sale/payment ledger; keep it one-sided and do not turn it into account sync |
| `DealerService` | Dealer operations, farmer/customer balance-based ledger |
| `farmerFcrService` | Raw FCR, cFCR, freshness, history rebuilds, and dashboard totals for Farmer Broiler batches |
| `ownershipService` | Scoped-WHERE fragments (`batchScopedBy`, `farmScopedBy`) and ownership asserts (`userOwnsFarm`, `userOwnsBatch`) for farmer by-id and list endpoints. SUPER_ADMIN bypasses. |
| `SocketService` | JWT socket auth, room management, real-time events |
| `webpushService` | Web Push notifications |
| `ReminderCronService` | Cron job for vaccination/reminder notifications |

---

## Real-time (Socket.IO)

- Socket connections use JWT auth. Conversation rooms handle messages, typing, read state, and
  presence; offline users can receive Web Push.
- Message types are TEXT, IMAGE, VIDEO, AUDIO, PDF, DOC, BATCH_SHARE, and FARM_SHARE.
- Main events are `join_conversation`, `send_message`, `typing_start`/`typing_stop`, and
  `mark_messages_read`.

---

## Environment Variables

```
PORT                 # Server port (default: 8081)
JWT_SECRET           # Access token secret
JWT_REFRESH_SECRET   # Refresh token secret
DATABASE_URL         # PostgreSQL connection string
VAPID_PUBLIC_KEY     # Web push public key
VAPID_PRIVATE_KEY    # Web push private key
NODE_ENV             # development/production/test
```

---

## Development Guidelines

### Adding Features

| Task | Location | Notes |
|------|----------|-------|
| New API route | `apps/backend/src/router/` | Create route file, add to `index.ts` |
| New controller | `apps/backend/src/controller/` | Extract userId from `req.userId`, validate with Zod |
| New service | `apps/backend/src/services/` | Business logic, transactions |
| Schema change | `apps/backend/prisma/schema.prisma` | Run `prisma migrate dev` |
| New query hook | `apps/frontend/src/fetchers/` | Follow `*Keys` + `useGet*`/`useCreate*` pattern |
| New page | `apps/frontend/src/app/[role]/dashboard/` | Use role layout, wrap with AuthGuard |

### Response Format

```typescript
// Success
{ success: true, data: any, message?: string }

// Error
{ message: string, error?: string }
```

### Common Patterns

1. **Independent account changes:** Keep all writes within the acting business account. Do not add cross-account side effects.
2. **New entity:** Add Prisma model → create service → create controller → create route → create frontend query hooks
3. **Role-specific feature:** Add route under role prefix, enforce role in authMiddleware, use role layout on frontend

---

## Dealer Accounting Notes

- Dealer customers and suppliers are manual, dealer-owned records. Positive `Customer.balance`
  means the customer owes the Dealer; positive `DealerManualCompany.balance` means the Dealer owes
  the supplier. New Dealer work must not write to `CompanyDealerAccount`.
- Estimated profit is normal product sales plus settled Broiler margin minus recorded purchases.
  Broiler proceeds held for a farmer are not Dealer sales or profit.
- Broiler settlement is a small optional add-on. It groups unsettled Broiler sales by source
  farmer, uses the proceeds to clear that farmer's due balance, pays the rest to the farmer, and
  records only the Dealer margin as income.
- `DealerSale.settlementId` stops a second settlement. `BroilerSaleSettlement` keeps the final
  record. The buyer and source farmer must be different manual customers.
- Use **Broiler** in the UI. Some old fields and the route
  `/dealer/dashboard/sales/chicken-by-farmer` still use “chicken” for compatibility.

---

## Dealer Staff Accounts

- `StaffUser` is a login tied to one owner account and uses `/staff-auth/login` with
  `actorType: STAFF`. `Staff` is a separate payroll record; never use it for login.
- Dealer staff work only in their owner's scope. Extra permissions control financial summaries,
  Cash in Hand, and payroll staff work. Staff cannot open Business Activity or Staff Access.
- Disabling a staff login ends its access. Staff do not use normal onboarding or password reset.

---

## Shared Staff Operations and Account Features

Staff Operations is complete for Dealer, Hatchery, Farmer, and Company. All four modules reuse
the same staff login, account feature, permission, lockout, navigation, and audit design.

- `DEALER_STAFF_OPERATIONS`, `HATCHERY_STAFF_OPERATIONS`, `FARMER_STAFF_OPERATIONS`, and
  `COMPANY_STAFF_OPERATIONS` are on by default and can be changed by Super Admin for each account.
- Turning one off blocks new staff login, token refresh/check, and active staff API requests at
  once. It hides staff access, payroll staff work, and owner activity UI without deleting data.
- Staff Access and Business Activity are owner-only in every module. A direct link must not let a
  staff user open them. Staff also cannot read or change the owner's notifications.
- Each module has a basic work permission plus separate permissions for private totals, analytics,
  cash where used, and payroll staff work. Company daily supplier, purchase, production, product,
  dealer, sale, and payment work belongs to Company Operations; private totals and Analytics are
  separate permissions.
- Farmer Broiler and Layer use one `OWNER` account, one Farmer dashboard, and one staff setup. Do
  not create separate Broiler and Layer staff systems.
- Admin Account Usage is count-only and role-aware. It shows lifetime and last-30-day totals, not
  customer or supplier rows. It does not add billing or plan limits.
- The Admin home uses live account, farm, batch, bird, queue, registration, and activity totals. Do
  not add made-up revenue, rankings, or system-health scores.

The shared feature list is in `apps/backend/src/services/accountFeatureService.ts` and mirrored in
`apps/frontend/src/fetchers/accountFeatureQueries.ts`. Check a feature before its page, query,
poller, provider, or socket work starts, and reuse the same TanStack Query cache key.

---

## Business Activity Audit

- `BusinessAuditLog` is the immutable, account-scoped business trail. It is separate from the
  legacy `AuditLog` model and stores only safe actor, target, action, amount/quantity-style
  metadata, description, timestamp, and archive state—never credentials or full snapshots.
- Phase 1 covers Dealer sales and payments, inventory adjustments, supplier purchases/payments,
  Broiler settlements, staff-login changes, and Super Admin account, Dealer, Company, blog, and
  landing-review changes. Account approval/rejection and feature changes include richer scope
  metadata.
- Dealer owners view their account at `/dealer/dashboard/activity`; staff cannot view activity.
  Super Admin views all records at `/admin/dashboard/activity`.
- Both pages have server-scoped filtering and CSV, Excel, and PDF export. Records older than 10
  days receive `archivedAt` via the backend audit archiver and are hidden by default, not deleted.
- Chat with Doctor was removed (2026-10-15); old `chat.message.*` audit rows may still exist.
  Login/logout auditing records only successful normal-user and staff sign-ins/sign-outs as
  `auth.login.succeeded` and `auth.logout.succeeded`. These records are visible and exportable
  only to Super Admin; normal users and staff never receive them. Successful sign-ins also have
  a separate `AuditSecurityMetadata` row containing only IP address, browser family, operating
  system family, device type, and an optional trusted-header country/region. It is visible only to
  Super Admin, expires after 30 days, and is deleted without changing the immutable audit event.
  Never store credentials, tokens, cookies, session IDs, raw user-agent strings, browser versions,
  precise location, or data from an external geo-IP provider. Do not audit page views, exports,
  failed actions, token refreshes, or notifications.

---

## Date Handling (Nepal Timezone)

Nepal-only app (UTC+05:45). Live server runs Docker-UTC; dev Macs run Nepal time — that gap is where every historical bug came from.

### Architecture in one line

**AD is the spine. BS is paint at two seams: the BS picker (BS → AD before submit) and the display (AD → BS at render).** The backend stores, filters, aggregates, and compares in AD only.

### Storage convention

- **Day-only fields** (e.g. `Sale.date`, `Expense.date`): `DateTime` column holding UTC midnight of the AD day the user picked (`2026-10-19T00:00:00.000Z` means "that AD Nepal day"). Write with `new Date("YYYY-MM-DD")` (or `` `${day}T00:00:00.000Z` ``).
- **Moments** (e.g. `createdAt`): real UTC instants. Group/filter by Nepal day via the helpers; never by raw `date_trunc('day', col)`.
- **Optional cached `bsDate` columns**: snapshots derived from the AD `date`. Never the source of truth, never filtered on.

### Where BS *does* appear in the backend (and why it's still AD-canonical)

| Helper | Returns | Why it's safe |
|---|---|---|
| `toNepalBsDayString(date)` | BS string | For writing cached `bsDate` columns only |
| `getNepalBsMonthWindow(now?)` | **AD `Date` bounds** (`currentStart`, `previousStart`, …) | BS math lives inside the helper; Prisma only sees AD |
| `bsMonthOfDayKey` / `bsMonthStartDayKey` | BS number from AD day-key | Used as `Map` keys for analytics grouping; underlying query is AD |

Everything else named `nepal*` (`toNepalDayKey`, `nepalBatchDay`, `startOfNepalDay`, …) is **AD-Nepal** — it means the UTC+5:45 timezone, not the BS calendar.

### Helper modules

| Module | Role |
|---|---|
| `apps/backend/src/utils/nepalBsDate.ts` | `toNepalDayKey`, `toNepalBsDayString`, `getNepalBsTodayString`, `getNepalBsMonthWindow`, `nepalBatchDay`, `bsMonthOfDayKey` |
| `apps/backend/src/utils/dealerSaleDateRange.ts` | `parseNepalRange` (user filter pair; `{ok, filter}`/`{ok:false, message}`), `parseNepalBoundary` (single required bound; throws on malformed), `parseOptionalNepalBoundary` (⚠️ internal-only silent-null fallback — never request filters), `parseDealerDateRange` (legacy both-or-nothing contract) |
| `apps/backend/src/services/farmerFcrService.ts` | `startOfNepalDay`, `endOfNepalDay` for day-window filters |
| `apps/frontend/src/common/lib/nepali-date.ts` | `getNepalTodayAd`, `toNepalDayAd`, `nepalNoonFromAdDay`, `convertADtoBS`, `convertBSToAD`, `formatBSLong`, `nepalInclusiveRangeToIsoParams`, `differenceInNepalDays`, `NEPAL_TIME_ZONE` |
| `apps/frontend/src/common/hooks/useCalendar.ts` | `toDisplayDate`, `formatRelativeDate` for `<DateDisplay/>` and forms |

### Cheat sheet

| Situation | Frontend | Backend |
|---|---|---|
| "today" default on a form | `getNepalTodayAd()` | `toNepalDayKey(new Date())` |
| Posting a picked AD day as a day-only field | `nepalNoonFromAdDay(adYmd)` | — |
| Day a timestamp falls on | `toNepalDayAd(x)` | `toNepalDayKey(x)` |
| Display AD as BS | `convertADtoBS(x)` or `<DateDisplay/>` | — never display server-side |
| User-supplied range filter on a list endpoint | `nepalInclusiveRangeToIsoParams(...)` emits ISO | `parseNepalRange(startDate, endDate)` — 400 on malformed/inverted, apply `rangeResult.filter` to Prisma `where.date` |
| Single required bound (not a pair) | `nepalInclusiveRangeToIsoParams(...)` | `parseNepalBoundary(x, "start"\|"end")` — throws on malformed, catch at controller to return 400 |
| Internal fallback window (analytics default) | — | `parseOptionalNepalBoundary(x, …)` — ⚠️ silently returns null; never use for request filters |
| Current BS month boundaries | ask backend | `getNepalBsMonthWindow()` |
| Batch day number | `nepalBatchAge(start)` | `nepalBatchDay(start, now)` |
| Format a UTC moment in Nepal time | `toLocaleString(…, { timeZone: NEPAL_TIME_ZONE })` | — |
| "N days from today" | `toNepalDayAd(new Date(Date.now() + n*86400000))` | `toNepalDayKey(new Date(Date.now() + n*86400000))` |

### Flow

```
BS picker ─ convertBSToAD ─▶ AD "YYYY-MM-DD"
                            │
                            ▼ POST { date: "2026-10-19T00:00:00.000Z" }
                      backend `new Date(payload.date)` ─▶ Prisma (AD UTC midnight)
                            │
                            ▼ GET (ISO string)
                      <DateDisplay/> ─ convertADtoBS ─▶ "Magh 5, 2082"
```

Filter flow: UI sends AD day keys → `parseNepalBoundary("start"/"end")` builds Nepal 00:00 / 23:59:59.999 moments → Prisma `gte`/`lte`.

### Anti-patterns (break between 00:00–05:45 Nepal time)

```ts
new Date().toISOString().split("T")[0]      // ❌ UTC day, not Nepal day
date.toLocaleDateString()                   // ❌ device TZ
new Date("YYYY-MM-DD") as a filter bound    // ❌ UTC midnight, loses the 5:45h window
new Date(`${ad}T12:00:00`)                  // ❌ browser-local TZ; use nepalNoonFromAdDay(ad)
setHours(0, 0, 0, 0)                        // ❌ server-local day
new Date(a) > new Date(b) for day compares  // ❌ use toNepalDayKey(a) vs toNepalDayKey(b)
date_trunc('day'/'month', col) in SQL       // ❌ server UTC; use `col + interval '5 hours 45 minutes'`
```

### Regression rule

- UTC/Nepal sweep completed 2026-11-16. Do not reintroduce server-local or browser-local day math.
- Browser-TZ anchor bug fixed 2026-11-20: bare `new Date(\`${ad}T12:00:00\`)` on dealer + farmer write paths was parsed in device-local TZ, which silently shifted the stored instant to the next Nepal day for any user on a non-Nepal browser (confirmed one dealer staff on US Pacific). All 10 call sites now route through `nepalNoonFromAdDay(ad)` (returns `${ad}T12:00:00+05:45` as a `Date`). When adding any new write path that posts a picked day, use this helper — never a bare `T...` string.
- Jest in both apps defaults `process.env.TZ = "UTC"` (see `apps/backend/test/setup.ts`, `apps/frontend/jest.setup.ts`). Override with `TZ=Asia/Kathmandu` to cross-check. Shared date tests must pass under both.
- Intentional cross-screen BS/AD split in `dashboardController.getDashboardFinancialSummary`: BS for "this month" card (per issue #175), AD for quarter/year/trend. Comment in the switch — do not "fix" by homogenizing.

---

## Farmer Raw FCR and cFCR

The old FCR review and the later cFCR plan are complete and replaced by
`apps/backend/src/services/farmerFcrService.ts`.

- FCR and cFCR apply only to Broiler batches. Layer batches return not applicable.
- Raw FCR uses feed in kilograms divided by produced live-weight gain. It includes valid sold-bird
  weight plus the valid weight of birds still alive. Natural deaths and batch-closure deaths are
  not output birds.
- The service keeps current, stale, and final states. Missing or bad feed, weight, sale weight,
  bird counts, or close data returns a clear unavailable state instead of a false zero.
- FCR history is rebuilt from source data and is not an audit log. Rebuilds are safe to repeat and
  can change old points after a feed, weight, sale, mortality, close, or setting edit.
- `FARMER_CFCR` is a Farmer-owned setting, off by default and not controlled by Admin. Turning it
  off hides cFCR fields and charts but does not delete data or change raw FCR.
- New Broiler batches use a 2.00 kg target and a 0.40 correction per kg. Active batch settings can
  be changed; closed batch settings are locked. Old closed batches with no settings stay without
  cFCR.

```text
outputBirdCount = soldBirds + remainingBirds
averageOutputWeightKg = producedLiveWeightKg / outputBirdCount
cFCR = rawFCR + ((targetWeightKg - averageOutputWeightKg) * correctionFactorPerKg)
```

The dashboard uses weighted results, not a simple average:

```text
raw FCR = sum(feedKg) / sum(weightGainKg)
```

Only fresh/final batches are used. cFCR is weighted by weight gain. If eligible batches use
different targets or factors, no single cFCR is shown.

Main migrations:

- `20260930014850_update_fcr_calculation`
- `20260930034410_update_fcr_calculation_2`
- `20260930163426_backfill_farmer_feed_kg`
- `20261001235403_added_cfcr_part`

---

## Purchase Bill Upload

Optional supplier purchase bill images are built for Farmer, Hatchery, Dealer, and Company.

- Each module has its own self-controlled setting, off by default. Admin does not control it.
- Use the shared `ImageUpload` flow, image files only, at most 10 MB, in
  `poultry360/purchase-bills`.
- A bill is optional. Block save and close while upload is running, show a preview before save,
  and show a View link in purchase history only while the feature is on.
- A bill must never change stock, balance, expense, feed, FCR, discount, or payment values.
- Farmer stores the URL in `EntityTransaction.imageUrl`; Hatchery uses
  `HatcherySupplierTxn.receiptImageUrl`; Dealer uses `DealerManualPurchase.billImageUrl`; Company
  uses `CompanyPurchase.billImageUrl`.
- Migration `20261001115141_add_purchase_bill_fields` adds the nullable Dealer and Company fields.
  Apply it in each target database before testing those flows.

Farmer, Hatchery, and Dealer were manually approved during the phased work. Company code and
tests are done, but its migration and manual flow still need to be checked in each target setup.
The final cleanup is also open: safely remove unused Cloudinary files after a cancelled upload or
a deleted/voided purchase, check every purchase entry point, and decide whether exports need URLs.

---

## Connection Workflow Removal Status

The product uses simple manual, account-owned work. Do not bring back connection approval,
payment-request, shared-cart, consignment, or automatic cross-account balance flows.

- Farmer to Dealer cleanup: done.
- Dealer to Farmer cleanup: done.
- Dealer to Company cleanup: main manual flow is in place, but old names and unused code still need
  a careful pass.
- Company to Dealer cleanup: still needs a final UI, backend, test, and data-model review.

Keep old history readable where needed. Remove an old model only after all reads, reports, tests,
and migration needs are known. `companyLedgerController` now returns zero for removed payment
requests, but it still exposes an `activeConsignments` field that needs review. There are also two
Company payment entry paths (`companyDealerAccountController.recordDealerPayment` and
`companyLedgerController.addCompanyPayment`); join them before deleting either one.

Regression checks for this cleanup must cover manual sales, direct payments, ledgers, inventory,
dashboard totals, route links, labels, and old history.

---

## Quick Reference

- **Run dev:** `pnpm dev` from repo root
- **Schema:** `apps/backend/prisma/schema.prisma`
- **Routes:** `apps/backend/src/router/index.ts`
- **Frontend queries:** `apps/frontend/src/fetchers/`
- **Auth store:** `apps/frontend/src/common/store/store.ts`
- **Account features:** `apps/backend/src/services/accountFeatureService.ts`
- **Farmer FCR/cFCR:** `apps/backend/src/services/farmerFcrService.ts`
- **Dealer staff access:** `apps/frontend/src/app/(protected)/dealer/dashboard/staff-access/page.tsx`
- **Staff authentication:** `apps/backend/src/router/staffAuthRoutes.ts`

### Local Seed Commands

- `pnpm --filter backend seed:demo:dealer` — demo dealer with sample data.
- `pnpm --filter backend seed:clean:dealer` — creates one empty local dealer account for accounting checks. It refuses to overwrite
  an existing account. Override the phone/password with `P360_CLEAN_DEALER_PHONE` and
  `P360_CLEAN_DEALER_PASSWORD` if needed.
- Current clean local account: `+9779800360099` with the configured clean-seed password.
- `pnpm --filter backend seed:admin:local` — local Super Admin login (needs `P360_DEMO_SUPER_ADMIN_PASSWORD`; refuses non-localhost databases).
- `pnpm --filter backend seed:demo:farmer` — realistic demo farmer entered through the API (backend must be running).
- Old dealer, company, hatchery, inventory, clean-dealer and blog seeds were removed; new ones will be written per module.

---

## AI Assistant (in progress)

Full design: `ai_implemtation_plan.md`. Latest per-phase plan: `~/.claude/plans/lets-plan-for-phase-polymorphic-sedgewick.md`.
Envs needed in dev: `ASSISTANT_ENABLED=true`, `OPENAI_API_KEY=sk-…` (both in `apps/backend/.env`).

### Where things live

```
apps/backend/src/
├── config/assistantGate.ts              env var ASSISTANT_ENABLED gate
├── middelware/
│   └── assistantAccessMiddleware.ts     401 → 404 (global) → 403 (per-account)
├── controller/
│   ├── assistantController.ts           POST /assistant/chat (real, Phase 2)
│   └── assistantDebugController.ts      POST /assistant/_debug/invoke (dev-only)
├── router/assistantRoutes.ts            mount; debug route behind NODE_ENV guard
├── services/
│   ├── dealerProfitService.ts           compute profit summary (Phase 1 extract)
│   ├── dealerCustomerService.ts         search / statement / pending dues (Phase 3)
│   ├── dealerSupplierService.ts         search / statement / pending dues (Phase 3)
│   ├── dealerSalesSummaryService.ts     totals + top-5 customers (Phase 3)
│   ├── dealerPurchaseSummaryService.ts  totals + top-5 suppliers (Phase 3)
│   ├── dealerInventoryService.ts        snapshot + canViewInventoryValues (Phase 3)
│   └── assistant/
│       ├── orchestrator.ts              THE LOOP: ≤5 iterations, LLM ↔ tools
│       ├── conversationService.ts       getOrCreate / append / loadContext / summarise
│       ├── messageContent.ts            {text|tool_calls|tool_result} ↔ OpenAI msg
│       ├── llm/openai.ts                gpt-4o-mini client, 30s timeout + 1 retry
│       ├── prompts/
│       │   ├── loader.ts                reads MD, caches, templates {{VAR}}
│       │   ├── system_shared.md         base: language mirror, currency, date rules
│       │   └── system_dealer.md         dealer persona + typical questions
│       └── tools/
│           ├── types.ts                 Tool, ToolContext (+staff fields), ToolResult
│           ├── registry.ts              Map<name,Tool>; registerTool / getToolByName
│           ├── executor.ts              executeTool(name, args, ctx) — never throws
│           ├── index.ts                 side-effect imports for every tool
│           ├── shared/
│           │   ├── resolve_date_range.ts
│           │   ├── find_customer_by_name.ts
│           │   └── find_supplier_by_name.ts
│           └── dealer/
│               ├── get_profit_loss.ts
│               ├── get_sales_summary.ts
│               ├── get_purchase_summary.ts
│               ├── get_cash_balance.ts
│               ├── get_pending_dues.ts
│               ├── get_customer_statement.ts
│               ├── get_supplier_statement.ts
│               └── get_inventory_snapshot.ts
```

### Request flow — real chat (Phase 2)

```
POST /assistant/chat { message, conversationId? }
  → authMiddleware → assistantAccessMiddleware (global + per-account gates)
  → assistantController.postChat → build ToolContext
     (userId=owner, role, actorType, staffUserId?, now, todayBs)
  → orchestrator.runOrchestrator:
     1. conversationService.getOrCreateConversation (scope-guards on userId)
     2. appendMessage(user, {type:"text", text})
     3. loadContextMessages → last 20 + optional stored summary
     4. buildSystemPrompt(role, {TODAY_BS, TODAY_AD, BUSINESS_NAME})
     5. buildOpenAiTools(role) ← getToolsForRole + z.toJSONSchema
     6. LOOP (≤5 iter):
        OpenAI call → assistant message
        if tool_calls:
          appendMessage(assistant, {type:"tool_calls", calls})
          for each call: executeTool → appendMessage(tool, {type:"tool_result"})
          continue
        else (text):
          appendMessage(assistant, {type:"text"})
          recordConversationUsage (tokens, cents, lastActiveAt)
          return { text, toolCallsCount, latencyMs }
     7. if cap hit → synthetic apology, same persistence path
  → 200 { conversationId, reply, tokensIn, tokensOut }
```

Dev-only shortcut: `POST /assistant/_debug/invoke { tool_name, args, as_user_id? }` skips the LLM and runs the executor directly as the impersonated user. SUPER_ADMIN only.

Hard rule: **tool handlers never touch Prisma**. They call existing services.

### Access gates (two independent switches)

1. **Global**: env var `ASSISTANT_ENABLED` (via `config/assistantGate.ts`). Off → 404.
2. **Per-account**: `AccountFeature` row with key `AI_ASSISTANT` (admin-configurable, default off). Off → 403.

Admin UI auto-renders the per-account toggle for DEALER users via existing `/admin/dashboard/users/[id]` — data-driven, no new frontend code.

### DB tables

- **`AssistantConversation`** — `userId` (owner, scope key), `actorStaffId?` (audit), `roleSnapshot`, running `tokensIn/Out/costCents`, `summaryText?` + `summaryUpToTurn?`, `lastActiveAt` for Phase 5 retention cron.
- **`AssistantMessage`** — `turn` (monotonic, unique per conversation), `role` ∈ {user, assistant, tool}, `content Json`. Content shape: `{type:"text"|"tool_calls"|"tool_result", …}`.
- Persist-before-next-LLM-call is the invariant; mid-chain crashes leave rows consistent.

### History window + summarisation

- Load last **20** messages verbatim.
- If total > 20: fold older messages into `summaryText` (one small gpt-4o-mini call) and include it as a `system` message above the window. Regenerate only when the window slides past the previously-summarised point.
- Columns sit empty until a conversation actually exceeds 20 turns.

### Prompt layer

- `system_shared.md` always. `system_dealer.md` appended for DEALER. Future `system_farmer.md`, etc. go next to them.
- Loader caches at first read. **Restart backend** after editing a prompt — no file-watch.
- Templated per request: `{{TODAY_BS}}`, `{{TODAY_AD}}`, `{{BUSINESS_NAME}}` (from `getAccountBusiness` with user-name fallback).

### Tool lifecycle

- Define: tool file exports `{ name, description, roles, schema (zod), handler }` and calls `registerTool(...)` at module top level.
- Load: `services/assistant/tools/index.ts` imports every tool file. Orchestrator and debug controller both import `tools` for its side-effects.
- Invoke: `executeTool` — same path for chat and debug. Always returns a `ToolResult`.
- Schema → OpenAI params via **zod v4's `z.toJSONSchema()`** (NOT `zod-to-json-schema`, which doesn't understand zod v4 and silently emits empty schemas that break slot-filling).

### Golden rules (don't repeat our own bugs)

- **DB aggregates are the only source of truth for totals.** Any list-returning tool must give the LLM a precomputed total (`_sum`, `_count`, `groupBy`) covering EVERY matching row, not the top-N slice it returns. The LLM must never sum paginated data — even perfect arithmetic on 20 of 42 rows is still the wrong answer. Pattern: fetch `[topRows, aggregate]` in parallel, expose both. Phase 5 found this hole in `get_pending_dues` (fixed with `totalBalance`) and `get_customer_statement` (fixed with `totalsByType`); re-audit every new tool against this rule.
- **Tool handlers never import Prisma.** They call existing services. Services hold the scope-first rule (see `services/assistant/README.md`).
- **Every list has a declared cap in the tool's `description`.** Dues: 25. Statement rows: 20. Inventory: 40. Finds: 10. The LLM reads the cap and can tell the user "showing top N of X" when it matters.

### Verification shortcuts

- Demo dealer login: `+9779800360021` / `Poultry360Demo!`. Staff: `+9779800360022` (same password, auto-inherits owner's AI_ASSISTANT).
- Enable per-account: `PUT /admin/users/p360-demo-user-dealer-v2/features/AI_ASSISTANT body {"enabled":true}` as SUPER_ADMIN.
- Debug: `POST /assistant/_debug/invoke` with `tool_name` + `args` (+ optional `as_user_id`). SUPER_ADMIN only, dev only.

### What phase we're at

- Phase 0 ✅ (commits `05ff95b`, `9de6017`) — access gates + empty tables + stub chat endpoint.
- Phase 1 ✅ (commit `3d29d0a`) — tool infra + `resolve_date_range` + `get_profit_loss` + dev debug endpoint.
- Phase 2 ✅ (commit `3d9863c`) — real chat on gpt-4o-mini, orchestrator, conversation persistence + summary, prompt layer. Verified owner + staff paths, slot-filling, language mirror (English + Romanized Nepali).
- Phase 3 ✅ — full dealer tool bank (8 new tools): `find_customer_by_name`, `find_supplier_by_name`, `get_customer_statement`, `get_supplier_statement`, `get_pending_dues`, `get_cash_balance`, `get_sales_summary`, `get_purchase_summary`, `get_inventory_snapshot`. Five new pure services (`dealerCustomerService`, `dealerSupplierService`, `dealerSalesSummaryService`, `dealerPurchaseSummaryService`, `dealerInventoryService`) back the tools. **Zero controllers refactored** — the plan originally proposed five controller extractions, but every existing HTTP endpoint keeps its original inline code and the new services live beside them, so there is no HTTP-regression surface at all. The hard DRY rule still holds (tool handlers never touch Prisma; they go through the new services). Verified end-to-end for all tools via debug invoke + real chat. One tool-side permission helper (`canViewInventoryValues`) was tried and removed — the inventory tool always returns the value now, matching the dealer-only access model.
- Phase 4 ✅ — dealer chat widget end-to-end. Backend added `GET /assistant/access` (always 200, never 403/404, powers silent-hide), `GET /assistant/current`, `DELETE /assistant/current`. `conversationService` moved to single-active-chat per `(userId, actorStaffId)`: DELETE wipes ALL conversations for the actor so "+ New chat" is truly fresh. `POST /chat` body is now `strict` — no `conversationId` from clients. Frontend adds `fetchers/assistantQueries.ts` (4 hooks) and `components/assistant/` (AssistantWidget / Fab / Panel / MessageList / MessageBubble / ToolCallIndicator / ChatInput), mounted once in the dealer dashboard layout. FAB sits bottom-left on mobile (avoids the existing menu FAB), bottom-right on desktop. Panel is `fixed inset-0` on mobile, floating card on desktop. react-markdown renders assistant replies. MessageBubble dispatches on `content.type` with an "Unsupported message" fallback so future backend content types (tables, action buttons, confirmations — deferred to Phase 5+) ship without breaking old builds.
- Phase 5 next — guardrails + observability: rate limit (100 msgs/user/day), per-business monthly cost cap + admin alert, circuit breaker on OpenAI outage, retention cron (7-day soft / 30-day hard), admin conversation drill-down, token/cost dashboards.

### Known gaps to polish in Phase 6 beta

- No monthly-breakdown tool yet (e.g. "how did sales change month-to-month this year"). `get_sales_summary` only takes one window; LLM falls back to the aggregate number. Add `get_sales_trend({granularity: "month"|"week", from, to})` or similar when we start Phase 6 tuning.
- Tool-call indicator says only "Thinking…" — no per-tool wording yet. Enhance after streaming updates land.
