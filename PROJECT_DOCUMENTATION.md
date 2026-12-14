# Money Manager — Project Documentation

> **Living document.** This is the single source of truth for what the project is, how it is built, why it is built that way, and how to continue it. It is written for a reader (human or AI agent) with **zero prior knowledge** of the project or of the conversations that produced it.
>
> - **Last updated:** 2026-12-14
> - **Verified against:** the working tree as published in the first (squashed) commit of the GitHub repository. The earlier private development history (four local commits, hashes quoted in sections E and L) was squashed for publication, so those hashes do not exist in this repository.
> - **How verified:** every file named here was read in the repository on the date above. Behaviour that has **not** been run on a real device or against live cloud services is explicitly marked **(not verified on device)** or **(not verified live)**. See [Section K](#k-testing--quality-assurance) and [Section M](#m-current-status--future-roadmap).
> - **Companion file:** `PLAN.md` is the short, user-facing roadmap and setup checklist. This file is the deep technical reference. If they disagree, trust the code, then this file, then `PLAN.md`, and fix the others.

## Contents

- [A. Project Overview](#a-project-overview)
- [B. Technology Stack](#b-technology-stack)
- [C. Project Architecture](#c-project-architecture)
- [D. Complete Folder & File Structure](#d-complete-folder--file-structure)
- [E. Implementation Walkthrough](#e-implementation-walkthrough-start-to-finish)
- [F. Database Documentation](#f-database-documentation)
- [G. API Documentation](#g-api-documentation)
- [H. Core Logic & Workflows](#h-core-logic--workflows)
- [I. Authentication & Security](#i-authentication--security)
- [J. Environment Setup & Execution](#j-environment-setup--execution)
- [K. Testing & Quality Assurance](#k-testing--quality-assurance)
- [L. Development History & Change Log](#l-development-history--change-log)
- [M. Current Status & Future Roadmap](#m-current-status--future-roadmap)
- [N. Instructions for the Next Developer / AI Agent](#n-instructions-for-the-next-developer--ai-agent)

---

## A. Project Overview

### Name and purpose
**Money Manager** (`slug: money-manager`, Android package `com.vardaan.moneymanager`, URL scheme `moneymanager://`) is a personal money-tracking mobile app for Indian rupees (INR). It records expenses and income, shows where money goes, enforces budgets, and — optionally — syncs between phones, shares a household ledger, splits bills with friends, and writes a short AI summary of the month.

### Problem statement
The owner wanted a private, fast, no-subscription expense tracker for their own phone that:
1. works **fully offline** (no always-on server, no laptop needed after development),
2. understands Indian payment habits (UPI apps, bank SMS, ₹ formatting with lakh/crore grouping),
3. fits their launcher (Niagara Launcher Pro: dark, minimal, widget-friendly),
4. keeps financial data on the device unless the user explicitly turns on cloud features.

### Target user and device
One owner (the developer) plus, optionally, family members who join a shared "household". Target device: **realme Narzo 70 Pro 5G, Android 16, realme UI 7.0**, installed by **sideloading an APK** (no Play Store). The app is **Android-first**; `app.json` restricts `platforms` to `["android"]`.

### Main objectives and outcomes
| Objective | Outcome (status) |
|---|---|
| Track expenses/income quickly | Implemented (add/edit/delete, categories, accounts, notes, receipt photo) |
| Budgets with alerts | Implemented (overall + per-category; 80% / 100% alerts when saving an expense) |
| Offline-first | Implemented: all data in local SQLite; cloud code is dormant unless `.env.local` supplies Supabase values |
| Understand spending | Implemented: reports, on-device insights (pace, spikes, subscriptions, big purchases, trend) |
| Optional cloud sync + households | Implemented in code; **not verified live** (SQL verified on an embedded Postgres only) |
| Bill splitting | Implemented (equal/custom splits, who-owes-whom, settle up); personal-only (never shared) |
| Auto-capture payments | Implemented in code (Android notification listener → inbox you confirm); **not verified on device** |
| Optional Claude-written summary | Implemented in code (Supabase Edge Function); **not deployed, not verified live** |
| Installable APK | **Not produced yet.** Local Windows build is impossible (see [Section J](#j-environment-setup--execution)); EAS cloud build is configured but awaits the owner's `eas login` |

### Core features
Dashboard (month balance, today's spend, category breakdown, recent items, detected-payment banner, top warning insight) · History with search and filters · Add/edit transaction (expense/income, category, account, date, note, receipt photo) · Recurring entries with catch-up and bill reminders · Budgets · Accounts with live balances and transfers between accounts · Category management (archive, never delete) · Reports (6-month totals, category vs previous month) · Savings goals · Insights · Bill splitting · Payment detection (Google Pay / PhonePe / Paytm / BHIM notifications and bank SMS) · Home-screen widget · Long-press app shortcuts · Local reminders · App lock (biometric / device PIN) · CSV export · Plain and **passphrase-encrypted** JSON backup/restore · Cloud sync (Supabase) · Households (shared spaces with single-use invite codes) · Receipt photo sync (private Storage bucket) · Optional AI summary.

### Current development status (one paragraph)
All planned phases are **implemented in code**. Static quality gates pass: `npx tsc --noEmit`, `npx expo lint`, `npx expo-doctor` (20/20) and **94 automated tests**. The Kotlin native module compiled successfully in isolation. **Nothing has been run on the phone**, no APK has been assembled, and the Supabase backend and Edge Function have not been exercised from the app. The immediate next step is an **EAS cloud build** (blocked on the owner running `npx eas-cli@latest login`), followed by the on-device testing checklist in [Section K](#k-testing--quality-assurance).

---

## B. Technology Stack

### B.1 App runtime and framework
| Technology (version in `package.json`) | Purpose here | Where used | Why chosen | Interactions |
|---|---|---|---|---|
| **Expo SDK 58** (`expo ~58.1.2`) | App framework, config plugins, native module system, build tooling | everywhere; `app.json` | Managed-style workflow with Continuous Native Generation (CNG): `android/` is generated, never hand-edited. Lets us add native Kotlin via a local Expo module and config plugins | Drives Metro, prebuild, EAS |
| **React Native 0.88.2**, **React 19.3.0** | UI runtime (New Architecture) | `src/**` | Required by Expo SDK 58 | Compiled by Gradle/CMake into the APK |
| **TypeScript ~6.0.3** (strict) | Type safety | all `.ts/.tsx` | Catch money/date/sync bugs at compile time | `tsconfig.json` extends `expo/tsconfig.base`; alias `@/* → src/*`; `allowImportingTsExtensions` |
| **React Compiler** (`experiments.reactCompiler`) | Auto-memoisation | build-time | Enabled by the Expo template | none manual |
| **expo-router ~58.0.35** | File-based navigation, deep links, typed routes (`experiments.typedRoutes`), `NativeTabs` | `src/app/**` | Required by the project's Expo conventions; deep links power app shortcuts and the "payment detected" notification | URL scheme `moneymanager://…` |
| **expo-sqlite ~58.0.18** | Local database; also `kv-store` (settings, last AI summary) and the `localStorage` polyfill (Supabase session) | `src/db/**`, `src/lib/**` | Offline-first, transactional, SQL triggers for sync bookkeeping | Source of truth for all user data |
| **expo-secure-store** | Stores the "app lock enabled" flag | `src/lib/app-lock.ts` | Small secret-ish flag in Android Keystore-backed storage | Read by `LockGate` |
| **expo-local-authentication** | Biometric / device PIN prompt | `lock-gate.tsx`, `settings.tsx` | Reuses the phone's own lock; app stores no PIN | |
| **expo-notifications ~58.1.11** | Local scheduled reminders and budget notices | `src/lib/notifications.ts` | No server push needed | |
| **expo-image-picker**, **expo-file-system**, **expo-image** | Receipt capture, file copy/read/download, receipt display | `src/lib/receipts.ts`, `src/lib/sync/receipts-sync.ts`, `add.tsx`, `receipt.tsx` | Photos copied into app-private `Paths.document/receipts` | |
| **expo-document-picker**, **expo-sharing** | Choose a backup file; share CSV/backup | `settings.tsx`, `backup.tsx`, `src/lib/backup.ts` | Backups can be stored anywhere (Drive, etc.) | |
| **expo-crypto** | Cryptographic random bytes for backup salt/nonce | `src/lib/backup.ts` | Passed into the pure crypto module | |
| **expo-widgets ~58.0.31** + **@expo/ui ~58.1.1** | Android home-screen widget written in Jetpack Compose-style JSX | `src/widgets/SpendWidget.tsx`, `src/lib/widget.ts`, `app.json` plugin | Niagara-friendly spending widget | Widget runs in an isolated runtime; data is pushed via `updateSnapshot` |
| **expo-status-bar**, **expo-splash-screen**, **react-native-safe-area-context** | Chrome / splash / insets | `_layout.tsx`, screens | | |
| Template/peer packages with **no direct import in app code**: `expo-constants`, `expo-device`, `expo-font`, `expo-glass-effect`, `expo-linking`, `expo-symbols`, `expo-system-ui`, `expo-web-browser`, `react-dom`, `react-native-web`, `react-native-gesture-handler`, `react-native-reanimated`, `react-native-screens`, `react-native-worklets` | Left by the Expo template or required as peers of Expo Router / native tabs | n/a | Removing them risks breaking Expo Router/native build; not audited | They still compile natively (see the long-path build problem in J.6) |

### B.2 Security / crypto
| Technology | Purpose | Where | Why |
|---|---|---|---|
| **@noble/ciphers ^2.4.0** (XChaCha20-Poly1305) and **@noble/hashes ^2.4.0** (scrypt) | Passphrase-encrypted backups | `src/lib/backup-crypto.ts` | Audited, pure JavaScript (no native module → works in Expo and under Node tests). XChaCha's 192-bit nonce is safe to pick at random |

### B.3 Backend (optional, user-owned)
| Technology | Purpose | Where | Why |
|---|---|---|---|
| **Supabase** — Postgres, Auth (email + password), Row Level Security, Storage, Edge Functions | Sync, households, receipt photos, AI-summary gateway | `supabase/*.sql`, `supabase/functions/insights/*`, `src/lib/supabase.ts`, `src/lib/sync/*` | Free tier; no server to keep running; security enforced in the database (RLS) so the public key is safe to ship |
| **@supabase/supabase-js ^2.119.1** + **react-native-url-polyfill** | Client SDK in the app | `src/lib/supabase.ts` | Session persisted through the `expo-sqlite` localStorage polyfill |
| **Anthropic SDK `@anthropic-ai/sdk@1.17.0`** (Deno `npm:` import) | Calls Claude from the Edge Function only | `supabase/functions/insights/index.ts` | The API key never reaches the phone |
| Model `claude-opus-5-5` (override with secret `INSIGHTS_MODEL`) | Writes the monthly summary | same | Thinking is always on for this model, so `output_config.effort = "low"` is used; `betas: ['server-side-fallback-2026-07-01']`, `fallbacks: 'default'` |

### B.4 Native Android (Kotlin)
| Piece | Purpose |
|---|---|
| Local Expo module `modules/money-notifications` | A `NotificationListenerService` that watches payment/SMS apps and queues matching notifications; JS drains the queue |
| Config plugin `plugins/withShortcuts.js` | Adds Android static app shortcuts (Add expense / Add income / Reports) as deep links |

### B.5 Tooling
| Tool | Purpose |
|---|---|
| **ESLint 9** + `eslint-config-expo` (`npx expo lint`) | Lint. `supabase/functions/*/index.ts` is ignored (Deno code) |
| **Node 24 built-in test runner + `node:sqlite`** (`npm run test:db`) | Runs the real migration SQL and pure logic under plain Node (TypeScript via Node's type stripping; tests import `.ts` files with explicit extensions) |
| **EAS Build** (`eas.json`, `npx eas-cli@latest`) | Cloud APK build, because Windows cannot build the native code (see J.6) |
| `npx expo-doctor` | Dependency/config health (currently 20/20) |
| **PGlite** (external scratch harness, **not in the repo**) | Verified the Supabase SQL (RLS, invites, storage rules, daily limit) on a real Postgres engine: 28 checks |

---

## C. Project Architecture

### C.1 Big picture
The phone is always the **source of truth**. The cloud is an optional replica that is only touched after the user signs in.

```mermaid
flowchart TB
  subgraph Phone["Android phone (offline-first)"]
    UI["Expo Router screens<br/>src/app/**"]
    LOGIC["Pure logic<br/>src/lib/** (money, insights, recurring,<br/>splits, detect/parser, backup-crypto)"]
    DB[("SQLite money.db<br/>src/db/**<br/>+ triggers for sync")]
    KV[("kv-store<br/>settings, last AI summary")]
    SEC[("SecureStore<br/>app-lock flag")]
    NATIVE["Kotlin module money-notifications<br/>NotificationListenerService + queue"]
    WIDGET["Home-screen widget<br/>SpendWidget"]
    SYNC["Sync engine<br/>src/lib/sync/**"]
    UI --> LOGIC --> DB
    UI --> KV
    UI --> SEC
    NATIVE -- "drainQueue() JSON" --> LOGIC
    UI -- "updateSnapshot" --> WIDGET
    DB <--> SYNC
  end
  subgraph Cloud["Supabase project (optional, user-owned)"]
    AUTH["Auth (email+password)"]
    PG[("Postgres + RLS<br/>spaces, members, 11 data tables")]
    ST[("Storage bucket 'receipts' (private)")]
    EF["Edge Function 'insights'"]
  end
  CLAUDE["Anthropic API"]
  SYNC -- "REST + RPC (publishable key + user JWT)" --> PG
  SYNC -- "signed URLs" --> ST
  UI -- "sign in/up" --> AUTH
  UI -- "functions.invoke('insights')" --> EF
  EF -- "getUser(), claim_insight_call()" --> AUTH
  EF --> PG
  EF -- "API key held server-side" --> CLAUDE
```

### C.2 Layering inside the app
1. **Routes/screens** (`src/app/**`): render UI, call `db/*` and `lib/*` directly. There is **no global state library**; screens hold local `useState` and reload on focus (`useFocusEffect`) and when the app returns to the foreground (`AppState`).
2. **Data access** (`src/db/**`): raw SQL through `expo-sqlite`; plain functions that take the `db` handle. No ORM.
3. **Domain logic** (`src/lib/**`): money formatting, recurrence, insights, splits, payment parsing, backup, crypto, notifications, widget refresh.
4. **Sync** (`src/lib/sync/**`): pure/testable parts (`tables.ts`, `local.ts`, `conflicts.ts`, `spaces-local.ts`, `receipts-local.ts`) are separated from network parts (`engine.ts`, `spaces.ts`, `receipts-sync.ts`).
5. **Always-mounted helper components** in `src/app/_layout.tsx`: `AutoSync`, `AppRefresh`, `LockGate`.

**Testability rule (important convention):** any file that tests import must be plain TypeScript with **relative imports ending in `.ts`**, must not import `react-native`/`expo-*` at module level, and must receive its database as a minimal `Db`/`TxDb` interface (`src/lib/sync/local.ts`). That is why you see `import … from './local.ts'` in some files and `'@/…'` in others.

### C.3 Request/response and data flow (offline path)
A local write follows: screen → `addTransaction()` (SQL `INSERT`) → SQLite **triggers** assign `uuid` + `updated_at` → `refreshWidget()` → screen reloads. Nothing touches the network. See [H.1](#h1-add-a-transaction).

### C.4 Request/response flow (cloud path)
```mermaid
sequenceDiagram
  participant App as App (AutoSync / Sync button)
  participant Eng as engine.ts runSync
  participant SB as Supabase (REST/RPC)
  participant ST as Storage
  App->>Eng: syncNow(db) (overlapping calls share one run)
  Eng->>SB: auth.getSession()
  Eng->>SB: rpc my_spaces() (only if in a household)
  Eng->>SB: rpc ensure_personal_space() (first time)
  loop each table, parents first
    Eng->>SB: GET table ?space_id=eq.S&server_updated_at=gte.cursor (page of 1000)
    Eng->>Eng: applyRemote() per row (shouldApplyRemote decides)
  end
  Eng->>ST: upload new receipt photos
  loop each table
    Eng->>SB: upsert changed rows (200 per request) + tombstones (deleted=true)
  end
  Eng->>ST: download photos this phone lacks (120 s signed URL)
  Eng->>Eng: store last_push / last_sync
```

### C.5 Authentication and external services
- **Supabase Auth** email+password; the app only ever holds the **publishable key** and the signed-in user's JWT.
- **Anthropic** is reachable only from the Edge Function, which authenticates the caller, validates the payload, enforces a daily limit, and then calls Claude.
- **No other third-party services** (no analytics, no crash reporting, no ads).

---

## D. Complete Folder & File Structure

Generated / ignored (not in git): `node_modules/`, `android/` and `ios/` (generated by `expo prebuild`; a stale local `android/` may exist from earlier build attempts and can be deleted at any time), `.expo/`, `dist/`, `modules/*/android/build|.cxx|.gradle`, `.env*.local`.

```
Money Manager/
├─ app.json                  Expo config (name, package, plugins, experiments)
├─ eas.json                  EAS Build profiles (preview = APK)
├─ package.json / lock       dependencies and scripts
├─ tsconfig.json  eslint.config.js
├─ PLAN.md                   short roadmap + owner's setup steps
├─ PROJECT_DOCUMENTATION.md  this file
├─ README.md                 unmodified create-expo-app template text (stale, see M.4)
├─ scripts/reset-project.js  template leftover (moves starter code); unused
├─ assets/images/            icon, adaptive icon layers, splash icon (green wallet mark)
├─ plugins/withShortcuts.js  config plugin: Android app shortcuts
├─ modules/money-notifications/   local Expo native module (Kotlin)
├─ src/
│  ├─ app/                   Expo Router routes (each file = a screen)
│  ├─ components/            shared UI + always-mounted helpers
│  ├─ constants/theme.ts     colours, spacing, radii
│  ├─ db/                    schema, migrations, SQL queries
│  ├─ lib/                   domain logic, sync, detection, backup, AI client
│  └─ widgets/SpendWidget.tsx
├─ supabase/                 SQL (run by the owner) + Edge Function source
└─ tests/                    10 Node test files (94 tests)
```

### D.1 Routing (`src/app/`)
`_layout.tsx` wraps everything in `<SQLiteProvider databaseName="money.db" onInit={migrateDbIfNeeded}>`, then `<AutoSync/>`, `<AppRefresh/>`, `<LockGate>` around a `Stack`. It also calls `configureNotifications()` at module load. `(tabs)/_layout.tsx` defines four `NativeTabs`: Home, History, Budgets, Settings.

| Route file | Screen / responsibility | Key collaborators |
|---|---|---|
| `(tabs)/index.tsx` | **Home**: runs `processDueRecurring`, then loads month summary, today's spend, category totals, recent 5, overall budget, detected-payment count (`collectDetected`) and top *warn* insight; reloads on focus and on app resume | `db/queries`, `db/insights`, `lib/recurring`, `lib/detect/collect` |
| `(tabs)/history.tsx` | Search + filters (category/account/type) with a month stepper (**a non-empty search ignores the month and searches all history**); tap a row to edit it (`TransactionItem` in `ui.tsx`); long-press asks to delete (also deletes the local receipt file) | `db/queries.getTransactions`, `lib/receipts.deleteReceipt` |
| `(tabs)/budgets.tsx` | Budget list with progress; links to `budget-edit` | `db/queries.getBudgetStatus` |
| `(tabs)/settings.tsx` | App-lock toggle (confirms with biometrics first), links to every settings screen, CSV export, plain backup, restore (detects encrypted files and redirects) | `lib/app-lock`, `lib/backup` |
| `add.tsx` | **Add/edit transaction and add recurring rule** (modes by query params: `recurring=1`, `id=…`, `detected=…&amount=…&type=…&note=…&date=…&categoryName=…&accountName=…`). Handles receipt bookkeeping, budget alerts, resolving a detected payment | `db/queries`, `lib/budgets`, `lib/receipts`, `lib/detect/*`, `lib/widget`, `lib/recurring` |
| `budget-edit.tsx`, `recurring.tsx`, `goals.tsx`, `goal-edit.tsx`, `reports.tsx` | Budget editing, recurring list, savings goals, 6-month and category-vs-previous reports | `db/queries` |
| `accounts.tsx`, `account-edit.tsx`, `transfer.tsx`, `categories.tsx`, `category-edit.tsx` | Accounts with live balances (archive, don't delete), transfers, category management | `db/queries` |
| `reminders.tsx` | Daily reminder switch/hour, bill reminders, test notification | `lib/notifications`, `lib/settings` |
| `detection.tsx`, `detected.tsx` | Payment-detection setup walkthrough (restricted settings → notification access) and the inbox of detected payments (accept → opens `add` prefilled; dismiss) | `modules/money-notifications`, `lib/detect/*` |
| `insights.tsx` | On-device insights + optional written summary card (consent alert, button, quota/error text, saved summary) | `db/insights`, `lib/ai-summary*`, `lib/settings` |
| `split.tsx`, `split-add.tsx`, `person.tsx` | Bill splitting: balances, add a shared expense (equal/custom), a person's ledger and settle up | `db/splits`, `lib/splits` |
| `sync.tsx` | Cloud sync screen: sign in/up, Sync now, create/join/leave household, invite codes, member list; shows setup help if `.env.local` is missing | `lib/supabase`, `lib/sync/engine`, `lib/sync/spaces` |
| `backup.tsx` | Encrypted backup create/restore (passphrase rules, confirmation) | `lib/backup`, `lib/backup-crypto` |
| `receipt.tsx` | Full-screen receipt viewer (modal); opened from the receipt thumbnail on `add.tsx` (`/receipt?uri=…`) | `expo-image` |

### D.2 Components (`src/components/`)
| File | Responsibility | Used by |
|---|---|---|
| `ui.tsx` | `Txt`, `Card`, `Chip`, `TransactionItem`, `ProgressBar` | nearly every screen |
| `form.tsx` | `Field`, `ColorPicker`, `PrimaryButton`, `DangerLink` | edit/add modals |
| `lock-gate.tsx` | `LockGate`: renders children **always mounted**, overlays an opaque lock screen until `authenticateAsync` succeeds; re-locks when backgrounded; if the phone has no screen lock any more (`not_enrolled`) it disables the lock to avoid locking the user out | `_layout.tsx` |
| `auto-sync.tsx` | `AutoSync`: when the app becomes active and a session exists, call `syncNow` (≥60 s apart, errors silent); starts/stops token auto-refresh with foreground state | `_layout.tsx` |
| `app-refresh.tsx` | `AppRefresh`: on open/resume refresh widget, reschedule bill reminders, drain detected payments | `_layout.tsx` |

### D.3 Data layer (`src/db/`)
| File | Responsibility | Depended on by |
|---|---|---|
| `migrations.ts` | **Pure SQL + seed data** (no RN imports): `DATABASE_VERSION = 5`, `V1_SCHEMA_SQL`, `migrationV2Sql/V3/V4/V5`, `DEFAULT_ACCOUNTS`, `DEFAULT_CATEGORIES`, `SYNC_TABLES*`, `NOW_SQL`, `syncSetupSql` (uuid/updated_at/tombstone triggers) | `schema.ts`, `lib/recurring.ts`, 7 test files |
| `schema.ts` | `migrateDbIfNeeded(db)`: sets `journal_mode=WAL`, `foreign_keys=ON`, reads `PRAGMA user_version`, applies each missing migration in a transaction, seeds defaults on a fresh DB | `_layout.tsx` (`SQLiteProvider onInit`) |
| `queries.ts` | All general CRUD/aggregates: transactions (add/update/delete/list with filters), month summary, category totals, budgets (`setBudget` upsert using `IS` for NULL), recurring, goals, accounts + balances, categories, transfers, monthly totals, category comparison | ~20 screens |
| `splits.ts` | People, balances (single SQL expression), ledger, `validateSharedExpense`, `addSharedExpense` (atomic, optionally creates "my share" as a normal expense), settlements | `split*.tsx`, `person.tsx`, tests |
| `insights.ts` | Reads the aggregates `lib/insights.ts` needs (`loadInsightInput`, `getInsights`) | Home, Insights, tests |

### D.4 Domain logic (`src/lib/`)
| File | Responsibility (important exports) | Notes |
|---|---|---|
| `money.ts` | `formatMoney` (en-IN ₹), `parseMoney` (`"1,250.75"→125075`), `toISODate` (**local** date), `monthKey`, `shiftMonth`, `isValidISODate`, `formatDayHeading` | Amounts are integer paise everywhere |
| `recurring.ts` | `nextRunDate` (month-end clamping via `anchorDay`), `recurringTxUuid` (`rec-<ruleUuid>-<date>`), `processDueRecurring` (catch-up, `INSERT OR IGNORE`, overlap-safe via a shared promise) | Deterministic ids make two phones converge on one transaction |
| `budgets.ts` | `crossedThreshold`, `collectBudgetAlerts` (compares before/after `BudgetStatus`) | Used only by `add.tsx` |
| `insights.ts` | `buildInsights` and helpers: pace/projection, category spike/drop, big purchases (≥3× median, ≥ ₹500), subscription detection (3+ monthly charges ±10%, gaps 24–38 days), last-month trend | Pure; no DB, no network |
| `splits.ts` | `splitEqually` (extra paise to the first people), `unassigned`, `describeBalance` | Pure |
| `backup.ts` | CSV (formula-injection neutralised), JSON backup, encrypted backup, `restoreBackup` (whitelisted tables/columns, atomic, fixes sync bookkeeping afterwards) | |
| `backup-crypto.ts` | scrypt → XChaCha20-Poly1305 envelope; refuses hostile cost parameters | Pure, takes `randomBytes` as a parameter |
| `app-lock.ts` | Flag in SecureStore | |
| `settings.ts` | `Settings {dailyReminder, reminderHour, billReminders, aiConsent}` in kv-store `settings_v1` (outside the DB so restore/sync never resets it) | |
| `notifications.ts` | Channel, daily reminder, bill reminders (9:00 the day before, within 14 days), test notification | |
| `receipts.ts` | Pick/copy receipt photo into `Paths.document/receipts`; best-effort delete | |
| `widget.ts` | `refreshWidget(db)` pre-formats strings and calls `SpendWidget.updateSnapshot` | Failure is swallowed |
| `supabase.ts` | Creates the client only if both env vars exist (`isSyncConfigured`) | |
| `ai-summary.ts` / `ai-summary-client.ts` | `buildSummaryRequest` (field allow-list), `getStoredSummary`/`requestSummary` (invoke `insights`, error mapping, store per month) | |
| `detect/parser.ts` | `parsePayment(title, body)` regex parser | Pure |
| `detect/match.ts` | Map suggested names to real rows; `sourceLabel(package)` | Pure |
| `detect/store.ts` | Ingest queue → `detected_payments` with de-dupe, resolve (wipes raw text), prune (30 days) | |
| `detect/collect.ts` | `collectDetected(db)`: drain native queue → ingest → prune → count pending | |
| `sync/tables.ts` | `TABLE_SPECS` (fields, FK refs, `personalOnly`), `specsFor(isPersonalSpace)` | Defines what is synced |
| `sync/local.ts` | `Db`/`TxDb` interfaces, sync state, `selectRowsToPush`, `applyRemote` | Core merge logic |
| `sync/conflicts.ts` | `shouldApplyRemote` — **contains the single outstanding `TODO(human)`** | See [M.2](#m2-decision-waiting-for-the-owner) |
| `sync/engine.ts` | `syncNow`, `getLastSync`; pull → upload photos → push → download photos | |
| `sync/spaces.ts`, `spaces-local.ts` | Household RPC wrappers; active-space bookkeeping; invite-code formatting | |
| `sync/receipts-local.ts`, `receipts-sync.ts` | Which photos to upload/download; Storage transfer | |

### D.5 Native, plugins, widget
| File | Responsibility |
|---|---|
| `modules/money-notifications/expo-module.config.json`, `android/build.gradle`, `AndroidManifest.xml` | Registers the module and the `MoneyNotificationListener` service (`BIND_NOTIFICATION_LISTENER_SERVICE`, exported) |
| `…/MoneyNotificationListener.kt` | On each posted notification from a **whitelisted package** (Google Pay, PhonePe, Paytm, BHIM, four SMS apps incl. realme/Oppo `com.coloros.mms`): cheap regex pre-filter (amount **and** payment word), enqueue, post a "Payment detected" notification that deep-links to `moneymanager://detected` |
| `…/QueueStore.kt` | Synchronized JSON queue in `SharedPreferences("money_notification_queue")`, capped at 300 newest items; `drain` returns and empties it |
| `…/MoneyNotificationsModule.kt` | JS API: `isListenerEnabled`, `openListenerSettings`, `openAppSettings` (for "Allow restricted settings" on Android 13+), `drainQueue` |
| `modules/money-notifications/index.ts` | Typed wrapper; returns safe defaults when the native module is missing (Expo Go, old build) |
| `plugins/withShortcuts.js` | Writes `res/xml/shortcuts.xml`, string resources and the manifest `android.app.shortcuts` meta-data |
| `src/widgets/SpendWidget.tsx` | `createWidget('SpendWidget', …)` using `@expo/ui/jetpack-compose`; no hooks, no app imports, no `Intl` (isolated runtime) |

### D.6 Supabase (`supabase/`)
| File | Responsibility |
|---|---|
| `schema.sql` | Part 1: original six tables keyed `(user_id, id)`, RLS "own rows", `touch_server_updated_at` trigger, pull index |
| `002_phase3.sql` | Part 2: spaces, membership, invites, personal-space trigger, migrate to `(space_id, id)`, five new tables, RLS "space members", RPC functions, `space_of_object`, private `receipts` bucket + storage policies |
| `003_insights.sql` | `insight_usage` table and `claim_insight_call()` (10/day) |
| `functions/insights/payload.ts` | Pure validation (`parseRequest`, `cleanName`, `LIMITS`) and prompt building (`SYSTEM_PROMPT`, `buildPrompt`); imported by the app for **types only**, and by tests |
| `functions/insights/index.ts` | Deno entry point (excluded from `tsc` and ESLint) |

---

## E. Implementation Walkthrough (Start to Finish)

Original local commits (squashed before publishing, so the hashes only exist on the owner's PC): `08cef1b` (template) → `a40d93e` (MVP) → `6c07085` (phase 2) → `bd056a2` (everything else), then the EAS setup, dependency alignment and this document.

### E.0 Phase 0 — Bootstrap (commit `08cef1b`, 2026-11-18)
- **What:** `create-expo-app` template (SDK 58, Expo Router, TS).
- **Why:** start from a known-good Expo setup that follows the project's rules.
- **Files:** `app.json`, `package.json`, template screens (later deleted), `scripts/reset-project.js`, `README.md` (still template text).

### E.1 Phase 1 — MVP (commit `a40d93e`, 2026-11-18)
- **What:** dashboard, add transaction, history/search, budgets with alerts, recurring entries, app lock, CSV export and JSON backup/restore.
- **Why:** the minimum useful tracker, all offline.
- **How:**
  - SQLite schema v1 (`accounts, categories, transactions, budgets, recurring, goals`) with money as **INTEGER paise** to avoid float errors; dates as local `YYYY-MM-DD` text.
  - `schema.ts` uses `PRAGMA user_version` for ordered, once-only migrations, seeded with 4 accounts and 15 categories.
  - Budget alerts compare `getBudgetStatus` before and after saving (`lib/budgets.ts`).
  - Recurring rules are materialised lazily when the app opens (`processDueRecurring`), catching up after gaps.
  - App lock overlays instead of unmounting, so navigation state survives.
  - Backup restore is whitelist-based so a hostile file cannot inject SQL.
- **Challenge/decision:** recurring rule month-end drift (31 Jan → 28 Feb → 31 Mar) solved by remembering `anchor_day`.

### E.2 Phase 2 (commit `6c07085`, 2026-11-18)
- **What:** reports, savings goals, receipt photos (`receipt_uri` on transactions).
- **How:** `lib/receipts.ts` copies picker output (which lives in cache and can be cleared) into the app's document folder; `add.tsx` tracks photos picked in the current visit and deletes them if the user leaves without saving.

### E.3 Phase 3 + "no-server extras" (commit `bd056a2`, 2026-12-06)
Implemented in roughly this order; each item lists the *why*.

1. **Editing and management screens** (edit transactions, accounts with live balances, categories archived not deleted, transfers, history filters). *Why:* a tracker must be correctable; archiving keeps old transactions' foreign keys valid.
2. **Widget + shortcuts.** *Why:* Niagara users live on the home screen. Widget data is pre-formatted in `lib/widget.ts` because the widget runtime is isolated.
3. **Payment detection** (Kotlin module + parser + inbox). *Why:* manual entry is the main friction. *Design:* the native side only filters and queues (works while the app is closed); parsing and de-duplication happen in tested TypeScript; the user always confirms; raw text is wiped after resolution; the table is **not synced**.
4. **Reminders** (a daily "log your spending" nudge and bill reminders for recurring expenses, both scheduled local notifications). Budget alerts are **in-app dialogs shown when you save an expense**, not push notifications (`add.tsx`); `PLAN.md` previously said "real budget notifications", which was inaccurate.
5. **Cloud sync** (migration v2). *Why:* optional multi-device backup. *How:* each synced row gets a stable `uuid` + `updated_at` by **SQLite triggers**, deletes leave **tombstones**, `server_updated_at` (set by Postgres) is the pull cursor, pull-then-push with last-write-wins decided by `shouldApplyRemote`. Built-in accounts/categories have fixed ids (`default-acc-upi`, `default-cat-food`) so two phones do not create duplicate "Food". Budgets have deterministic ids (`budget-<category uuid|overall>`).
6. **Households ("spaces")** (`002_phase3.sql`). *Why:* family sharing. *How:* every user has a personal space whose id equals their user id; a household is another space joined via a single-use, 48-hour invite code; all rules are enforced in SECURITY DEFINER RPCs and RLS, not in the app. Switching spaces resets pull cursors and the push cursor so data **merges**.
7. **Bill splitting** (migration v3: `people, shared_expenses, shared_splits, settlements`, `transfers`). *Design:* `NULL` person means "me", which would mean someone else on another phone, so these tables are `personalOnly` and are never synced to a household.
8. **On-device insights** (pure functions; every number unit-tested).
9. **Encrypted backup** (scrypt N=2^15, r=8, p=1 → XChaCha20-Poly1305; header bound into the authenticated data).
10. **Receipt photo sync** (private bucket; path `<space id>/<transaction uuid>.<ext>`; migration v3 adds `receipt_path`). Migration v5 fixed a loop: downloading a photo updated `receipt_uri`, the old trigger treated that as an edit, other phones re-pulled and re-downloaded forever. The v5 trigger ignores changes that touch only `receipt_uri`.
11. **Optional Claude summaries** (Edge Function). See [G.1](#g1-edge-function-insights) and [H.8](#h8-ai-summary).
12. **Icons/splash:** generated wallet mark (#3DDC97 / #2BB07A / #1F8F62 on #0B0B0F).

### E.4 Phase 4 — Build and test (in progress, uncommitted)
- **What:** produce an installable APK and test on the phone.
- **Challenges and resolutions** (kept here so nobody repeats them):
  - Gradle's NDK 27.1 auto-install stalled; an interrupted install leaves a `.installer` stub that breaks every build with `[CXX1101]`. Fixed by deleting the stub; NDK 27.1 later installed. An NDK 28.2 pin plugin was tried and **removed** (not honoured by every module; the cloud builder may not have it).
  - **Windows MAX_PATH:** the SDK's CMake 3.22.1 bundles Ninja 1.10.2, which is not long-path aware even with Windows `LongPathsEnabled=1`. React Native codegen directories reach ~270 characters even at `C:\mm`, so a local full build is **not possible on this PC**. Kotlin-only compilation does work.
  - **Decision (owner):** use **EAS cloud build** (Linux). `eas.json` has a `preview` profile producing an APK.
  - `npx expo install --fix` aligned SDK 58 patch versions (`react-native 0.88.2`, `react-native-screens ~4.31`, etc.) and added the `expo-status-bar` config plugin to `app.json`.

---

## F. Database Documentation

### F.1 Local database (SQLite, `money.db`)
- **Engine:** SQLite via `expo-sqlite`; opened by `SQLiteProvider`; `PRAGMA journal_mode = WAL; foreign_keys = ON`.
- **Versioning:** `PRAGMA user_version` (currently **5**). `migrateDbIfNeeded` runs v1 → v5 in order, each in a transaction.
- **Conventions:** money = `INTEGER` paise (₹1 = 100). Calendar dates = `TEXT 'YYYY-MM-DD'` (local). Instants = ISO-8601 UTC strings ending in `Z` (`strftime('%Y-%m-%dT%H:%M:%fZ','now')`). Booleans = `INTEGER 0/1`. `uuid` is text; **local integer ids never leave the phone**.

```mermaid
erDiagram
  accounts ||--o{ transactions : "account_id"
  categories ||--o{ transactions : "category_id"
  categories ||--o{ budgets : "category_id (NULL = overall)"
  categories ||--o{ recurring : "category_id"
  accounts ||--o{ recurring : "account_id"
  recurring ||--o{ transactions : "recurring_id (no FK)"
  accounts ||--o{ transfers : "from_account_id / to_account_id"
  people ||--o{ shared_expenses : "paid_by_person_id (NULL = me)"
  shared_expenses ||--o{ shared_splits : "shared_expense_id (CASCADE)"
  people ||--o{ shared_splits : "person_id (NULL = me)"
  people ||--o{ settlements : "person_id"
```

#### Tables (all `id INTEGER PRIMARY KEY AUTOINCREMENT`)
Tables marked **S** also have `uuid TEXT` (unique index `idx_<t>_uuid`) and `updated_at TEXT` and take part in sync.

| Table | Columns (type, constraints) |
|---|---|
| **accounts** S | `name` TEXT NOT NULL · `type` TEXT CHECK in (`cash,bank,card,upi`) · `initial_balance` INTEGER DEFAULT 0 · `icon` TEXT · `color` TEXT · `archived` INTEGER DEFAULT 0 |
| **categories** S | `name` · `type` CHECK in (`expense,income`) · `icon` · `color` · `is_default` INTEGER DEFAULT 0 · `archived` |
| **transactions** S | `amount` INTEGER CHECK > 0 · `type` CHECK (`expense,income`) · `category_id` → categories NOT NULL · `account_id` → accounts NOT NULL · `date` TEXT · `note` TEXT · `receipt_uri` TEXT (**device-local file path, never synced**) · `receipt_path` TEXT (added v3; cloud path, synced) · `recurring_id` INTEGER (no FK) · `source` TEXT DEFAULT `'manual'` (`manual\|notification\|sms\|recurring` by comment) · `created_at` TEXT DEFAULT `datetime('now')`. Indexes `idx_tx_date`, `idx_tx_category` |
| **budgets** S | `category_id` → categories (NULL = overall monthly budget) · `amount` INTEGER CHECK > 0 · `UNIQUE(category_id)` (SQLite does not dedupe NULLs, so code uses `IS`; the deterministic uuid `budget-overall` guarantees one overall row for sync) |
| **recurring** S | `amount` · `type` · `category_id` · `account_id` · `note` · `frequency` CHECK (`daily,weekly,monthly,yearly`) · `anchor_day` INTEGER · `next_run_date` TEXT |
| **goals** S | `name` · `target_amount` · `saved_amount` DEFAULT 0 · `deadline` TEXT NULL |
| **transfers** S (v3) | `amount` CHECK > 0 · `from_account_id`, `to_account_id` → accounts · `date` · `note` · `CHECK (from <> to)`. Index `idx_transfers_date` |
| **people** S (v3) | `name` NOT NULL · `archived` |
| **shared_expenses** S (v3) | `description` NOT NULL · `amount` CHECK > 0 · `paid_by_person_id` → people (NULL = I paid) · `date` |
| **shared_splits** S (v3) | `shared_expense_id` → shared_expenses **ON DELETE CASCADE** · `person_id` → people (NULL = my share) · `share` CHECK ≥ 0. Index `idx_splits_expense` |
| **settlements** S (v3) | `person_id` → people NOT NULL · `amount` CHECK > 0 · `direction` CHECK (`received,paid`) · `date` · `note` |
| **detected_payments** (v4, **not synced**) | `fingerprint` TEXT UNIQUE (`package\|postTime\|hash(title,text)`) · `source` (Android package) · `amount` CHECK > 0 · `type` · `merchant` · `suggested_category` · `suggested_account` · `raw_text` (wiped on resolve; ≤400 chars) · `posted_at` INTEGER epoch ms · `status` CHECK (`pending,accepted,dismissed`) DEFAULT `pending`. Index `idx_detected_status(status, posted_at)` |
| **sync_tombstones** (v2) | PK (`table_name`, `uuid`) · `deleted_at` TEXT. Written by `BEFORE DELETE` triggers |
| **sync_state** (v2) | `key` PK · `value`. Keys: `pull_<table>` (cursor), `last_push`, `last_sync`, `user_id`, `space_id`, `personal_ready` |

#### Sync triggers (per synced table `t`, generated by `syncSetupSql`)
- `trg_t_ai` AFTER INSERT WHEN `uuid IS NULL`: assign a random v4 uuid (budgets: `budget-<category uuid|overall>`) and `updated_at = now`. Rows inserted **with** a uuid (sync apply, recurring) keep it.
- `trg_t_au` AFTER UPDATE WHEN `updated_at` unchanged: set `updated_at = now`. Sync apply writes an explicit `updated_at`, so the trigger does not re-stamp it. **For `transactions` (v5) the trigger fires only if a real column changed** (not if only `receipt_uri` changed).
- `trg_t_bd` BEFORE DELETE WHEN `uuid IS NOT NULL`: insert a tombstone.

#### Seed data (`DEFAULT_ACCOUNTS`, `DEFAULT_CATEGORIES`)
Accounts: UPI, Cash, Bank, Card. Expense categories: Food, Groceries, Transport, Shopping, Bills, Rent, Health, Entertainment, Subscriptions, Education, Other. Income: Salary, Pocket Money, Refund, Other Income. Fixed uuids `default-acc-<lowercase name>` and `default-cat-<name with spaces→dashes>`.

#### Example rows
```text
transactions: id=12 amount=24900 type=expense category_id=1 account_id=1 date=2026-12-05 note='Swiggy'
              source=manual uuid='9f1c…' updated_at='2026-12-05T13:02:11.482Z'
recurring tx: uuid='rec-<ruleUuid>-2026-12-01'  (deterministic, so two phones create the same row)
```

#### Computed values (not stored)
Account balance = `initial_balance + income − expense + transfers in − transfers out` (`getAccountBalances`). Budget spent = sum of that month's expenses (overall, or in the category). Person balance (`BALANCE_SQL` in `db/splits.ts`): positive means **they owe you**.

#### CRUD locations
Transactions/budgets/recurring/goals/accounts/categories/transfers → `src/db/queries.ts`. People/shared expenses/splits/settlements → `src/db/splits.ts`. Detected payments → `src/lib/detect/store.ts`. Sync bookkeeping → `src/lib/sync/local.ts`. Restore/wipe → `src/lib/backup.ts`.

#### Initialisation / migration
Automatic on first launch (`onInit`). To add a migration: add `migrationV6Sql()` in `migrations.ts`, bump `DATABASE_VERSION`, add an `if (version === 5)` block in `schema.ts`, and add a test that upgrades a database from the previous version without data loss (see `tests/migrations.test.mjs`, `tests/receipts.test.mjs`). **Never edit an old migration.**

### F.2 Cloud database (Supabase Postgres)
Run by the owner in the SQL Editor, in order: `schema.sql` → `002_phase3.sql` → `003_insights.sql` (all idempotent).

```mermaid
erDiagram
  auth_users ||--o{ space_members : "user_id"
  spaces ||--o{ space_members : "space_id"
  spaces ||--o{ space_invites : "space_id"
  spaces ||--o{ data_tables : "space_id (CASCADE)"
  auth_users ||--o{ insight_usage : "user_id"
```
`data_tables` stands for the 11 synced tables below.

| Table | Purpose / key columns |
|---|---|
| `spaces` | `id uuid PK`, `name`, `created_by → auth.users`, `created_at`. A **personal** space has `id = created_by` (= the user id) |
| `space_members` | PK (`space_id`, `user_id`), `role` in (`owner`,`member`), `joined_at`. Index on `user_id` |
| `space_invites` | `code text PK` (12 hex chars upper-case), `space_id`, `created_by`, `expires_at`, `used_at`, `used_by` |
| 11 data tables: `accounts, categories, recurring, budgets, goals, transactions, transfers, people, shared_expenses, shared_splits, settlements` | PK (`space_id`, `id text`); `user_id uuid NULL → auth.users ON DELETE SET NULL` (author; default `auth.uid()`); data columns **nullable** (so a tombstone can be tiny) with the same names as local columns; foreign keys stored as the parent's uuid **text with no FK constraint**; `updated_at timestamptz NOT NULL` (client edit time); `deleted boolean DEFAULT false`; `server_updated_at timestamptz DEFAULT now()` (stamped by trigger `touch_server_updated_at`, the pull cursor). Index `<t>_space_pull_idx(space_id, server_updated_at)`. `transactions` also has `receipt_path` |
| `insight_usage` | PK (`user_id`, `day`), `calls`. RLS on, **no policies**, all privileges revoked: only `claim_insight_call()` can touch it |
| `storage.buckets` row `receipts` | private; 5 MiB limit; mime in `image/jpeg, image/png, image/webp, image/heic` |

**Constraints on the server:** RLS policies, primary keys, role check, FK cascade from `spaces`. There are **no CHECK constraints on money** server-side; the client enforces positivity (see M.4).

**Indexes:** `<t>_space_pull_idx` (pull queries), `space_members_user_idx` (membership lookups).

---

## G. API Documentation

The project has **one custom HTTP endpoint** (the Edge Function) and otherwise uses Supabase's generated APIs through `@supabase/supabase-js`. Base URL = `EXPO_PUBLIC_SUPABASE_URL` (shown as `https://<ref>.supabase.co`). Every call sends the **publishable key** as `apikey` and, once signed in, `Authorization: Bearer <user JWT>`. "Handler" is the client code that makes the call.

### G.1 Edge Function `insights`
- **Method / URL:** `POST /functions/v1/insights` (deployed with `--no-verify-jwt`; the function does its own auth).
- **Purpose:** return a short written spending summary for the current month.
- **Auth:** required — header `Authorization: Bearer <user JWT>`; verified by `supabase.auth.getUser()`.
- **Request body (JSON, ≤ 32,000 chars):**
```json
{
  "today": "2026-12-14",
  "budget": 2000000,
  "spentThisMonth": 1250000,
  "categories": [{ "name": "Food", "month": "2026-12", "total": 450000 }],
  "months": [{ "month": "2026-11", "total": 1800000 }]
}
```
All money is integer **paise** (0 … 10,000,000,000,000). `budget` may be `null`. At most 80 `categories` and 6 `months`. Names are cleaned (control/zero-width/bidi characters removed, whitespace collapsed, ≤ 40 code points, fallback `Unnamed`).
- **Success `200`:** `{ "summary": "<plain text, < ~120 words>" }`
- **Errors** (`{ "error": "<human-readable text>" }`):

| Status | When |
|---|---|
| 400 | Not JSON / body too large / any validation failure (`BadRequest`) — does **not** consume a daily call |
| 401 | Missing/invalid user session |
| 405 | Method is not POST |
| 429 | Daily limit (10 per account per UTC day) reached |
| 500 | Function lacks Supabase settings or `ANTHROPIC_API_KEY`; `claim_insight_call` missing (SQL not run); Anthropic key rejected |
| 502 | Claude refused, answer empty/cut off (`max_tokens`), or network failure |
| 503 | Anthropic rate limit |

- **Order of work:** method check → env check → authenticate → parse/validate → `rpc('claim_insight_call')` → Anthropic call. Logs contain token counts only.
- **Handler (client):** `requestSummary()` in `src/lib/ai-summary-client.ts` (maps 404 to "not deployed yet", otherwise shows the server's `error` string). **(Not deployed or verified live.)**

### G.2 Supabase RPC functions (PostgREST `POST /rest/v1/rpc/<name>`)
All require a signed-in user (execute is granted to the `authenticated` role only; `anon` has none). All raise `Not signed in` when `auth.uid()` is null. Wrapped in `src/lib/sync/spaces.ts` (`call()`), plus `engine.ts` for two of them.

| Function | Args | Returns | Rules / errors |
|---|---|---|---|
| `my_spaces()` | — | table `(id, name, is_personal, role, member_count)` | personal first |
| `ensure_personal_space()` | — | uuid | idempotent fallback if the sign-up trigger could not be installed |
| `create_space(p_name)` | name | uuid | error `Give the household a name` if blank |
| `create_invite(p_space)` | space | text code (12 chars) | must be a member; `Personal data cannot be shared…` for personal space; valid 48 h; purges old invites |
| `accept_invite(p_code)` | code | uuid space | code normalised server-side; error `That invite code is not valid, or it has expired`; single use (row locked `FOR UPDATE`) |
| `leave_space(p_space)` | space | void | cannot leave personal space; last member leaving deletes the space (cascade); owner leaving promotes the longest-standing member |
| `space_members_list(p_space)` | space | table `(user_id, email, role, joined_at)` | members only |
| `claim_insight_call()` | — | boolean | atomic increment while `calls < 10`; used by the Edge Function |

### G.3 Table APIs used by sync (PostgREST via `supabase.from(table)`)
- *(The URL shapes below are what supabase-js generates for these calls; they were not captured on the wire.)*
- **Pull:** `GET /rest/v1/<table>?select=*&space_id=eq.<S>&server_updated_at=gte.<cursor>&order=server_updated_at.asc,id.asc&limit=1000`. RLS returns rows only for spaces the caller belongs to. Handler: `pullTable()` in `engine.ts`.
- **Push:** `POST /rest/v1/<table>?on_conflict=space_id,id` (upsert, merge-duplicates) with batches of ≤ 200 rows. Body row: `{ id, updated_at, <fields…>, <fk columns as parent uuids>, space_id, deleted: false }`. Tombstones: `{ space_id, id, updated_at: <deleted_at>, deleted: true }`. `user_id` is **not sent** (server default fills it on insert). Handler: `pushTable()`.
- **Errors:** thrown as `Upload failed (<table>): <message>` / `Download failed (<table>): <message>` and shown by the Sync screen.

### G.4 Storage (private bucket `receipts`)
- **Upload:** `supabase.storage.from('receipts').upload('<spaceId>/<txUuid>.<ext>', bytes, { contentType, upsert: true })`.
- **Download:** `createSignedUrl(path, 120)` then `File.downloadFileAsync(url)`. Handler: `src/lib/sync/receipts-sync.ts`.
- **Access rule:** members of the space named by the first path segment (`space_of_object`) can select/insert/update/delete.

### G.5 Auth (GoTrue via supabase-js)
`auth.signUp({email,password})`, `auth.signInWithPassword(...)`, `auth.getSession()`, `auth.onAuthStateChange`, `startAutoRefresh/stopAutoRefresh`. Sign-up requires **"Confirm email" to be turned off** in the Supabase dashboard, otherwise no session is returned and the app tells the user to confirm by email.

---

## H. Core Logic & Workflows

### H.1 Add a transaction
- **Trigger:** the floating round "+" button on Home (`router.push('/add')`), the "Add expense / Add income" app shortcuts (`moneymanager://add[?type=income]`), tapping a transaction row (`/add?id=…`), the Recurring screen (`/add?recurring=1`), an Insights subscription suggestion (prefilled recurring), or accepting a detected payment (`/add?detected=…`).
- **Steps:** parse amount (`parseMoney`, rejects non-positive/invalid) → capture `getBudgetStatus` before (expenses only) → `addTransaction` (INSERT; triggers assign uuid/updated_at) → if `?detected=` resolve the detected payment as accepted → `refreshWidget` → capture status after → `collectBudgetAlerts` → if a budget crossed 80%/100% show an alert, then close.
- **Edge cases:** photos picked during the visit are deleted if the user leaves without saving; editing a receipt sets `receipt_path = NULL` so sync re-uploads; deleting removes the file; the category list follows the selected type; archived account/category stays selectable on an old transaction (`alsoId`).
- **User sees:** updated Home totals, widget, possibly a "Budget alert".

### H.2 Recurring entries
- **Trigger:** Home load, and right after creating a rule.
- **Steps:** select rules with `next_run_date <= today` → per rule, in a transaction, loop: `INSERT OR IGNORE` a transaction with uuid `rec-<ruleUuid>-<date>` and `source='recurring'`, advance with `nextRunDate` (guard 1000) → store the new `next_run_date`.
- **Why deterministic uuids:** two phones that both notice rent is due create the same row; sync merges instead of duplicating. A second concurrent call just awaits the first (module-level promise).
- **Bill reminders:** `syncBillReminders` (on every open/resume) cancels and re-creates 9:00 notifications for expense rules due within 14 days.

### H.3 Payment detection
```mermaid
flowchart LR
  N["Notification from GPay/PhonePe/Paytm/BHIM/SMS app"] --> L["MoneyNotificationListener (Kotlin)<br/>package whitelist + amount&word regex"]
  L --> Q["QueueStore (SharedPreferences, ≤300)"]
  L --> P["'Payment detected' notification → moneymanager://detected"]
  Q -- "app open/resume: drainQueue()" --> I["ingestQueued (TS)<br/>parsePayment + de-dupe"]
  I --> D[("detected_payments: pending")]
  D --> U["Detected screen: Accept → add.tsx prefilled / Dismiss"]
```
- **Parsing (`parser.ts`):** ignore OTP, failed/declined/pending/requested, reminders/dues, offers, "available balance… only". Require an amount (₹/Rs/INR) **and** a debit or credit word; if both appear, the **first** wins (bank SMS often says "debited… credited to payee"). Merchant after `to/at/towards/for` (expense) or `from/by` (income); suggest a category from keyword lists; suggest account `UPI` for UPI-app text.
- **De-duplication (`store.ts`):** same fingerprint, **or** same amount+direction within **10 minutes** (app notification then bank SMS = one payment). Resolved rows are kept 30 days so late duplicates are still recognised.
- **Privacy:** raw text is cleared on accept/dismiss; the table is never synced. The native queue holds plaintext notification text in app-private SharedPreferences until drained.
- **Setup (owner):** on Android 13+ sideloaded apps must first get **Allow restricted settings** (App info → ⋮), then grant **Notification access**. **(Not verified on device.)**

### H.4 Cloud sync (`engine.ts runSync`)
1. Require configured Supabase and a session. If the signed-in user differs from `sync_state.user_id`, wipe cursors so this phone merges fully.
2. Determine the space: stored `space_id`, else the personal space (`= user id`). If a stored household is not in `my_spaces()`, fall back to personal. First time on personal: `ensure_personal_space()`.
3. `specs = specsFor(isPersonal)`: a household syncs everything **except** `personalOnly` tables.
4. **Pull first**, table by table (parents first), pages of 1000 using `gte` on the cursor (re-reading boundary rows is harmless because apply is idempotent). Each page is applied in **one local transaction**; the network call is outside it.
5. `applyRemote`: ask `shouldApplyRemote`; on delete → remove local row (never for accounts/categories) and drop its tombstone; else resolve each FK uuid to a local id (**skip the row if a parent is unknown**) then UPDATE or INSERT with the remote `updated_at`. Never throws: failures skip the row.
6. Upload photos, then push rows where `updated_at >= last_push`, then tombstones (cleared only if unchanged), then download missing photos.
7. Save `last_push` (the time the run **started**) and `last_sync`.
- **Why pull before push:** the server accepts what it is sent, so the phone must hold the newest version before pushing, or a stale edit could overwrite a newer one.
- **Trigger points:** `AutoSync` on open/resume (≥ 60 s apart, silent), "Sync now", and right after sign-in or household changes.
- **Known limitations:** see [M.4](#m4-known-issues-technical-debt-performance-improvements).

### H.5 Households
Create → `create_space` → `switchSpaceLocal` (reset cursors) → sync (uploads everything on this phone). Invite → `create_invite` → share text. Join → `accept_invite` → `switchSpaceLocal` → sync (merge). Leave → `leave_space` → back to personal; the phone **keeps its copy**. Each action asks for confirmation because data is merged and visible to all members.

### H.6 Bill splitting
`addSharedExpense` validates (description, positive integer amount, at least one split, no duplicate person, non-negative shares, shares sum **exactly** to the total, and if a friend paid the user must be included), then inserts the expense + splits (+ optionally the user's own share as a normal expense with note `Split: <description>`) in one transaction. Equal splitting gives leftover paise to the first people (the user is listed first). Balances come from one SQL expression; settlements add/subtract. Deleting a split does **not** delete the "my share" expense (known gap).

### H.7 Backup and restore
- CSV: neutralises leading `= + - @` and quotes properly.
- Plain JSON (`app: 'money-manager'`, `version: 1`) readable by anyone with the file.
- Encrypted: `passphrase.normalize('NFKC')` → scrypt (N=32768, r=8, p=1, 16-byte salt) → XChaCha20-Poly1305 with a random 24-byte nonce; header + cost are authenticated data; decrypt refuses N > 2^17, r > 8, p > 4 or non-power-of-two N before doing work. Minimum passphrase length 8. **If the passphrase is lost, the data cannot be recovered.**
- Restore: validates shape and required tables, deletes everything and re-inserts parents-first **in one transaction** (any bad row rolls back), then repairs sync bookkeeping (fixed ids for built-ins on old backups, drops tombstones for restored rows, stamps rows as just edited so the next sync uploads them).

### H.8 AI summary
```mermaid
sequenceDiagram
  participant U as Insights screen
  participant C as ai-summary-client
  participant F as Edge Function insights
  participant DB as Postgres
  participant A as Anthropic
  U->>U: consent Alert (once; stored as settings.aiConsent)
  U->>C: requestSummary(buildSummaryRequest(input))
  C->>F: POST /functions/v1/insights (JWT)
  F->>F: auth.getUser() → parseRequest()
  F->>DB: rpc claim_insight_call()
  DB-->>F: true/false (limit 10/day)
  F->>A: messages.create (system prompt + totals)
  A-->>F: text
  F-->>C: {summary}
  C-->>U: store per month in kv-store, show
```
**What leaves the phone:** only the allow-listed totals (budget, spent so far, per-category per-month totals, per-month totals, today's date) — no notes, merchants, payees, receipts, ids or individual transactions. The summary is cached per calendar month so reopening the screen costs nothing.

### H.9 Widget
`refreshWidget` is called after adds/edits/imports and on every open/resume; it pre-formats today's spend, month line and budget progress/over-budget state, and pushes them with `SpendWidget.updateSnapshot`. Errors are swallowed (no widget placed, or no dev build).

### H.10 App lock
On launch/resume with the lock enabled, `authenticateAsync` is requested; backgrounding re-locks; `not_enrolled` disables the lock. Turning the lock **on** requires a successful authentication first.

---

## I. Authentication & Security

### I.1 Mechanisms
| Area | Implementation |
|---|---|
| Cloud login | Supabase Auth email+password. Client: `signUp` / `signInWithPassword`; password minimum 6 characters (client check). Hashing/verification and token issuance are done by Supabase (the app never sees or stores a password beyond the typed field, which is cleared after submit) |
| Session | JWT + refresh token persisted by supabase-js in `localStorage` provided by `expo-sqlite/localStorage/install` (app-private SQLite, **not** SecureStore). Auto-refresh only while the app is in the foreground |
| Authorization | **Row Level Security** on every cloud table. Data rows: `is_space_member(space_id)` for all operations. `spaces`/`space_members`: select only for members; **no** insert/update/delete policies (changes only via SECURITY DEFINER RPCs). `space_invites`: RLS on and no policies (RPC only). `insight_usage`: no access except `claim_insight_call()` |
| Roles | `owner` / `member` in `space_members`. Only effect today: ownership transfers when the owner leaves. **All members can read/write every row in the household** |
| Device auth | `expo-local-authentication` (biometric or device PIN). The app stores only `app_lock_enabled=1` in SecureStore |
| Edge Function | Deployed with `--no-verify-jwt` because the gateway only understands the legacy JWT secret; the function instead calls `supabase.auth.getUser()` with the caller's header and rejects with 401 before spending anything |

### I.2 Secrets handling
- The app ships with the Supabase URL and **publishable key** only (`EXPO_PUBLIC_*` values are bundled into the APK). The publishable key is designed to be public; **RLS is the protection**.
- The **secret/service-role key, DB password and connection string must never be put in the app, the repo, or chat.**
- `ANTHROPIC_API_KEY` lives only as a Supabase secret (`supabase secrets set`), never in the repo or app.
- `.env*.local` and keystore-type files (`*.jks, *.p12, *.key, …`) are git-ignored.

### I.3 Input validation
- Money: `parseMoney` (digits, ≤ 2 decimals, positive). DB `CHECK` constraints on amounts and enums.
- Split shares: exact-sum validation. Dates: `isValidISODate` for deep-link-prefilled dates.
- Backup restore: table/column whitelist, value type check (string/number/null only), atomic.
- Crypto files: cost-parameter bounds, base64/length checks, authenticated header.
- Edge Function: size cap, strict schema, sanitised category names; names are labelled as data in the system prompt (prompt-injection mitigation, **not** a guarantee).
- Receipt storage paths: extension allow-list, transaction uuid sanitised to `[A-Za-z0-9_-]`, files named from local row ids when downloaded.
- CSV: formula-injection neutralisation.

### I.4 Known security trade-offs and potential vulnerabilities
1. **Local data is not encrypted at rest** (plain SQLite in app-private storage). The app lock is a UI overlay, not encryption. Android's per-app sandbox and device encryption are the protection.
2. **Plain JSON backup and CSV are readable by anyone** who gets the file.
3. **Notification queue** (`SharedPreferences`) holds payment text in plaintext until the app drains it; `detected_payments.raw_text` is kept until resolved (truncated to 400 chars).
4. **Notification access is powerful**: the listener sees every notification, though code returns early unless the package is whitelisted. Restricted-settings step exists by Android design.
5. **Server trusts client timestamps** (`updated_at`) and any household member can overwrite or tombstone any row. A badly wrong phone clock could win conflicts.
6. **No server-side money validation** (no CHECK constraints in Postgres).
7. **Session tokens in SQLite-backed localStorage**, not Keystore-backed storage.
8. **No rate limiting on RPC/REST** beyond Supabase defaults; AI summaries limited to 10/UTC-day/account.
9. Invite codes are 48-bit random (12 hex chars), single use, 48 h; brute force is rate-limited only by Supabase.
10. `applyRemote` silently skips rows that throw; corrupt remote rows are ignored rather than reported.

---

## J. Environment Setup & Execution

### J.1 Prerequisites
- Node.js **24+** (the tests use `node:sqlite` and TypeScript type stripping; verified on v24.11.0) and npm.
- An Android phone (USB or just sideloading) — **an emulator/Android Studio is not required** if you use EAS.
- Optional: Supabase account (cloud features), Anthropic API key (AI summaries), Expo account (EAS).
- Windows note: shell used so far is Git Bash; the project lives under OneDrive (long paths).

### J.2 Install
```bash
git clone https://github.com/Bluesyspyder/Mobile-money-tracker-and-planner.git "Money Manager"
cd "Money Manager"
npm install
```
Always use `npx expo install <pkg>` to add packages (resolves SDK-compatible versions); run `npx expo install --fix` if `npx expo-doctor` reports mismatches.

### J.3 Environment variables
| Variable | Where | Meaning | Example (placeholder) |
|---|---|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` | `.env.local` (local) or EAS environment variable | Project URL | `https://abcdefgh.supabase.co` |
| `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | same | Publishable key (`sb_publishable_…`) | `sb_publishable_xxxxxxxx` |
| `ANTHROPIC_API_KEY` | **Supabase secret only** | Used by the Edge Function | set with `npx supabase secrets set ANTHROPIC_API_KEY=<your key>` |
| `INSIGHTS_MODEL` | optional Supabase secret | Overrides `claude-opus-5-5` (e.g. a cheaper model) | `claude-haiku-5-5` |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Edge Function runtime | Per Supabase docs these are supplied to Edge Functions by default; the code also falls back to the request's `apikey` header. **(Not verified: function not deployed.)** | — |

`.env.local` is git-ignored and **not** uploaded by EAS (EAS follows `.gitignore`), so builds that need cloud features must define the two `EXPO_PUBLIC_*` values as **EAS environment variables**.

### J.4 Database / backend setup (owner, once)
1. Create a Supabase project. **Authentication → Providers → Email: turn off "Confirm email".**
2. SQL Editor: run `supabase/schema.sql`, then `supabase/002_phase3.sql` (**required for sync**), then `supabase/003_insights.sql` (**only for AI summaries**).
3. AI summaries (optional), from the project folder:
```bash
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase secrets set ANTHROPIC_API_KEY=<your Anthropic key>
npx supabase functions deploy insights --no-verify-jwt
```
The local SQLite database needs no setup: it is created and migrated on first launch.

### J.5 Running
```bash
npx expo start          # Metro dev server (needs a development build; Expo Go lacks the native module/widget)
npm run lint            # = expo lint
npx tsc --noEmit        # typecheck
npm run test:db         # 94 tests (node --test "tests/*.test.mjs")
npx expo-doctor         # dependency/config health
```
Frontend and "backend" are the same app; there is no server to start. The Edge Function runs on Supabase.

### J.6 Building the APK

> **Do not try to build natively on the owner's Windows PC.** Windows limits paths to 260 characters. The Android SDK's CMake bundles Ninja 1.10.2, which is not long-path aware even with `LongPathsEnabled=1`, and React Native's codegen output folders sit near 270 characters even at `C:\mm`. Kotlin-only compilation works; the full build does not. A local build is possible only on Linux/macOS/WSL.

**Use EAS cloud build** (`eas.json` profile `preview` → installable `.apk`, Expo-managed keystore):
```bash
npx eas-cli@latest login              # the owner types credentials; never an agent
npx eas-cli@latest init               # links project, adds extra.eas.projectId to app.json
npx eas-cli@latest build --platform android --profile preview
```
Choose **Generate new keystore** when asked, and keep using the same keystore (Android refuses updates signed with a different key). `appVersionSource: "remote"` lets EAS manage `versionCode`. Open the printed link on the phone to download the APK; allow "install unknown apps" for the app that opens it. `android/` is git-ignored and regenerated by EAS (`expo prebuild`).

Debug builds (`npm run android`) need Metro running and are no use for standalone testing; the EAS `preview` APK is a release build with the JS bundled.

To verify exactly what EAS would upload: `npx eas-cli@latest build:inspect --platform android --stage archive --output ./eas-archive` (not yet run).

### J.7 Production
There is no production profile beyond `eas.json`'s `production` (`autoIncrement`). The app is sideloaded, not published.

---

## K. Testing & Quality Assurance

### K.1 Implemented automated tests (all passing: **94**)
Run with `npm run test:db`. They exercise the **real migration SQL on `node:sqlite`** and pure TypeScript modules; there are **no** UI, integration (device) or end-to-end tests.

| File | Tests | Covers |
|---|---|---|
| `migrations.test.mjs` | 7 | v2 backfill + fixed ids for defaults, trigger-assigned uuid/updated_at, explicit `updated_at` honoured, tombstones, v3 constraints and cascades, v2→v3 upgrade |
| `sync.test.mjs` | 7 | `applyRemote` insert/update/older-ignored/unknown-parent-skipped/delete/built-ins-protected, `selectRowsToPush` shape |
| `spaces.test.mjs` | 8 | invite-code formatting, `specsFor`, active space, switching resets cursors, recurring determinism across two phones |
| `receipts.test.mjs` | 7 | v5 trigger behaviour and upgrade, upload selection, storage path/type helpers |
| `splits.test.mjs` | 12 | equal-split arithmetic, balances/ledger/settlements, validation, atomic rollback |
| `insights.test.mjs` | 12 | every insight rule + a real-database aggregate check |
| `detect.test.mjs` | 13 | ingest, de-dupe rules, resolve/prune, v3→v4 upgrade |
| `parser.test.mjs` | 10 | GPay/PhonePe/bank SMS formats, ignore rules, rounding |
| `backup-crypto.test.mjs` | 8 | round trip, tamper/wrong-passphrase/hostile-parameter handling, Unicode normalisation |
| `ai-summary.test.mjs` | 10 | exactly what leaves the phone, server validation, prompt building |

### K.2 Other verification done (not in the repo)
- **PGlite harness** (scratch directory `%LOCALAPPDATA%\Temp\pgtest-scripts\rls.mjs`): 28 SQL checks for tenant isolation, invites, leaving, storage rules, daily limit. **It is not committed**; recreate it if needed (see M.4).
- Type-checked the Edge Function code against the real Anthropic SDK in a scratch directory.
- Kotlin module, widget and app code compiled in Gradle (`BUILD SUCCESSFUL`); C++ step not completed on Windows.
- `npx expo-doctor`: 20/20; `npx tsc --noEmit` and `npx expo lint`: clean (2026-12-11).

### K.3 Not verified (needs the phone / live services)
Everything runtime: app launches; add/edit/delete; budget alerts at 80%/100%; app lock; CSV/backup restore on a clean install; widget on Niagara updating; shortcuts; **real UPI notification detection** (and OTP/failed filtering); reminders at the chosen time; sign-up/sync across two phones; households (create/invite/join/photos/leave); bill split → settle; AI summary incl. the daily-limit message; the EAS build itself.

### K.4 Suggested tests (not implemented)
- Move the PGlite SQL harness into `tests/sql/` so RLS checks are reproducible.
- Component/screen tests (React Native Testing Library) for `add.tsx` modes.
- A recorded-notification corpus for the parser from the owner's real phone.
- Property tests for `splitEqually` and `nextRunDate`.
- A contract test that the app's `SummaryRequest` and the function's `parseRequest` stay in sync (partly covered).
- Conflict-rule tests once `shouldApplyRemote` is finalised.

### K.5 Manual test checklist (from `PLAN.md`)
- [ ] App opens; add / edit / delete a transaction; budgets alert at 80% and 100%
- [ ] App lock, CSV export, plain and encrypted backup → restore on a clean install
- [ ] Widget on Niagara home screen updates after adding a transaction; long-press shortcuts work
- [ ] A real UPI payment notification shows up in the detected inbox (and OTP/failed ones do not)
- [ ] Reminders fire at the chosen time
- [ ] Sign up, sync on phone A, sign in on phone B (or reinstall) and see the same data; edit on both and sync
- [ ] Household: create, invite from A, join from B, shared rows appear; photos sync; leave
- [ ] Bill split → balances → settle up
- [ ] Written summary, including the daily limit message

---

## L. Development History & Change Log

Dates are the original local commit dates (hashes refer to the owner's private local history, squashed before publishing); the last rows were made after the final local commit.

| Date | Change | Files / areas | Notes |
|---|---|---|---|
| 2026-11-18 | **Initial commit** — Expo SDK 58 template | `app.json`, `package.json`, template screens | Starting point |
| 2026-11-18 | **MVP** (`a40d93e`): tracking, budgets, recurring, app lock, CSV + JSON backup | `src/app/(tabs)/*`, `add.tsx`, `db/queries.ts`, `db/schema.ts`, `lib/{money,recurring,budgets,backup,app-lock}.ts`, `components/*` | Money as integer paise; `user_version` migrations; template screens removed |
| 2026-11-18 | **Phase 2** (`6c07085`): reports, savings goals, receipt photos | `reports.tsx`, `goals.tsx`, `goal-edit.tsx`, `receipt.tsx`, `lib/receipts.ts` | Receipts copied into app storage |
| 2026-12-06 | **Phase 3 + extras** (`bd056a2`, 87 files): edit/management screens, transfers, widget, shortcuts, payment detection (Kotlin), reminders, cloud sync, households, bill splitting, on-device insights, encrypted backup, receipt sync, optional Claude summaries | `modules/money-notifications/*`, `plugins/withShortcuts.js`, `src/lib/sync/*`, `src/lib/detect/*`, `src/db/{migrations,splits,insights}.ts`, `supabase/*`, `tests/*` | DB v5. Sync uses SQLite triggers + tombstones. Edge Function authenticates with `getUser()` and a DB-side daily limit (no service-role key). `tsconfig`/ESLint exclude the Deno entry file |
| 2026-12-06→11 | **Build investigation** (no code kept) | — | NDK 27.1 download stall and `.installer` stub; NDK 28.2 pin tried and removed; Windows MAX_PATH/Ninja limit established; decision to use EAS |
| 2026-12-11 | **EAS setup** | `eas.json` (new), `PLAN.md`, `.gitignore` (ignore `modules/*/android/build|.cxx|.gradle`) | `preview` profile → APK; `appVersionSource: remote` |
| 2026-12-11 | **Dependency alignment** | `package.json`, `package-lock.json`, `app.json` | `expo install --fix`: `react-native 0.88.2`, `react-native-screens ~4.31.0`, `@expo/ui ~58.1.1`, `expo-router ~58.0.35`, `expo-secure-store ~58.0.4`, `expo-status-bar ~58.0.6`; `expo-status-bar` plugin added; `expo-doctor` 20/20 |
| 2026-12-14 | **This document** created | `PROJECT_DOCUMENTATION.md` | Living handover document; its upkeep rules are in [N.9](#n-instructions-for-the-next-developer--ai-agent) |
| 2026-12-14 | **Published to GitHub** as one squashed commit | `.gitignore` | Local agent-tooling files (`.claude/`, `AGENTS.md`) are git-ignored and deliberately not in the public repository |

---

## M. Current Status & Future Roadmap

### M.1 Lists
**Completed (implemented in code, static checks pass, not run on device):** everything in [A](#a-project-overview) "Core features".

**In progress:**
- EAS cloud build — configured; blocked on the owner running `npx eas-cli@latest login` (then `init` and `build`).
- Supplying `EXPO_PUBLIC_SUPABASE_*` to EAS (needed for cloud features in the first APK; otherwise the APK is offline-only).

**Planned / not implemented:**
- On-device testing pass ([K.5](#k5-manual-test-checklist-from-planmd)).
- "Remove member" action for households (members can only leave).
- Receipt replacement propagation to phones that hold the old photo; orphan cleanup in Storage.
- Budget alerts for quick-added detected payments.
- Linking a split's "my share" expense to the split (delete together).
- Refunding the daily summary quota if Claude fails after the call was counted.
- Move the PGlite SQL harness into the repo.

### M.2 Decision waiting for the owner
`src/lib/sync/conflicts.ts → shouldApplyRemote(c)` (**the one outstanding `TODO(human)`**; do not add others). Current placeholder: `return c.localUpdatedAt === null || c.remoteUpdatedAt > c.localUpdatedAt;` (newest edit wins; a row the phone does not have is always applied). It ignores `localDeletedAt` and `remoteDeleted`. Consequences:
- *Local delete vs older remote edit:* the phone has no row (`localUpdatedAt === null`), so the remote edit is **applied and resurrects** the row even if the local delete is newer.
- *Remote delete vs newer local edit:* the local edit is kept and pushed back with `deleted: false`, so the edit survives.
- *Exact timestamp tie:* remote does not win (`>`), local is kept.
The owner should decide cases 3 and 4 explicitly (the TODO comment lists them).

### M.3 Recommended next steps (in order)
1. Owner: `npx eas-cli@latest login`; then run `init` and `build --profile preview` (set the two `EXPO_PUBLIC_SUPABASE_*` EAS variables first if cloud features should work in this APK).
2. Install the APK; run the manual checklist; record failures.
3. Owner: set up Supabase (J.4) and test sync with two phones, then the AI summary.
4. Decide `shouldApplyRemote`.
5. Commit (only when asked), then address M.1 "Planned" items by value.

### M.4 Known issues, technical debt, performance, improvements
**Known issues / limitations**
- No APK has been built; nothing has been run on a device.
- **Possible 400 from the AI summary for users with many categories:** the client sends one row per category per month for the last four months; the server accepts at most **80 rows**. More than ~20 categories with spending in all four months would exceed it (derived from reading `db/insights.ts` + `payload.ts` LIMITS; **not tested**).
- `README.md` is stale template text; `scripts/reset-project.js` is an unused template script.
- Three moderate `npm audit` advisories in Expo's own CLI tooling (`minimatch` via `@expo/fingerprint`); the only offered fix is a breaking downgrade; nothing from it ships in the app.
- The household has no remove-member; receipts have no orphan cleanup; see M.1.

**Technical debt**
- SQL verification harness lives outside the repo.
- `src/lib/sync/engine.ts` cannot be unit-tested end-to-end (needs a Supabase mock); only its pure helpers are tested.
- Some template dependencies are unused by app code (B.1) and could be audited.
- Server tables have no CHECK constraints on money or enums.

**Performance considerations**
- Home screen runs the recurring catch-up plus roughly a dozen queries per focus (summary, today, categories, recent, budgets, detected count and the insight aggregates); fine for personal-scale data, revisit above ~100k rows (indexes exist on `date` and `category_id`).
- Sync pushes all rows with `updated_at >= last_push` in batches of 200; first sync after a restore uploads everything.
- scrypt (N=2^15) takes about a second or two on a phone (≈32 MB RAM) by design.
- Widget data is recomputed on every open/resume (cheap aggregates).

**Potential improvements**
- Per-row ownership/roles in households; server-side validation; Keystore-backed session storage; encrypted local DB (e.g. SQLCipher) if the threat model requires it; iOS support (the code is mostly cross-platform but notification detection and the widget are Android-only).

---

## N. Instructions for the Next Developer / AI Agent

### N.1 Mandatory start-up routine
1. **Read this whole file**, then `PLAN.md`.
2. **Inspect the source you will change** before editing; do not trust this file blindly.
3. **Verify the document matches the code** for the areas you touch (file names, function names, SQL). If not, fix the document in the same task.
4. **Update this file when you finish** (affected sections, [change log L](#l-development-history--change-log), status lists M.1) and tell the user briefly which sections you updated.

### N.2 Project in one paragraph
Offline-first Expo SDK 58 / React Native Android app. All data in local SQLite (`money.db`, schema v5, money as integer paise). Optional Supabase cloud (sync, households, receipts, AI summary Edge Function). Notification-based payment detection via a local Kotlin Expo module. Owner sideloads an APK built by **EAS**.

### N.3 Files to inspect first
`app.json` → `src/app/_layout.tsx` → `src/db/{migrations,schema,queries}.ts` → `src/lib/sync/{tables,local,engine,conflicts}.ts` → `supabase/002_phase3.sql` → `src/app/(tabs)/index.tsx` and `src/app/add.tsx` → `modules/money-notifications/**` → `tests/`.

### N.4 Run / verify before declaring a task done
```bash
npx tsc --noEmit && npx expo lint && npm run test:db && npx expo-doctor
```
(Always run lint and typecheck before declaring a task done.) Use `npx expo install <pkg>` (never `npm i`) to add packages. Fetch the versioned Expo docs (`https://docs.expo.dev/versions/v58.0.0/`, `https://docs.expo.dev/llms.txt`) before touching Expo/EAS APIs — training-data APIs are likely out of date.

### N.5 Conventions that must be kept
- **Money = integer paise**, always. Format only at display (`formatMoney`).
- **Dates are local `YYYY-MM-DD` strings**; instants are ISO UTC strings with `Z`. Compare ISO strings lexicographically only when both are the same shape; normalise Postgres `+00:00` with `normalizeTime`.
- **Migrations are append-only**; new schema = new `migrationVNSql`, bump `DATABASE_VERSION`, add upgrade test.
- **Never hand-edit `android/` or `ios/`** (CNG). Native config goes in `app.json` or a config plugin in `plugins/`.
- **Testable files** use relative `.ts` imports and the minimal `Db`/`TxDb` interface; no `react-native`/`expo-*` imports in modules the tests load.
- **Accounts and categories are archived, never deleted** (foreign keys; sync refuses remote deletes of them).
- **Anything a household member can change is untrusted text** (names, notes, uuids): sanitise before putting it in paths or prompts.
- Prefer small pure functions with tests over logic inside screens. No global state library; reload on focus/resume.
- Keep fail-soft behaviour for optional features (widget, detection, notifications, sync-on-resume): they must never break opening the app.

### N.6 Decisions that must not be casually changed
- Phone is the source of truth; cloud is optional (**the app must remain fully usable with no `.env.local`**).
- Personal space id **equals** the user id; `personalOnly` tables never sync to households.
- Built-in accounts/categories keep fixed uuids; budgets keep deterministic uuids; recurring transactions keep `rec-<ruleUuid>-<date>`.
- Sync order: **pull → upload photos → push → download photos**.
- `receipt_uri` is device-local and must not be synced; the v5 trigger relies on that.
- The Edge Function must keep: authenticate first, validate before consuming quota, quota via `claim_insight_call()` (no service-role key), totals-only payload (`buildSummaryRequest` copies fields by name), model default `claude-opus-5-5` with effort `low`.
- **Security rules from the owner:** never ask for, accept, or type the Supabase DB connection string/password or the secret/service-role key; the owner enters their own credentials (e.g. `eas login`); the Anthropic key is set only via `supabase secrets set`; do not re-download large SDK/NDK components without asking; **commit only when the owner asks.**
- Do not add more `TODO(human)` markers; the sync conflict rule is the single outstanding one.
- Local AI-tooling files (the `.claude/` folder and `AGENTS.md`) are listed in `.gitignore` on purpose: the owner does not publish them. Do not `git add -f` them.

### N.7 Build/environment gotchas (Windows owner PC)
- Native builds fail locally (MAX_PATH/Ninja, J.6). Use EAS.
- Stop Gradle daemons before `npm install`/`expo install --fix` (`android\gradlew --stop`), otherwise npm fails with `EBUSY`; Gradle needs `JAVA_HOME="C:\Program Files\Android\Android Studio\jbr"`.
- An interrupted NDK install leaves `...\Sdk\ndk\<ver>\.installer` with no `source.properties`, breaking builds with `[CXX1101]`; delete just that stub.
- `C:\mm` is a large leftover build clone outside the repo — ask before deleting.
- Background-task "exit code 0" notifications can be misleading; always read the log's own `EXIT=`/`BUILD` line.

### N.8 Known issues and unfinished work
See [M.1](#m1-lists), [M.2](#m2-decision-waiting-for-the-owner) and [M.4](#m4-known-issues-technical-debt-performance-improvements).

### N.9 Documentation maintenance rules (apply to every task)
Update this file in the **same task** whenever you add/remove/rename files, change the DB schema or a migration, add a dependency (explain its purpose in B), change a workflow, an API/RPC/Edge Function, security behaviour, environment variables, or fix a significant bug. Do not document planned or untested work as complete; mark it **(not verified)**. Do not write secrets or real keys here. Keep older milestones in the change log; add new rows at the bottom. End each significant task by stating which sections you updated.
