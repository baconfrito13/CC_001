# Rastoplan (app)

Quantity takeoff from vector PDF plans, with a trace from every quantity back to the sheet.
Portuguese market (pt-PT, EUR) with an English interface. Product docs: `../docs/` (the build
status, run instructions, flags and environment variables are in `../docs/05-build.md`, in
Portuguese).

Built on the factory's web starter (Next.js 16, React 19, Tailwind 4, Biome, Vitest,
Playwright + axe). Everything runs in **test mode** with no external account: adapters default to
`memory`/`mock`/`console` and are refused in production.

## Run

```bash
npm ci
cp .env.example .env.local        # every variable is optional in test mode
npm run dev                       # http://localhost:3000
```

## Checks

```bash
npm run check                                                  # lint + typecheck + unit tests + production build + verify:build
CHROMIUM_PATH=/opt/pw-browsers/chromium npm run test:e2e       # Playwright + axe against a production build on :3100
npm run brand:apply -- ../brand/tokens.json                    # regenerate src/app/tokens.css from the brand tokens
```

Leave `CHROMIUM_PATH` unset where Playwright's own Chromium is installed (CI).

### Tests

| Command | What it proves |
|---|---|
| `npm test` | Unit, contract and RLS suites. No service needed: the SQL runs on PGlite (Postgres in WebAssembly). |
| `npm run verify:build` | After `npm run build` (part of `npm run check`): the PDF worker chunk exists, every function that can start it lists it in its `.nft.json` trace, and the worker reads a sheet when started from only those traced files copied to an empty directory (V-01, SEC-03). |
| `npm run test:pg` | The same ledger contract and a concurrency suite on a **real** Postgres 16 (`PG_TEST_URL`), where parallel connections really run in parallel (SR-02, T-06). Not part of `npm run check`. |
| `npm run seed` | Regenerates `supabase/seed.sql` from `src/lib/data/fixtures.ts` (a test fails if it is stale). |
| `npm run fixtures` | Regenerates the small synthetic PDF sheets in `fixtures/*.pdf` from `fixtures/sheets.ts` (a test fails if they are stale). `-- --large <dir>` also writes the 50 000 and 38 000 element sheets outside the repository. |
| `npm run ggeo -- [--scale 100] <pdf-or-folder>...` | The G-GEO gate script: runs the real engine over PDF files and prints per-page metrics M1 to M4, M6, M9 and the verdict on criteria C1 to C5 (ADR 0006). Real tender drawings stay outside the repository. |

A throwaway Postgres 16 for `test:pg` (the sandbox ships the binaries; `initdb` refuses to run as root):

```bash
sudo -u postgres /usr/lib/postgresql/16/bin/initdb -D /var/lib/postgresql/rastoplan-test/data -A trust
sudo -u postgres /usr/lib/postgresql/16/bin/pg_ctl -D /var/lib/postgresql/rastoplan-test/data \
  -o "-p 54329 -k /var/lib/postgresql/rastoplan-test -c listen_addresses=127.0.0.1" -l /var/lib/postgresql/rastoplan-test/log start
PG_TEST_URL=postgresql://postgres@127.0.0.1:54329/postgres npm run test:pg
```

Each run creates and drops its own database.

## Test mode and adapters

Every capability that needs a founder account sits behind an adapter selected by an environment
variable (`.env.example` lists them all). The defaults are the test-mode choices, so the app
runs with no account:

| Variable | Default (test mode) | Real value | Notes |
|---|---|---|---|
| `DATA_ADAPTER` | `memory` (loads the demo accounts) | `supabase` | the ledger lives in SQL functions (`supabase/migrations`) |
| `STORAGE_ADAPTER` | `memory` | `supabase` | private buckets `uploads` and `geometry` |
| `EMAIL_ADAPTER` | `console` (prints, keeps an outbox) | `resend` | needs `EMAIL_FROM` |
| `AUTH_ADAPTER` | `mock` (needs `DATA_ADAPTER=memory`) | `supabase` | code + link sign-in (S-03); the mock sends the real email through `EMAIL_ADAPTER` |
| `PAYMENTS_ADAPTER` | `mock` (a small Stripe in memory) | `stripe` | Checkout, Billing and the portal (S-07); the mock sends the same signed webhooks to the same handler. Needs `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and the `STRIPE_PRICE_*` ids; `PAYMENTS_LIVE` stays `false` until the founder tasks are done |

**Production refuses the test adapters**: `src/instrumentation.ts` validates the environment
when the server starts, and every request answers 500 while it is invalid. `next start` always
runs with `NODE_ENV=production`, so local production builds and the e2e suite set
`ALLOW_TEST_ADAPTERS=true` (ignored on a Vercel production deployment). Never set it on a real
deployment.

### Development routes (test mode only)

While every test adapter is active the app also serves `/api/dev/*`, which the e2e suite uses and which
answers 404 otherwise (`src/lib/dev.ts`; production refuses the adapters they need, so they cannot exist there):

| Route | What |
|---|---|
| `GET /api/dev/mailbox?to=<email>` | the last email sent to that address (the sign-in code and link) |
| `PUT/GET /api/dev/storage/<bucket>/<path>?exp&sig&op` | stands in for Supabase Storage: the signed URLs of the memory adapter point here |
| `POST /api/dev/payments` | drives the test-mode Stripe for one account (by email): renew, fail a payment, pay the open invoice, refund, dispute, deliver the last event again, age the account's lots, fill the launch-price places. The test pages `/pt/pagamento-teste` (card form, test card `4242 4242 4242 4242`) and `/pt/portal-teste` (cancel in two clicks) use it too |
| `GET /api/dev/state[?object=<bucket>/<path>]` | object counts and the recent server events, or whether one object exists |
| `POST /api/dev/state` `{projectId, backdateUploadsSeconds}` | makes the unfinished uploads of ONE project look older (the e2e cannot wait 10 minutes) |
| `GET /api/dev/state?balance=<email>` | the sheets that account can still use (the e2e proves "the balance did not move") |
| `GET /api/dev/state?activated=<email>` | when that account was activated (`activated`, `at`): the e2e proves "once per account" and "the sample never activates" |
| `POST /api/dev/sample` `{projectId}` | makes ONE project the sample project (US-11, a Should, will create it itself): the trust answer there is recorded as a sample and never activates |
| `POST /api/dev/processing` `{sheetId, action}` | `hold`: stop that sheet's run after it is claimed (so a test can look at "A processar"); `fail`: make its next run fail with an internal error; `release`: let it go on |

## Sign-in, projects and uploads (slice S-03)

- **Sign-in** (`src/lib/auth`): the person asks for a code; the email carries a 6-digit code and a link to
  `/<locale>/auth/confirm`, a page that only shows the button "Entrar": the token is used by that button's POST
  (`/api/auth/confirm`) and nothing else, so mail scanners cannot burn it. Five wrong codes lock the email for 15
  minutes and rotate the code (`AuthService`). `proxy.ts` sends anonymous visitors of `/<locale>/app/*` to
  `/<locale>/entrar` (302); pages and routes check the session again. The Supabase email template is generated:
  `npm run emails` writes `supabase/templates/login.html`.
- **Projects and uploads** (`src/lib/documents`): the PDF never passes through the application. `POST
  /api/projects/:id/documents` returns a signed URL for the private `uploads` bucket, the browser sends the file
  there, `POST /api/documents/:id/finalize` reads it from storage, checks `%PDF-`, size and pages, creates one sheet
  per page and detects the scale from the page text. Anything refused or abandoned is removed (object and row);
  `GET /api/cron/maintenance` (Bearer `CRON_SECRET`, every minute on Vercel) removes uploads older than 10 minutes.
- **Thumbnails** are drawn in the browser with pdf.js (`src/lib/pdf-client`) from a short-lived download URL.
- **Scale** (`src/lib/scale`): `detectScale` reads "ESC. 1/100" and friends; two different scales on a page means
  "not detected" (the person chooses). `PUT /api/sheets/:id/scale` stores a value from 1:1 to 1:10000.

## Processing a sheet (slice S-04)

- **Asking** (`POST /api/sheets/:id/process`, `src/lib/processing`): one atomic step reserves the sheet from the
  balance (oldest-expiring lot first) and queues it (`submit_sheet`). A sheet already queued or running is not queued
  or charged again; one that was processed before is queued again **for free** (this is also how a changed scale is
  recalculated). No balance: `402 no_balance` with `kind` and `trial_used_up`, `quota_reached` is recorded. Other
  answers: 409 `scale_required`, 403 `account_frozen`, 429, 404 for a sheet that is not the caller's.
- **Running** (`executor.ts`): `PROCESSING_MODE=after` runs the executor in `after()` once the response is sent (the
  route has `maxDuration = 300`); `inline` (the default, for development) waits for it inside the request. The
  executor takes sheets with `claim_next_sheet` (`FOR UPDATE SKIP LOCKED`, two at a time per process, three per user),
  reads the PDF from storage, measures the page with the engine and settles the ledger together with the result
  (`finish_sheet`): ready is charged and keeps its groups and its geometry package (`geometry` bucket,
  `<user>/<project>/<sheet>.rgeo`); raster, blank, one dominant style and any failure are refused **without charge**,
  with the cause in an event (never in a message). A re-run that fails on a sheet already paid for keeps it paid.
- **Cron** (`GET /api/cron/maintenance`, every minute): also fails sheets stuck in `processing` for more than 5 minutes
  (giving them back) and starts the executor when sheets are waiting, so a lost `after()` never strands a sheet.
  `POST /api/internal/process-queue` (Bearer `CRON_SECRET`) runs the executor once.
- **Status** (`GET /api/projects/:id/sheets`): the page polls it every 3 seconds while a sheet is queued or running
  and shows "Em fila", "A processar", "Pronta"; closing the tab changes nothing because the state lives on the server.

## Reviewing a sheet (slice S-05)

`/{pt,en}/app/folhas/<sheet id>` (`src/app/[locale]/app/folhas`, `src/components/review`, `src/lib/viewer`, `src/lib/review`):

- **The sheet** (`SheetViewer`, loaded in the browser only): the PDF page drawn by pdf.js on one canvas (the whole file is
  downloaded once from a signed URL, so the 10-minute URL cannot expire during a review), the highlight of the chosen
  group on a second canvas, pan (drag, arrows) and zoom (buttons, `+ − 0`, Ctrl and the wheel, pinch). The highlight is
  a cached `Path2D` per group in package coordinates (`geometry` bucket, signed URL from
  `GET /api/sheets/:id/geometry-url`, gzip, decoded with the engine's own `decodeGeometryPackage`): a pan or zoom
  strokes it again but never walks the elements. The PDF is redrawn when the view stops moving; meanwhile the picture
  on screen is stretched with a CSS transform. `src/lib/viewer/{transform,view,groups,path,review,keys}.ts` are pure
  and tested (`transform.ts` against pdf.js's own viewport, for every `/Rotate`, an offset origin and `/UserUnit`);
  `controller.ts` is the thin browser shell. Each highlight is timed with User Timing (`rastoplan-highlight`).
- **The table**: a group per row (name, pen, quantity, state), three buttons in tab order (name = highlight, "Aceitar",
  "Rejeitar"); nothing happens on focus, no button disables itself when pressed. Totals count confirmed and pending
  groups only (a rejected group is in no total). Keys work only while focus is inside the review (WCAG 2.1.4): `A`
  accept, `R` reject, `↑ ↓`/`J K` move, `Ctrl+Z` undo (a stack of 200), `+ − 0` zoom.
- **Saving** (`PUT /api/sheets/:id/groups/:groupId/review {state}`): applied on screen at once, saved in order; a refusal
  is taken back and said. Only `review_state` ever changes; the quantity is not editable and a rejected group keeps its
  row. Events `group_confirmed` / `group_rejected` (`type`, `unit`) only when the state really changed.
- **The trust question** (`POST /api/sheets/:id/trust {answer}`, one per sheet): opens at the third confirmation
  (all of them on a sheet with fewer than three). The server counts the confirmed groups and knows whether the project
  is the sample one: `activation_reached` needs a real sheet, "yes" or "almost", 3 confirmed groups, and happens once per
  account (`profiles.activated_at`, one atomic UPDATE).
- **Giving a sheet back** (`POST /api/sheets/:id/return-credit`): only a processed sheet with no confirmed group; the
  ledger takes it back to its lot (at most 3 per lot, `release_sheet(…, 'returned')`), its pending groups are rejected and
  the sheet is marked "sem grupos válidos"; processing it again charges it again.
- SQL: `supabase/migrations/20261201100000_review.sql` (`set_group_review`, `answer_trust`, `get_trust_answer`,
  `return_sheet`, `sheets.credit_returned_at`, `projects.is_sample`, unique `trust_checks(sheet_id)`); the same scenarios
  run on the memory store, PGlite and a real Postgres (`tests/contract/review.contract.ts`).

## Quantity map and the Excel export (slice S-06)

`/{pt,en}/app/mapa/<project id>` (`src/app/[locale]/app/mapa`, `src/components/map`, `src/lib/map`), linked from the
project page and from the review page:

- **The map** is two levels, chapter then article (`map_nodes`). An article has a code (numbered for you, editable text),
  a designation (it may stay empty until the export), a unit (m², m, m³) and, for m³ only, a thickness (0.001 to 100 m).
  The table "Medições" lists the groups of every processed sheet of the project; a **confirmed** group goes into one
  article at a time (choosing another moves it; `PUT /api/sheets/:id/groups/:groupId/article`). Nothing is stored about
  quantities: `src/lib/map/quantities.ts` (pure, also used in the browser) sums the confirmed groups of each article,
  in hundredths, each group rounded to two decimals first, so every number shown is the exact sum of the numbers under
  it. An area counts as m² (its area), m (its perimeter) or m³ (area x thickness); a line counts in m only. Chapter
  totals are one per unit. A rejected group stays assigned but counts for nothing; processing a sheet again replaces its
  groups and with them their place in the map.
- **The export** (`POST /api/projects/:id/export {locale?}`) answers an `.xlsx` (`src/lib/map/workbook.ts`, `write-excel-file`):
  "Mapa de Quantidades" (Artigo, Designação, Un., Quantidade, a total per chapter and unit) and "Rasto" (Artigo, Folha,
  Grupo, Quantidade, Estado: one row per assigned group, with the ones that do not count and why). Numbers are numbers
  (the unit is in the number format); every text is a string cell and one that starts with `= + - @`, a tab or a return
  gets a quote in front (T-11). The button is `aria-disabled` while there is nothing assigned, an article has no
  designation, or a counted group's sheet changed scale after it was measured; the server refuses for the same reasons (409).
- SQL: `supabase/migrations/20261202100000_quantity_map.sql` (`get_project_map`, `create_map_node`, `update_map_node`,
  `delete_map_node`, `assign_group`, `record_map_export`, service role only); the same scenarios run on the memory store,
  PGlite and a real Postgres (`tests/contract/map.contract.ts`). Events `measurement_assigned` and `map_exported` carry
  units and counts, never a name.
- `tests/support/xlsx.ts` reads the files back (zip + XML) so the tests check the cells a spreadsheet would show.

## Prices, the Pass and the subscription (slice S-07)

`/{pt,en}/pricing` (`/precos` redirects there) sells three Passes (20, 60 and 150 sheets, one payment,
valid 90 days) and three monthly plans (Independente 15, Empresa 50, Gabinete 120 sheets a month, each month's
sheets valid 90 days). **Only the signed Stripe webhook grants sheets**: creating a checkout or coming back from
it changes nothing. `/{pt,en}/app/conta` shows the balance by lot ("50 folhas válidas até …"), the plan and
its status, the purchases and the portal.

| Module (`src/lib/billing/`) | What |
|---|---|
| `catalog.ts`, `rules.ts`, `plans.ts` | the offers (cents without VAT, the launch price of Company), the arithmetic (lot validity, grace, proportional refunds) |
| `webhook.ts`, `stripe-schemas.ts` | one handler per Stripe event, idempotent by event id, by payment and by lot; third-party payloads validated with zod |
| `handlers.ts`, `service.ts` | `POST /api/checkout`, `POST /api/billing/portal`, `GET /api/billing/founder`, `POST /api/webhooks/stripe`; checkout, portal, account view, end of the grace period |
| `stripe-provider.ts`, `mock-stripe.ts` | real Stripe Checkout/Portal, or a tiny Stripe in memory that sends the same signed webhooks |
| `src/lib/data/{billing-types,memory-billing}.ts`, `supabase/migrations/20261203100000_billing.sql` | purchases, subscriptions, handled events, refunds, disputes: memory and SQL, one contract suite |

Test-mode payments: choose an offer on the pricing page, pay on `/pt/pagamento-teste` with `4242 4242 4242 4242`
and any VAT number, and cancel on `/pt/portal-teste`. `POST /api/dev/payments` (see above) makes Stripe renew,
fail, refund or dispute. To go live the founder needs the Stripe account, the seven `STRIPE_PRICE_*` ids, the
webhook secret and the tax regime (`TAX_MODE`, `SHOW_VAT_SUFFIX`); see `docs/05-build.md` sections 3 and 10.

## Database (`supabase/`)

`migrations/` holds the schema: 20 tables, RLS on every one, column-level grants, the sheet
ledger (lots and reservations) and the project/document/sheet functions as `SECURITY DEFINER`
functions callable by the service role only, and the storage policies. `tests/shim.sql` stands in for the parts of a Supabase project
the migrations assume (roles, `auth`, `storage`); it is test-only. `seed.sql` is generated.
Apply with `supabase db push --linked` (migrations first, then the app).

## The account's own data, operations (slice S-08)

- **Sample project (US-11):** `POST /api/account/sample` makes (or returns) the account's sample project: a
  synthetic street plan, already measured, with 8 groups. It costs no sheet and calls nothing: the sheet's result
  is stored with the app in `src/lib/sample/sample-data.generated.ts`, produced by `npm run sample` from
  `fixtures/sample-project.ts` through the real engine (a test regenerates it and compares; `npm run sample --
  --check` does the same from the command line). Delete it like any project and open it again for a fresh copy.
- **Export and erase (US-15):** `POST /api/account/export` downloads everything the account owns as JSON (a
  10-minute download link for each PDF); `POST /api/account/delete` erases the account when the request carries the
  account's email: the subscription is cancelled first, then the files, then the rows, then a confirmation email.
  Purchases stay without their owner (fiscal retention).
- **Errors (`src/lib/ops`):** `SENTRY_DSN` turns on error reports (no-op without it); the scrub that runs on every
  report is `scrub.ts`. `src/instrumentation.ts` installs it and exports `onRequestError`.
- **Alerts:** the minute cron (`/api/cron/maintenance`) emails the support address when more than 3 % of the sheets
  of the last 24 h failed, sheets were stuck, or the queue stalled (`alerts.ts`); once per problem per six hours.
- **Scripts:** `npm run erase-user -- --user <id> --email <address> [--ensaio]` and
  `npm run reconcile-stripe -- [--dias 7] [--aplicar]`; both need the production environment loaded and refuse to run
  against the test adapters. They run with `--experimental-transform-types` because the app's sources use TypeScript
  parameter properties.
- **Runbooks:** `../docs/runbooks/` (deploy and rollback, secret rotation, database restore, Stripe reconciliation,
  stuck queue, erasing an account, payment disputes, incident template).

## Where things live

| Path | What |
|---|---|
| `src/config/site.ts` | Single source of truth: company, contact, legal, locales, pricing, flags |
| `src/content/{en,pt}.ts` | All UI copy (a key-parity test keeps both locales identical in shape) |
| `src/content/legal/` | Legal documents rendered from `{{placeholders}}` at build time |
| `src/app/tokens.css` | Brand tokens, generated: never edit by hand |
| `src/lib/{core,data,db,storage,email,supabase}` | Foundation: problem+json, structured logger, the data contract (memory and SQL), storage and email adapters |
| `src/lib/{viewer,review}`, `src/lib/pdf-client` | The review of a sheet: pure viewer maths (transform, zoom, groups, paths, totals, undo, keys) and its browser controller, the review service/handlers, pdf.js in the browser |
| `src/lib/{auth,documents,scale,processing,events.ts}`, `src/emails` | Sign-in, projects/uploads/sheets, scale detection, the processing queue and executor, the server event dictionary, the sign-in email |
| `src/lib/map` | The quantity map: the arithmetic (`quantities.ts`, browser and server), the `.xlsx` (`workbook.ts`), the service, handlers and routes |
| `src/content/app/{auth,projects,review,map}.ts` | Copy of the signed-in area and of the Excel file (typed `Record<Locale, …>`; a test compares the keys) |
| `src/components/{app-shell,auth,projects,review,map}` | The signed-in header, the sign-in form, the project page (upload, thumbnails, scale), the review page (sheet, table, trust question), the map page (chapters, articles, measurements, export) |
| `src/lib/{account,ops,sample}` | The sample project, the data export and the erasure; error reports, alerts, the operator scripts' logic; the stored sample sheet |
| `src/lib/env.ts`, `src/instrumentation.ts` | Every variable validated with zod; production boot guard |
| `supabase/` | Migrations, seed, SQL test shim |
| `tests/{unit,contract,rls,pg,e2e}` | Vitest (unit, memory-vs-SQL contract, RLS), real-Postgres suite, Playwright (one e2e file per story from the first product slice on) |

## Product decisions that differ from the starter

- B2B only: `legal.sellsToConsumers` is `false`, so the online withdrawal function does not exist.
- Default locale is `pt`; `en` is the secondary locale.
- Company identity values only the founder knows are the exact token `[A PREENCHER PELO FUNDADOR]`;
  QA and launch fail while it is present.
- Dependencies are pinned to the exact versions in `package.json` (the starter's Next.js 16.4.0
  and zod 4.6.5 have published advisories; see `../docs/05-build.md`, section 8).

## Measurement engine (`src/lib/engine`)

A pure library from PDF bytes to measured, grouped geometry (S-02): `analyzeSheet(pdf, { pageNo, scaleRatio })`
returns the outcome (`ready`, `unsupported_raster`, `no_geometry`, `low_diversity`), the elements in columnar
typed arrays, the groups, and the metrics of the gate. `encodeGeometryPackage` / `decodeGeometryPackage` read and
write the geometry package v1 (layout in `src/lib/engine/package.ts`). Notes for whoever uses it:

- `pdfjs-dist` is pinned to **6.5.438** and kept in `serverExternalPackages` (`next.config.ts`); the worker is
  imported statically in `pdf.ts`. Server code imports the barrel `@/lib/engine`; browser code imports only
  `package`, `types`, `grouping`, `table` and `metrics` (a test checks they stay free of pdf.js and Node modules).
- The engine reads no environment variables: the executor passes `maxElements` (`PROCESSING_MAX_ELEMENTS`) and
  `lowDiversityShare` (`LOW_DIVERSITY_SHARE`).
- Synthetic fixtures only (`fixtures/`): real tender drawings never enter the repository.
