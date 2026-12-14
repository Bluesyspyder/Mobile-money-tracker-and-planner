# Money Manager roadmap

Android-first, offline-first expense tracker (Expo SDK 58 / React Native, local SQLite, amounts in integer paise).
The phone is always the source of truth. The cloud features are optional and never required to use the app.
The laptop is only needed for development, never to run a server.

## Status: all planned phases are implemented — next is on-device testing

Typecheck, lint, `expo-doctor` (20/20) and 94 automated tests pass, and the server SQL was checked on a real Postgres engine
(28 checks: tenant isolation, invites, leaving, storage rules, daily limit). **Nothing has been run on the phone yet**, and the
full app has not been assembled into an APK yet: the Kotlin modules compile, but this Windows PC cannot finish the native (C++)
step, so the APK is built in the cloud with EAS (see "Build" below).

### Done
- **MVP:** dashboard, history/search, add transaction, budgets + 80%/100% alerts, app lock, CSV export, JSON backup/restore
- **Phase 2:** recurring entries, reports, savings goals, receipt photos
- **No-server extras:** edit transactions; manage categories and accounts; balances and transfers; history filters;
  Niagara-friendly home-screen widget and long-press shortcuts; GPay/bank notification detection (drafts you confirm,
  stored only on the phone); reminders (daily and bill), plus in-app 80%/100% budget alerts when you save an expense
- **Phase 3**
  - **Cloud sync** (Supabase): stable `uuid` + `updated_at` per row, delete tombstones, pull-then-push, last-write-wins
  - **Households ("spaces")**: your data lives in a personal space; create a household and invite someone with a single-use,
    48-hour code. Everything except people/splits (which stay personal) is shared in a household
  - **Bill splitting**: people, equal or custom splits, who owes whom, settle up
  - **Insights on the phone**: month pace and projection, unusual categories, big purchases, repeating charges, trend
  - **Written summaries with Claude (optional)**: button on the Insights screen; sends only category/month totals through a
    Supabase Edge Function that holds the API key; 10 per account per day; asks for consent first
  - **Encrypted backup**: passphrase-protected file (scrypt → XChaCha20-Poly1305) you can keep anywhere, e.g. Drive
  - **Receipt photo sync**: private Storage bucket, shared with household members

## Setup that only you can do

1. **`.env.local`** in the project folder, with just these two lines (they are bundled into the app, so never use the secret key):
   `EXPO_PUBLIC_SUPABASE_URL=…` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_…`
2. **Supabase dashboard → Authentication → Providers → Email**: turn off "Confirm email" (otherwise sign-up waits for an email).
3. **SQL Editor**: run `supabase/schema.sql` (done), then **`supabase/002_phase3.sql`** (required — sync fails until it is run),
   then **`supabase/003_insights.sql`** (only needed for written summaries). All are safe to run again.
4. **Written summaries (optional)** — from the project folder, in a terminal:
   - `npx supabase login`
   - `npx supabase link --project-ref <your project ref>` (the part of your project URL before `.supabase.co`)
   - `npx supabase secrets set ANTHROPIC_API_KEY=<your Anthropic key>`
   - `npx supabase functions deploy insights --no-verify-jwt`

   The function defaults to `claude-opus-5-5`. Each summary is a few hundred tokens in and out, so cents at most. For cheaper
   summaries: `npx supabase secrets set INSIGHTS_MODEL=claude-haiku-5-5`. Consider a monthly spend limit on your Anthropic account.
5. **Phone**: build the APK with EAS (see "Build"), copy it to the phone and install it (allow "install unknown apps" for
   whichever app opens the file). A USB-cable install with `npm run android` does not work on this PC (see "Build").
6. **Payment detection**: Settings → Payment detection walks through it. On Android 13+ you must first allow restricted settings
   for the app (App info → ⋮ → Allow restricted settings), then grant Notification access.

## Decision waiting for you

`src/lib/sync/conflicts.ts` → `shouldApplyRemote`: what happens when the same row was edited on two phones. A working default is
in place (the newer edit wins; a row never edited locally always takes the remote copy). Change it if you want something stricter.

## Known gaps (deliberate, small)

- Household members can leave but there is no "remove member" action yet.
- Replacing a receipt photo on one phone does not refresh phones that already hold the older photo; deleted photos stay in
  Storage (no orphan cleanup).
- Quick-adding from the detected-payments inbox skips budget alerts (adding through the form does not).
- The "my share" expense created by a split is not linked to the split: deleting the split leaves that expense.
- The daily summary limit is not refunded if Claude fails after a call is counted.
- Three moderate `npm audit` advisories remain in Expo's own CLI tooling (`minimatch` via `@expo/fingerprint`); the only
  offered fix is a breaking downgrade, and none of it ships in the app.

## Build

**Use EAS (cloud build) for the installable APK.** `eas.json` has a `preview` profile that produces a signed, standalone
`.apk` (the JavaScript is bundled in, so it runs with no laptop or Metro).

```
npx eas-cli@latest login            # you type the credentials; first run also needs an expo.dev account
npx eas-cli@latest init             # links the project (adds extra.eas.projectId to app.json)
npx eas-cli@latest build --platform android --profile preview
```

- When asked about the keystore, choose **Generate new keystore** (Expo stores it). Keep using that same keystore for later
  builds, or Android will refuse to update the installed app.
- The build runs in the cloud and takes a while on the free queue; the CLI prints a link to the `.apk`. Open it on the phone.
- **Cloud features need the two Supabase values in the build.** `.env.local` is git-ignored and is **not** uploaded, so the first
  APK would be offline-only. Add them as EAS variables (visibility "Plain text" / "Sensitive"): `EXPO_PUBLIC_SUPABASE_URL`
  and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, environment "preview" (website: project → Environment variables, or
  `npx eas-cli env:create`). The publishable key is designed to ship inside the app; never put the secret key anywhere.
- `android/` is git-ignored and regenerated by EAS (`expo prebuild`), so native config lives only in `app.json` and `plugins/`.

**Why not build on this PC?** Windows limits paths to 260 characters. The Android SDK's CMake bundles Ninja 1.10.2, which is not
long-path aware even with Windows' `LongPathsEnabled`, and React Native's codegen directories for native libraries sit right at
the limit (a 270-character path at `C:\mm`). `react-native-worklets` fails at the original folder, `react-native-gesture-handler`
fails even at `C:\mm`. A Debug build would also need Metro running, so it is no use for standalone testing anyway. If you ever
need a local build, do it in WSL or a Linux machine.

Maintenance notes for the local setup:
- An interrupted NDK install leaves a stub folder (`...\Sdk\ndk\<version>\.installer`, no `source.properties`) that breaks every
  build with `[CXX1101]`; delete just that stub. Stop stray daemons with `android\gradlew --stop` before `npm install`
  (a running Gradle daemon locks files in `node_modules`).

## Testing checklist (next)

- [ ] App opens; add / edit / delete a transaction; budgets alert at 80% and 100%
- [ ] App lock, CSV export, plain and encrypted backup → restore on a clean install
- [ ] Widget on Niagara home screen updates after adding a transaction; long-press shortcuts work
- [ ] A real UPI payment notification shows up in the detected inbox (and OTP/failed ones do not)
- [ ] Reminders fire at the chosen time
- [ ] Sign up, sync on phone A, sign in on phone B (or reinstall) and see the same data; edit on both and sync
- [ ] Household: create, invite from A, join from B, shared rows appear; photos sync; leave
- [ ] Bill split → balances → settle up
- [ ] Written summary (after step 4 above), including the daily limit message
