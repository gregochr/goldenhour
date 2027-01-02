# Dev setup, the no-Docker rule, test standards, UI review cadence, build ladder, solar-utils

> Moved verbatim from `CLAUDE.md` on 2026-10-22 to keep the always-loaded file small.
> Read the section you need; this file is not loaded automatically.

## Dev Setup

The backend builds and runs on **JDK 25** (`<java.version>25</java.version>`; CI and the images use Temurin 25) — point `JAVA_HOME` at one.

```bash
# Backend (H2, no Docker)
export ANTHROPIC_API_KEY=your-key
cd backend && ./mvnw spring-boot:run -Dspring-boot.run.profiles=local

# Frontend
cd frontend && npm run dev

# Trigger forecast run
curl -X POST http://localhost:8082/api/forecast/run

# Run all tests — ALWAYS with this exclusion; see the Docker note below
cd backend && ./mvnw clean verify -Dtest='!**/integration/**' -DfailIfNoSpecifiedTests=false

# Prompt regression tests (requires ANTHROPIC_API_KEY)
cd backend && ANTHROPIC_API_KEY=... ./mvnw test -Pprompt-regression
# The sky class alone: quick (1 run per fixture, every assertion hard) or eval (strict pass^k on gated fixtures)
cd backend && ANTHROPIC_API_KEY=... ./mvnw test -Pprompt-regression -Dtest=SkyRatingRegressionTest
cd backend && ANTHROPIC_API_KEY=... ./mvnw test -Pprompt-regression -Dtest=SkyRatingRegressionTest -Dsky.runs=8
# Model: -Dsky.model > SKY_MODEL > -Dregression.model > -Deval.model > REGRESSION_MODEL > EVAL_MODEL > SONNET_55
# (conflicting legacy settings fail fast; legacy SONNET still means Sonnet 4.6). One fixture: -Dsky.fixture=<substring>.
# Observed sky-rating days live in ONE registry (eval/SkyRatingEvalFixtures.ALL) shared with the weekly Sky-Rating
# Eval: SkyRatingRegressionTest runs all of them and, for a fixture with a RegressionBounds, also checks its fiery and
# golden bounds. Add a JSON + one registry line + the literal bounds in RegressionBoundsRegistryTest. Bounds are the
# owner's call only.

# Frontend tests
cd frontend && npm run test
```

### ⚠️ There is no Docker on this machine — and that is not going to change

**Do not tell anyone to start Docker Desktop, and do not spend a session looking for it.** This
guidance previously said "Docker must be running to run the backend test suite", which sent session
after session hunting a daemon that has never been installed here. What follows is the truth.

**Twenty-three** classes extend `IntegrationTestBase` (re-counted 2026-10-20 after the evening refresh's `EveningSunriseRefreshSeedMigrationTest`, the earlier count being 20 on 2026-10-17, with `grep -rl 'extends IntegrationTestBase' backend/src/test/java | wc -l`; `HttpIntegrationTestBase` is one of them and has subclasses of its own; Ask PhotoCast's three migration tests, `OutcomeRatingMigrationTest` and the login-registration series' five — `PasswordResetTokenMigrationTest`, `EmailClaimMigrationTest`, `CredentialsChangedAtMigrationTest`, `PostcodePromptDismissedMigrationTest` and `AccountDeletionIntegrationTest` — are among them) (`backend/src/test/java/.../integration/`) and start a
`postgres:17-alpine` Testcontainer with `spring.flyway.enabled=true`. There is no failsafe plugin
and no surefire exclusion, so they run in the ordinary `test` phase — meaning a bare `./mvnw test`
or `./mvnw clean verify` fails here with an opaque `Could not find a valid Docker environment`,
not a skip.

**So the local gate always carries the exclusion.** This is the normal command, not a workaround:

```bash
cd backend && ./mvnw clean verify --batch-mode --no-transfer-progress \
  -Dtest='!**/integration/**' -DfailIfNoSpecifiedTests=false >/tmp/v.log 2>&1; echo "exit: $?"
```

**⚠️ CI is the only place a migration is proven BEFORE it merges.** Be precise about this, because
the sloppy version of the claim is wrong: `application-dev.yml` and `application-prod.yml` both set
`spring.flyway.enabled: true` against Postgres, so **production runs every migration at startup** —
that is what migrations are for — and a `dev`-profile run against a real Postgres executes them too.

What is true is narrower, and is the part that matters when reviewing a PR:

- The **default local paths never run migrations at all.** `application-local.yml` sets
  `spring.flyway.enabled: false` (H2 + `ddl-auto: update`), and the default test profile does the
  same (H2 + `create-drop`). So the ordinary edit-compile-test loop cannot exercise one.
- The only **pre-merge** execution is `IntegrationTestBase`, which turns Flyway on against a
  Postgres 17 Testcontainer — and that needs Docker, which this machine does not have.
- CI's `Backend — Build, Test & Coverage` job runs `./mvnw clean verify` with **no exclusion** on a
  runner that does, so CI is where a migration is proven before merge.

If you do have a native Postgres to hand, running the `dev` profile is a genuine local verification
route — it just is not the default and does not exist on this machine.

Two consequences worth internalising, because they end the recurring conversation:

- **A migration PR is not "unverified" locally — it is *pending CI*.** Write the Testcontainers
  test, run the local gate above, open the PR, and read CI's Backend job before merging. Saying
  "I couldn't verify the migration" is only half the story; the other half is that nobody can,
  here, and CI already does.
- **Postgres-specific SQL cannot break local dev**, because local dev never runs migrations at all.
  Write the migration for Postgres and do not contort it for H2.

Running the app locally needs no Docker either (H2 file DB).

**Local H2 and V190's columns.** An existing local H2 file gains `app_user.verification_reminders_sent` and `final_reminder_sent_at` through `ddl-auto: update` (the entity's `columnDefinition` carries the `DEFAULT 0`). If it ever refuses, delete `backend/data/goldenhour.mv.db`. Local profiles never run Flyway, so the `pending_registration_sweep` scheduler row is absent locally and the job never fires there: exercise it with its tests.

**Local H2 and V193's column.** `app_user.dormancy_warning_sent_at` arrives in a local H2 file through `ddl-auto: update` (a nullable `TIMESTAMP`, no default needed). Likewise the `dormant_account_sweep` scheduler row (V193, seeded PAUSED) is absent locally, so the dormant-account sweep never fires there and "Run now" has no job to run: exercise it with `DormantAccountSweepJobTest` and the repository and purge tests. `photocast.dormancy.dry-run` defaults to true.

Default local credentials: `admin` / `golden2026`

H2 console: `http://localhost:8082/h2-console` (JDBC: `jdbc:h2:file:./data/goldenhour`, user: `sa`, pass: empty). Reset: delete `backend/data/goldenhour.mv.db` and `.lock.db`.

**Ask PhotoCast locally (no Docker, no spend).** `application-local.yml` commits `photocast.ask.enabled: true` and `stub: true`: `StubAskEngine` answers from the real tools with templated text, makes no Anthropic call and writes no cost row, so Ask appears and a local run costs nothing. ⚠️ **Turning `stub` off locally bills the real Anthropic key (about 1p a typed question) — never do it to "try the real thing"**; override it on the command line for one deliberate run. `seed-local-fixture` is `false` in the file and is a one-run override (`-Dspring-boot.run.arguments=--photocast.ask.seed-local-fixture=true`, best against a fresh file: `--spring.datasource.url=jdbc:h2:file:./data/ask-fixture;AUTO_SERVER=TRUE`, port 8083, add `--server.port=8093` if a parallel session holds it): under the `local` profile only (it refuses otherwise) it writes three `Fixture …` regions, 22 locations named `… (fixture)`, rated entries through `BriefingEvaluationService.mergeFromBatch`/`mergeWoodlandFromBatch` — the pipeline's own write path, never the table — and synthetic tide extremes into YOUR H2 file, then builds a briefing, which makes the gloss Claude calls with whatever `ANTHROPIC_API_KEY` is set (hence not a default; set a dummy key and a dead HTTPS proxy to be certain nothing leaves the machine). Then `POST /api/admin/ask/ready/precompute` (works on the stub), `npm run dev`, and the OWNER signs in — a session cannot. There is no BEST BET locally (a window's pick needs the region's Claude gloss headline and the fixture makes none), so the Ready `BEST_*` anchor can only be rehearsed by unit fixtures, and "pick 1 wears BEST BET" needs a real gloss. `AskLocalFixtureSeeder` lives under `backend/src/local/java`, compiled only by `-Plocal-dev` (so the recipe's `./mvnw -Plocal-dev spring-boot:run` must keep the profile; a run without it has no seeder bean, and neither it nor `LocalH2EnumWidener` is in the production jar or priced by any CI gate; their tests are under `backend/src/local-test/java`, run only with `-Plocal-dev`). `docs/engineering/ask-photocast-plan.md` §9 is the recipe, §11 the owner's browser checklist and §12 the production enable checklist.

**Local H2 clean-up beans (`backend/src/local/java`, `local` profile, H2 only, never fail startup).** Local runs never apply Flyway, so a migration that deletes rows never reaches `backend/data/`. `LocalH2EnumWidener` keeps old enum columns accepting new values; `LocalH2TermRunTypeCleanup` (sync-engine retirement Phase 3, the local twin of V196) deletes the retired `VERY_SHORT_TERM`/`SHORT_TERM`/`LONG_TERM` rows of `job_run` (and their `api_call_log` children) and `model_selection`, and every `prompt_test_result`/`prompt_test_run` row, and drops the orphaned `model_selection.extended_thinking` column (best-bet retirement R2b-1: an old file declares it `NOT NULL` with no default, so inserts would fail once the entity stopped mapping it), in `afterSingletonsInstantiated` so it runs before anything reads `job_run`. Their tests live in `backend/src/local-test/java` and run with `-Plocal-dev`. Name a new bean here when you add one.

---


## The colour guard (Fell F2c)

`frontend/src/test/controlsStandard.test.js` also fails on a raw colour. Exactly what it catches:

- **`colour-literal`**: in non-test `src` JS, a hex of 6 or 8 digits, or of 3 or 4 digits that contains a letter (`#fff`, `#1a2b`), or a colour function (`rgb()`, `rgba()`, `hsl()`, `hwb()`, `lab()`, `lch()`, `oklab()`, `oklch()`), in any string, template or JSX attribute; a digit-only 3 or 4 digit hex (`#000`, `#333`, `#1234`) only in a colour position: a colour attribute (`fill`, `stroke`, `color`, `stop-color`, `flood-color`, `lighting-color`), a style-object or options key naming a colour (`color`, `fillColor`, `background`, `border*`, `outline*`, `fill`, `stroke`, `*Shadow`), an assignment to a colour member (`ctx.fillStyle = ...`), `addColorStop`, or inside a Tailwind arbitrary value (`bg-[#000]`, `[color:#333]`); a CSS named colour (`white`, `red` ...) in those same positions, in `text-[red]`-style arbitrary values and in a `var(--x, red)` fallback. A `#123` in prose, an `href`, an id or a `title` is never a hit, and `none`, `transparent`, `currentColor`, `inherit` and `var(--color-*)` are allowed.
- In stylesheets, every hex outside the `@theme` and `@theme static` blocks counts (`#000` included), as does a colour function, a named colour in a colour property, a `var(--x, #fff)` fallback literal, a colour in an `@apply` arbitrary value, and a `--color-*` declaration outside a theme block.
- **`tw-palette-colour`**: a Tailwind default-palette utility (`text-gray-900`, `bg-red-500/10`, `bg-white`, with variants and opacity) in JS strings or after `@apply`.
- **Not caught** (the guard reads literals, not computed values): a colour built at run time (`` `#${hex}` ``, a lookup that returns a hex from data), a digit-only 3 or 4 digit hex outside the positions above (for instance a bare `'#000'` passed to a function), and a colour in a non-string form such as an RGB array (those belong in `utils/palette.js`).

Use a token (`text-ink`, `bg-danger/10`), `var(--color-*)` or `color-mix(in srgb, var(--color-x) N%, transparent)` (in a class, `color-mix(in_srgb,var(--color-x)_N%,transparent)`, never a space). In an SVG presentation attribute use a plain `var()` only; a `color-mix()` goes in `style={{ fill: ... }}`. JS that paints a canvas or Leaflet layer keeps its colours in `utils/palette.js`, named by role (the one whole-file exemption). Counted exceptions sit in `controlsStandard.allowlist.js` with a reason: the Met Office colours (`utils/warnings.js`), the heat-field alpha mask (`heatFieldKernel.js`) and the score-ramp stops (`scoreRamp.js`, `F3:`). Phase labels: `U<n>` or `F<n>` with an optional lowercase suffix (`F3a` ranks as F3, so an `F3:` entry fails at F3a); `compareToAllowlist` throws when `CURRENT_PHASE` is not a label. jsdom cannot resolve `var()` or `color-mix()`, so a computed-style test reads declaration text or substitutes resolved colours into the injected CSS. Role colours: errors and destructive actions use `danger` / `danger-2`; warnings use `caution`; `verdict-5` and `verdict-4` are the served-tier word colours (one token per tier, never a status); `verdict-5` also colours "Also good", a rise in the forecast and the better-window link (verdict-green-plan.md). Spec: `screen-spec.md` section 3, C8.

## Test Standards

Read the standards for the side you are working on before writing or modifying any test class.
They share a philosophy and almost no mechanics, so the wrong one is close to useless:

| Side | Document |
|---|---|
| Backend (Java, Mockito, JUnit) | `docs/engineering/test-improvement-standards.md` |
| Frontend (React, Vitest, Testing Library) | `docs/engineering/frontend-test-standards.md` |

**Suite sizes, measured 2026-10-06 at `29382830` (Ask PhotoCast through F5, before Phase Z) — re-measure rather than trust, the same way the
migrations table refuses to name its latest number:** backend **11,146** tests run with **1** skipped (`BatchSchemaIntegrationTest`) and the
CI-only integration classes excluded (`./mvnw clean verify --batch-mode --no-transfer-progress -Dtest='!**/integration/**'
-DfailIfNoSpecifiedTests=false`, read off the surefire summary line; `src/test/java/.../integration/` holds 103 more `@Test` methods that run
only in CI), frontend **8,398** Vitest tests in **331** files (`npx vitest run`). `AskPromptRegressionTest` is in neither figure (tagged
`prompt-regression`, excluded by default). A run well below these numbers has stopped early, not passed.

---

## The entry size limit

`npm run check:entry` (CI's frontend build job) fails when the gzip total of the files `index.html` references passes
its ceiling, JS and CSS separately; lazy chunks, AuthPages included, do not count. The numbers, with the date and the
sizes they were measured from, are in `frontend/scripts/entryBudget.mjs`, and every run prints the headroom. If it
fails, make the code lazy or smaller, or raise that number in the same PR and say why there. Lower it after a saving:
build from a clean `npm ci`, run the check, and set each ceiling to the printed bytes plus 3 KB (JS) or 1 KB (CSS).

## The E2E smoke gate (Playwright, a required check)

`E2E — Playwright smoke` (the `e2e` job in `.github/workflows/ci.yml`) is a **required, merge-blocking check**,
and because `deploy.yml` calls `ci.yml` it also blocks a tagged release. Plan and rationale:
`docs/engineering/engineering-gaps-plan.md`, Phases 2, 3a.1, 3a.2 and 3b (3c adds an advisory accessibility scan).

**What it is.** The real backend (local profile, a fresh H2 file **carrying a seeded fixture**, Ask on its stub, a dead
outbound proxy) and the built frontend, driven by Chromium through
`frontend/playwright.smoke.config.js`. The frontend is served in one of **two modes** (see "Two web modes" below): CI
runs it through the production `nginx.conf` in an `nginx:alpine` container; a local run defaults to `vite preview`. Specs live in `frontend/src/test/e2e/smoke/`; the shared fixture is `fixture.js`
(login, hygiene, the tile counter, the dialog-depth observer and the helpers that read the served forecast);
`sheet-helpers.js` holds the location-sheet assertions; `global-setup.js` writes the one-time bits of per-user
state (the admin's postcode prompt dismissal, and the Coming up "seen" mark for all three accounts). The older `src/test/e2e/forecast.spec.js` (run by
`playwright.config.js`, which ignores `smoke/`) is manual.

**The clock is pinned (one instant for the backend and every browser).** The fixture is dated from the backend's UK
"today" at boot, so a run that crossed UK midnight left it and the browser on different days (PR #2164's red run: seeded
at 23:58 UTC, the warning and Glance specs failed from 00:00). `frontend/src/test/e2e/smoke/pinned-clock.js` fixes one
instant per run, **12:00 UTC on the UK date the run began** (12:00 or 13:00 UK: far from UK midnight and from the 01:00 UTC
DST change), and every clock ticks on from it in real time. `playwright.smoke.config.js` sets `E2E_FIXED_INSTANT` and
`E2E_PIN_REAL_START_MS` in the main process (workers inherit them; an explicit `E2E_FIXED_INSTANT` wins, but keep it on the real UK date: a week-shifted pin fails the
calendar-dependent Coming up watch spec). The backend reads them through `E2ePinnedClock` (`backend/src/local`, `@Profile("local & !prod")`, a
`@Primary` `RewindAwareClock` over an offset system clock, only when `scripts/e2e-smoke-backend.sh` passes
`photocast.e2e.pinned-clock.*`; `AppConfig.clock()` and production are untouched). The browser reads it through
`page.clock.install` in the `context` fixture of `fixture.js` (timers stay real), and Node-side specs through
`pinnedNow()` / `pinnedUkToday()`. A spec must never read `new Date()` for "today"; use those. Raw `Instant.now()` calls
in the backend (JWT issue and expiry) still read the real clock, which is harmless.

**Rating steps use `stepIntoPastDay`, never `stepIntoPast`.** The window's "Past" pill flips 30 min after the earliest place's event but each place opens "How was it?" 30 min after its own, and the seeded places' real sunrise and sunset times spread over about 14 minutes; in that gap `stepIntoPast` lands on a window where the middle chip has no rating block. `stepIntoPastDay` steps to an earlier UK day, where every chip is ratable at any time of day.

**The `deploy-smoke` project (Phase 4)** is the last of the four projects (`smoke`, `roles-write`, `logout`, `deploy-smoke`; it depends on all three). Its one spec, `deploy-smoke.spec.js`, runs `scripts/post-deploy-smoke.sh` (the production post-deploy probe) against the seeded stack as `pro`, and against a tiny Node stub site (`deploy-smoke-stub.js`, a free port) that breaks one thing at a time, asserting the exit codes (0 pass, 1 release broken, 3 inconclusive, 4 misconfigured). It spawns the script **asynchronously** (a blocking spawn would stop the stub answering). It logs in as `pro` and logs out, which is account-wide, hence last. The shell-script tests (`scripts/test/*.test.sh`, CI job `Shell — script tests`) are described in `platform.md`, "Automatic rollback".

**The seeded fixture** (`E2eLocalFixtureSeeder` in `backend/src/local/java`, with its readiness bean
`e2eFixtureHealthIndicator`). It gives the Map and Plan journeys data with **no network call and no Claude call**: 3
regions of 6 places (Northumberland Coast with three coastal places, Lake District, Yorkshire Dales), rated for every
window from T-3 to T+4 (T-4 is left empty on purpose, so the window control reaches its floor), with a BEST pick.

- **Gating, in four independent ways.** `@Profile("local & !prod")`, `photocast.e2e.seed-fixture=true` (only
  `scripts/e2e-smoke-backend.sh` sets it), a runtime refusal unless the profile is `local` and the database is H2, and a
  refusal unless the `locations` table is empty. Every refusal throws and stops startup. Any other failure is logged at
  ERROR and leaves `e2eFixture` DOWN; the seeder never swallows it (unlike `AskLocalFixtureSeeder`).
- **It never runs a briefing build.** `BriefingService.refreshBriefing*` always fetches live weather and calls two Claude
  services. The seeder assembles the briefing from the same builder beans with synthetic weather. **The write order is
  load-bearing:** regions, places and tides; `forecast_evaluation`; `cached_evaluation` through `mergeFromBatch`; slots
  and days; `BriefingRegionEvaluationRollup.enrich` (persisting without it drops every pick, because the serve path nulls
  a gloss when the verdict changes); the stamped gloss and headline; the `daily_briefing_cache` row; `loadPersistedBriefing`;
  an almanac refresh; then the self-check (a BEST pick is served, the rows read back). Only then does it go UP.
- **Role users and sub-region enforcement (3a.2).** `E2eRoleUsers` (same gating, called only by the seeder, after the
  places are saved) inserts a `lite` (`LITE_USER`, `E2eLite#Pass1`) and a `pro` (`PRO_USER`, `E2ePro#Pass1`) beside the
  seeded admin (`admin` / `golden2026`), through the repository, mirroring `LocalAdminSeeder`: an encoded password,
  `enabled`, `createdAt`, and the insertable-but-`updatable = false` columns set on the builder (`passwordChangeRequired =
  false`, `postcodePromptDismissedAt`, so the postcode prompt never holds the app inert). Nothing else gates a first sign-in:
  terms are accepted at registration only. The script also passes `--photocast.sub-regions.enforce=true`, as production
  does, so `LitePickShaper` strips and marks `gated` the ratings outside a Lite reader's picks. The seeder writes one
  sub-region per region (`Northumberland Shore`, `Lakeland Fells`, `Dales Limestone`, each holding all six of its region's
  places, through `SubRegionMembershipService`) and gives `lite` picks for the first two, so it holds **some but not all**
  (Yorkshire Dales is gated). `lite` has picks, so its standing is `OPEN` (no grace stamp, no change lock) and the
  first-choice sign-in prompt, which shows only at `FIRST_CHOICE`, never appears. `pro` and `admin` are unrestricted. The
  self-check fails the seed unless both users exist with their roles and `lite` reads back exactly two of three picks.
- **The ratings are one pure function** (`E2eLocalFixtureSeeder.rating`): a region's base cycles 4, 3, 2 and rotates every
  window, and a place adds -1, +1 or 0 (zero over a region). So every place changes star between adjacent windows, and every
  window has a Worth it, a Maybe and a Stand-down region. Specs do not mirror it: they read the served `/api/forecast` as the
  **oracle** and compare against that.
- **Readiness waits for the seed.** Tomcat accepts requests before `ApplicationReadyEvent` listeners finish, so the script
  adds `e2eFixture` to the `container` health group (`--management.endpoint.health.group.container.include=db,ping,e2eFixture`)
  and sets `--management.endpoint.health.cache.time-to-live=0s` so a stale DOWN is never served. Only the smoke run changes
  the group.
- **Nothing leaves the machine.** The script starts the JVM behind a **dead proxy** (`-Dhttps.proxyHost=127.0.0.1
  -Dhttps.proxyPort=9`, and the http pair, with `http.nonProxyHosts=localhost|127.0.0.1`): every outbound call, Open-Meteo,
  NOAA and the Anthropic SDK's OkHttp client alike, fails at once with a refused connection. The external health probes read
  DOWN, so the status stream shows DEGRADED; no spec asserts on that banner, and it produces no console error. A CI step after
  the suite fails the job if `backend.log` contains `Daily briefing refresh started`, `Briefing weather fetch`,
  `Horizon cloud fetch` or `[ASK FIXTURE]`, **or if `[E2E FIXTURE] seeded` is absent** (so the check cannot pass on a log that
  never seeded).
- **The seeder's own gate.** `src/local` and `src/local-test` are outside the backend job (no JaCoCo, checkstyle or SpotBugs),
  so the E2E job runs `./mvnw -Plocal-dev test -Dtest='E2eLocalFixtureSeeder*,E2eRoleUsers*'` and `./mvnw -Plocal-dev generate-test-sources
  checkstyle:check`. ⚠️ The `generate-test-sources` is not optional: `-Plocal-dev` adds the two roots in that phase, and a bare
  `checkstyle:check` audits neither (it passes with a deliberate violation in `src/local`).
- **One Met Office warning (`E2eWarningFixture`).** The seeder's last collaborator inserts one real (non-simulated) Yellow
  rain warning, `E2E-FIXTURE-1`, through `WeatherWarningVersionRepository.save` (the poller's path), bumps
  `ServedBriefingEpoch`, and records one successful poll in `WarningPollStatus` (E2E only). It covers exactly the Lake
  District's six places (a square, no other region) and is valid for **one window only, T+1 sunset** (two hours either side
  of that day's six sunsets), so the Map shows its chip on that window and on no other, and the a11y scans of the first
  window never see it. The script sets `--photocast.warnings.api-key=e2e-fake-never-sent` (the feature is dormant and
  serves nothing without a key), a dead loopback `--photocast.warnings.base-url`, and `--photocast.warnings.poll-stale-minutes=1440`
  (nothing ever polls, so the feed must not go stale mid-suite). There is no scheduler row locally, so `scheduler.spec.js`
  still reads none. The seeder's self-check fails the seed unless `/api/warnings` serves exactly the two fixture warnings (the first over those six
  places), enabled and not stale. The wording is paraphrased from the real feed's shape, not copied.
  **A second warning, `E2E-FIXTURE-2` (WW2)**, gives the Where section something to show: an *updated* (version 2.00, with an
  update description) Amber wind warning over a square holding eleven places in all three regions (Yorkshire Dales six,
  Lake District three, Northumberland Coast two), with two Met Office areas (`NE`, `YH`), valid for **T+2 sunset only**, so the
  T+1 window still shows exactly one row and `map-glance.spec.js` is unchanged. The self-check now requires exactly these two
  warnings, the second updated, spanning at least two regions and naming two areas. The user guide's warning shots are taken
  from this stack.
- **Dates.** Everything is relative to the server's UK "today" at boot. A run that crosses a sunrise or sunset (about 0.2-0.4%
  of runs) makes the first window past, so **no spec uses the first window**, none asserts a fixed count, and every expected
  star comes from the served forecast, keyed by the window's `data-ev-id`.

**The specs** (all on the shared fixture, with the hygiene assertion and no sleeps):

| Spec | What it asserts |
|---|---|
| `screen.spec.js` | The one screen (one-screen-plan.md O3): no tab list and no Map button, and every device opens on This week; This week renders its heat cards, Further ahead its almanac list, and a card opens a Leaflet map view. The ☰ menu: the admin's has Operations, a Pro and a Lite reader's have no such row at all; Escape closes it with focus on its button. Operations opens from the menu, hides the screen, closes with "‹ PhotoCast" (focus back on ☰), Back steps out of a sub-view and then out of the view, an admin's `#manage/runs` link opens it on load, and a non-admin's is cleared without ever fetching the `ManageView` chunk. Rewritten from `tabs.spec.js`, which went with the tabs. |
| `phone.spec.js` | At 390 px there is no tab bar, This week is on screen, and the ☰ menu holds Settings and Sign out. |
| `map-phone-overflow.spec.js` | At 360, 375 and 390 (Chromium mobile emulation, not a real phone) the Map states (default, Best bet reason, Regions, Filters, windows, List, callout) keep every shown element inside the viewport and add no inner horizontal scroller or clipped overflow. It measures boxes, not `documentElement.scrollWidth` (the Map root and sheets clip). 320 is report-only (`M1_REPORT=1`, known debt); `M1_SHOTS=<dir>` saves screenshots. |
| `emailed-links.spec.js` | A reset link on `/reset` and an invitation on `/register`, each opened over the sign-in page: no reload, the fragment stripped, the right form shown. Nothing is submitted. |
| `map.spec.js` | Leaflet draws and tiles are requested (a counter, polled); every visible chip's star equals the served star for the active window; a chip opens the callout whose score agrees; the close button and Escape both close it. Chips are the visible ones **by role** and polled, after `data-placed="true"` on `map-labels` (the placement-settled signal, a one-line frontend seam). |
| `window-stepping.spec.js` | From the current window forward to the last (`›` disables, no wrap), back through today into the past (`wf-win-past` appears), the keyboard with the pill focused, then `‹` loading the two older days (T-3 with rows, T-4 empty) and stopping at the floor, where `‹` is disabled and the status line explains why. At each step the pill changes and every chip present in both windows changes star. A phone leg uses the peek sheet. |
| `drilldown-map.spec.js` | Chip, callout and region panel on the seeded scores, and the Escape order back out. Read the spec for the current list. |
| `drilldown-plan.spec.js` | A heat card opens the Map on that window (by click, by Enter from the card's one tab stop, and by the legend's overhang), with no dialog left open; a place from Find opens the map on its card with no dialog left open. Escape closes the sheet; the close button works. |
| `map-glance.spec.js` | The Glance-to-Map doors: a Plan card opens the Map on its window; Map to List to a row lands on the callout and Escape peels one layer; the Best bet reason opens and closes; and the warning chip on the T+1 sunset window (opened by its `data-ev-id`, never the first window) is a `map-warning-chip` button that opens and closes the full warning in a popover (`aria-expanded`, `aria-controls`, the attribution, no stale line), closes by the chip again and by one Escape. |
| `warning-chips.spec.js` | The Map's warning chips and the Met Office credit at 1280, 390 and 320 in both themes: no standing panel, the map clear under the chips, the popover inside the window, and the credit whole and on top in every state (peek sections, the place sheet, the docked panel); no chip and no credit on a window with no warning. |
| `roles.spec.js` | Read-only role gating, signed in as `lite` and `pro` (not the admin, so the sign-out hazard does not apply). Every non-admin: (no Operations menu row: `screen.spec.js`), and `GET /api/admin/scheduler/jobs` is 403 through `page.request` (the page's hygiene never sees it), with the admin's 200 as the control. LITE: Pro doors (`wf-heat-bestbets-upsell-*` on the Plan, `wf-scores-upsell-*` on a place card) open a worded popover with a Pro pill and no link; Ask is locked (`ask-field[data-locked]`, the Pro lens, the upsell) and no `/api/ask*` request is made; "How was it?" is locked (`pro-pill`, "Rating is part of Pro.", no write); chips outside the picks carry `data-gated`, the callout says "Outside your sub-regions" and the sheet shows `location-sheet-outside`; and the served `/api/forecast`, `/api/briefing/evaluate/scores` and `/api/briefing` carry no Red Sky/Golden Hour scores, no written why and no picks, with the gated places unrated, against PRO's full bodies as the contrast. PRO: none of the locks. |
| `roles-write.spec.js` | The Pro reader rates one past window (`outcome-rating-block`): the `PUT /api/outcome/ratings` is 200, the block reads rated, and the row reads back from `GET /api/outcome/ratings`. The only spec that writes shared state, so it is its own serial project, `roles-write` (`dependencies: ['smoke']`, `workers: 1`), before `logout`. |
| `nginx.spec.js` | The production nginx config, read FROM the mounted file (`E2E_NGINX_CONF`; each parse asserts it matched). **Skips unless `E2E_WEB=nginx`.** The document's CSP equals the config's `$csp` (the mode guard: a silent fall back to `vite preview` fails here); the seven `add_header ... always` names of `location /`, each once with the configured value, on the shell, a hashed asset and a deep link (`page.request` and `headersArray()`); caching (`no-cache` on the shell and a deep link, `public` and `immutable` plus a far `Expires` on assets); the SPA fallback (`try_files` only: the app has no client router); `/assets/missing.js` is a 404 that still carries the headers; the sha256 of the `<script nomodule>` body is in the CSP (Chromium skips that script before CSP, so a stale hash logs nothing); the first `/api/status/stream` event arrives within 8 s through the proxy (measured at about 20 ms; a buffering nginx would hold it to the 30 s heartbeat); no inline `<style>` on any tab or in the window sheet. Not covered: `worker-src` (service workers are blocked). |
| `large-text-width.spec.js` | At 320 px with text at 200% (the `--fs-*` tokens doubled, then every computed font size doubled, both through the CSSOM) the main screen has no sideways scroll, before or after enlarging, and the sky word stays inside its card: admin with the postcode prompt (also at 125% and 150%, at 320 and 360), Pro at home with the light popover closed and open (the popover wholly on screen) and with a saved plan's strip on This week, admin planning from a long-named place with and without its light times and with the drive and rating sheet open (also at 125% and 390), Lite with every Further ahead row opened (mocked almanac) and with the sheet open when away. An open popover or sheet must still be open after enlarging, and wholly on screen. At normal text the masthead row is still 51 px, and the ☰ menu catcher covers the screen and closes on a press far down (the masthead is a size container). In every enlarged state no card verdict or count is clipped and no Further ahead figure is drawn over its name or date; a further test writes the longest verdict words and count into the cards beside two mocked meteor showers (320 and 390), and another opens the admin's health panel, which must be on the screen with its last line reachable (320 and 390). |
| `ask.spec.js`, `scheduler.spec.js`, `auth.spec.js`, `logout.spec.js` | As in Phase 2. Ask asserts the box and its allowance only: nothing runs `AskReadyPrecompute`, so no Ready answers exist. |

The browser Back button closes the top dialog (`back-closes-dialogs-plan.md`; PR 2a wires Settings, the guide, the Ask sheet,
confirms, the aurora modals and the sub-region sheet), and `back.spec.js` tests it; see "Back (dialog history)" below.

**Two web modes** (`E2E_WEB`, read by `playwright.smoke.config.js`):

- **`preview`** (unset; the local default): `vite preview` on 4173, the API on 8083. No Docker needed.
- **`nginx`** (CI sets `E2E_WEB: nginx` and `E2E_API_PORT: '8082'`): `scripts/e2e-smoke-nginx.sh` runs `nginx:alpine` as
  `goldenhour-e2e-nginx` on the **host network** (`--network host`, no `-p`), with `frontend/dist` and the repo-root
  `nginx.conf` mounted **read-only and unedited**, exactly as `docker-compose.yml` mounts it, and
  `--add-host=goldenhour-backend:127.0.0.1` (honoured with host networking). nginx therefore listens on the host's
  **port 80** (`listen 80` in the config), so **in nginx mode the web port is 80**: `baseURL` is `http://127.0.0.1`, the
  backend's `--cors.extra-origins` is `http://127.0.0.1` (a browser omits the default port from `Origin`), and any other
  `E2E_WEB_PORT` is refused at once, in the config and in the script. The script also fails fast if port 80 is taken
  (it needs to be bindable by Docker, which runs as root on a CI runner).
  ⚠️ **Why host networking, so nobody switches back to `-p`:** `docker run` on the default bridge attaches a veth to
  `docker0` (carrier up, IPv6 link-local, DAD), and those interface changes land a moment AFTER the container answers,
  just after Playwright has launched Chromium. Chromium's NetworkChangeNotifier watches the host's interfaces over
  netlink and aborts in-flight requests on a change: `net::ERR_NETWORK_CHANGED` on `/registerSW.js` and `/assets/*.js`
  and a 30 s wait for the login form, on the first test of a run (2 of 5 jobs in the 3b proof). With host networking no
  interface is created or changed.
  Every journey is then also a CSP test (a blocked script or style logs a console error, which hygiene fails on), and
  `nginx.spec.js` asserts the headers, caching, fallback and SSE. **The backend must listen on 8082**, because the
  config's upstream is `goldenhour-backend:8082`: any other `E2E_API_PORT` is refused at once, in the config and in the
  script. A missing `frontend/dist` and an unreachable Docker daemon also fail fast with a message.
- **Lifecycle.** The script runs `docker run ... &` then `wait` (never `exec`) and a trap on EXIT, INT and TERM runs
  `docker rm -f`. The web server entry sets `gracefulShutdown` (SIGTERM, 10 s): Playwright otherwise SIGKILLs a webServer, the
  trap never runs and the container outlives the run. `reuseExistingServer` is **off** in nginx mode, even locally (a stale
  container would be reused silently). Ctrl-C (SIGINT) tears everything down cleanly (checked). ⚠️ A SIGTERM to the Playwright
  process itself (or SIGKILL) is not handled by Playwright for ANY web server: the backend JVM and the container are
  orphaned. The next run then stops at Playwright's own "http://127.0.0.1:80 is already used" check (4173 in preview mode), before the script runs
  (the script's own `docker rm -f` covers a container that exists but is not answering); the fix is
  `docker rm -f goldenhour-e2e-nginx` (and stopping the orphaned backend).
  nginx's access and error logs (stdout and stderr in this image) go to `frontend/test-results/e2e-logs/nginx.log`.
- **Locally with Docker:** `docker pull nginx:alpine`, build the jar and `npm run build` as below, then
  `cd frontend && E2E_WEB=nginx npm run test:e2e:smoke` (ports 8082 and 80 must be free; the cloud session's container can start
  `dockerd`, the owner's laptop has none and does not need it). CI pulls the image in its own step, so pull time is not
  charged to Playwright's 60 s server timeout.

**Chromium's apt packages in CI** (`.github/actions/chromium-deps`, used by the smoke job and `a11y.yml`;
`scripts/ci-chromium-deps.sh`): the `.deb` files are cached, keyed on the runner image version, the Playwright version
and the script, and a hit installs them with `dpkg` and fetches nothing. A miss runs `playwright install-deps` with apt
set to download only, 150 s per mirror (the runner's own, then `archive.ubuntu.com`, then `mirrors.edge.kernel.org`), and
installs from the files with the two `dpkg` calls apt itself makes (`--auto-deconfigure --unpack`, then
`--configure --pending`: the runner mostly upgrades, and `libasound2-data` breaks the older `libasound2t64` without it).
A cache that half installs is repaired with a bare `apt-get -f install` before the fresh download. All mirrors failing
fails the job. The package list is Playwright's own on both routes. Its
tests are `scripts/test/ci-chromium-deps.test.sh`.

**Run it locally** (JDK 25, as for any backend work; no `application.yml` needed; ports 8083 and 4173 free, or 8082 and 80 in nginx mode):

```bash
cd backend && ./mvnw -Plocal-dev -Dmaven.test.skip=true package     # the jar, with H2 and src/local/java
cd frontend && npm run build
cd frontend && ./node_modules/.bin/playwright install chromium       # once, after npm ci
cd frontend && npm run test:e2e:smoke
```

The ports are 8083 and 4173 (fixed in CI). ⚠️ Two checkouts running the suite on one machine collide on them, and because a local
run reuses whatever already answers there, each can silently drive (and later lose) the OTHER's servers: a run that fails
with `ERR_CONNECTION_REFUSED` halfway, or a backend that exits 143 under a later invocation, is that. `E2E_API_PORT` and
`E2E_WEB_PORT` move both (the config and the backend script read the same two), and a `--repeat-each` proof that chains
invocations should wait for the first one's backend to stop answering before starting the next.

Playwright starts both servers (`scripts/e2e-smoke-backend.sh` and `vite preview` or `scripts/e2e-smoke-nginx.sh`), whose logs go to
`frontend/test-results/e2e-logs/`. Locally an already-running server on those ports is reused, which is **not** a fresh
database; stop it first when a spec fails oddly. If the machine's preinstalled Chromium does not match the pinned
Playwright, `E2E_CHROMIUM_PATH=/path/to/chrome` points the run at it (local only; CI never sets it). `E2E_HYGIENE=record`
prints the hygiene findings below instead of failing on them, which is how to discover a new tab's errors.

**The rules** (each was put in the plan by an adversarial review):

- **Reliability is the requirement.** Chromium only, `@playwright/test` pinned exactly (also in the lockfile's root
  entry, or `npm ci` fails), `workers: 2`, `retries: 0`, traces `retain-on-failure`, `serviceWorkers: 'block'` (the PWA's
  worker would otherwise take over mid-test). No fixed sleeps: web-first assertions and `waitForResponse` only. No clock
  freezing in this phase.
- **No spend, by construction.** The job has no secrets, the backend script forces a fake `ANTHROPIC_API_KEY`, and the
  JVM runs behind a dead proxy (see the fixture above). The external health probes therefore read DOWN and show a DEGRADED
  banner, so **no spec asserts on the health banner**. Readiness is `/actuator/health/container` only (db, ping and
  `e2eFixture`), never the bare `/actuator/health`.
- **Third parties are fulfilled, never aborted** (an aborted request logs `net::ERR_FAILED` as a console error): ArcGIS
  tiles get a real 1x1 PNG and the Turnstile script gets a stub that verifies at once. Any other off-origin request is
  recorded and fails the test.
- **Hygiene on every test.** The fixture records console errors, `pageerror`s, responses of 400 or more from the app's
  own origin, and unexpected off-origin requests, and each test ends by asserting there were none apart from a named
  allow-list (`ALLOW_LIST` in `fixture.js`; each entry needs a reason and a follow-up). A test that provokes an error on
  purpose declares it with `hygiene.expect(...)`, scoped to that test.
- **The CORS gotcha.** The browser's `Origin` is the preview origin and the proxy passes it on. The backend allows
  `http://localhost:*` but not `127.0.0.1`, so the backend script adds `--cors.extra-origins=http://127.0.0.1:4173`; without
  it every browser POST, the login form's included, is a 403.
- **Logging in** posts to `/api/auth/login` through the preview origin (so the proxy is exercised) with the local admin
  `admin` / `golden2026`. `LocalAdminSeeder` makes it.
- **Sign-out runs alone, last.** `logout.spec.js` is its own Playwright project (`dependencies: ['smoke', 'roles-write']`,
  `workers: 1`): signing out bumps the admin's account-wide credentials version, so a parallel spec would get a 401 on its
  token. The role specs use `lite` and `pro`, so they carry no such hazard.
- **Opening the Map after the Plan tab used to leave it at zoom 16** (found by 3a.2; fixed in `HeatBoundsController`, see
  `map-tab.md` "A Map built inside a hidden tab"). `map-hidden-mount.spec.js` holds the Map chunk until after the Plan click
  and proves it; specs may visit the tabs in any order.
- **A re-rating answers with the PREVIOUS star** (a stale re-read in `OutcomeRatingService.rate`, found by 3a.2), so the
  "How was it?" block shows the old value until a reload. `roles-write.spec.js` asserts the block's value on a first rating
  only, and the stored row (through `GET`) on every rating.
- **Never fail the admin's sign-in on purpose.** Ten failed sign-ins lock an account out with a 429, which then
  rejects every other spec's login (found by `--repeat-each=20`). The failed-sign-in spec uses an unknown user.
- **The scheduler invariant.** The smoke database has no `scheduler_job_config` rows (they come from Flyway, which the
  local profile does not run), so no scheduled job registers. A spec asserts `GET /api/admin/scheduler/jobs` is empty, so a
  future seeder that adds rows fails loudly (the seeder never writes `scheduler_job_config` or `model_selection`).
  `photocast.ask.seed-local-fixture` stays off: it triggers a briefing build.
- **The Map tab appears late.** `AppMain.jsx` offers it only once a forecast (or a real aurora alert) exists, so the tab bar
  has three tabs for a moment after login. Every spec waits for the Map tab before reading the bar.
- **Ask** renders its box and the allowance line. A typed question returns 503 `TYPED_UNAVAILABLE` from the stub, which the
  dock renders gracefully but which is a console error, so the spec sends none.
- **Time budget:** the suite under 3 minutes on 2 workers; the job's `timeout-minutes` is 20 (it also runs the seeder's
  tests and the boot).
- **Reliability proof.** `--repeat-each` repeats only the projects it is asked for, and a project's dependencies run once, so
  the whole suite repeated is three invocations: `--project=smoke`, `--project=roles-write` and `--project=logout`, each with
  `--repeat-each=10`.

**After merge (owner):** "E2E — Playwright smoke" is added to the branch-protection required checks.

### The accessibility scan (advisory, Phase 3c)

`E2E — accessibility (advisory)` (`.github/workflows/a11y.yml`) runs `@axe-core/playwright` (pinned exactly) on the same seeded,
nginx-served stack as the smoke gate. ⚠️ It is **its own workflow, not a job in `ci.yml`**: `deploy.yml` calls `ci.yml` through
`workflow_call`, so a red advisory job there would block every release. It triggers on `pull_request` and pushes to `main`, with
`paths-ignore` for `**/*.md` and `docs/**` (nothing waits on it, so a skipped run is harmless), its own `concurrency` group and a
20 minute timeout. Config: `frontend/playwright.a11y.config.js`, which imports the smoke config and overrides only `testDir`,
`outputDir`, `reporter` and `projects` (`a11y-desktop` 1280x800 and `a11y-phone` Pixel 7, both with `reducedMotion: 'reduce'`, never
`bypassCSP`). The default `playwright.config.js` ignores `**/a11y/**`.

- **Run it:** build the jar and `npm run build` as above, then `cd frontend && E2E_WEB=nginx E2E_API_PORT=8082 npm run test:e2e:a11y`
  (needs Docker), or without `E2E_WEB` for `vite preview` on 8083. `npm run a11y:summary` prints the folded table
  (`scripts/a11y-summary.mjs`, also saved as `test-results/a11y/summary.md` and appended to `$GITHUB_STEP_SUMMARY` in CI).
- **What is scanned**, each as its own test per project: the sign-in page, Plan, Coming up, Map, Operations, Find with its Areas group, the area sheet,
  the place card (from Find, with its Bookmark toggle) and the Map callout (the peek sheet on a phone). Whole page, tags `wcag2a`,
  `wcag2aa`, `wcag21a`, `wcag21aa`, **no `disableRules` and no `exclude`**. A test fails only on `serious` or `critical`; each
  scan writes `test-results/a11y/<project>-<scan>.json` and attaches the full axe result. The records live beside
  `test-results/a11y-artifacts` (Playwright's outputDir, emptied at each start), never inside it.
- **Not covered:** the basemap tiles are a stubbed 1x1 PNG, so contrast of chips over real imagery is not tested; axe's `incomplete`
  results (what it could not decide, mostly contrast) are counted separately in the summary, never as failures.
- **Existing violations are fixed in their own PRs, never suppressed.** The job lands red; the owner makes it required once clean.
- ⚠️ **The advisory merge exception.** CLAUDE.md merges on "CI green". For this one job, by name (`E2E — accessibility
  (advisory)`), a red result never blocks a merge: the merge decision reads the **required** checks plus Codex, and the red job is
  reported in the PR summary. That includes the PR that adds the job. The exception ends when the owner adds it to branch
  protection.

### Maven in CI: wrapper, dependency cache and retry

`backend/.mvn/wrapper/maven-wrapper.properties` is `only-script`, so `mvnw` downloads the Maven distribution with a single
`wget`/`curl` and no retry. A transient `repo.maven.apache.org` failure used to fail a job in seconds with
`wget: Failed to fetch ...apache-maven-<v>-bin.zip`. Every workflow job that runs `./mvnw` therefore runs the composite
action `.github/actions/maven-wrapper` right after the JDK setup (and after checkout): it caches `~/.m2/wrapper` (key: hash
of `maven-wrapper.properties`) and warms the distribution with `./mvnw -v`, up to 3 attempts with a 10 s / 20 s backoff,
then fails with a clear `::error::`. A new workflow job that calls `./mvnw` must add the same step. `backend/Dockerfile`
uses Alpine's `apk` Maven, not the wrapper, so it is unaffected.

**No wrapper jar.** `only-script` needs none, and `mvnw` 3.4.0 runs `.mvn/wrapper/maven-wrapper.jar` as its installer if the
file exists, so a leftover older jar breaks `./mvnw` wherever Maven is not yet cached (CI's cache hides it). The jar is
git-ignored, and `scripts/test/maven-wrapper.test.sh` fails if one is tracked. An old checkout with an untracked copy
should delete it.

The dependency cache (`~/.m2/repository`) has one saver: `ci.yml`'s Backend job, which runs `actions/cache@v4` under
setup-java's own key shape (`setup-java-<OS>-<arch>-maven-<pom hash>`) with a prefix `restore-keys`, and saves only when
the job succeeded. E2E, a11y, codeql, pitest and real-api-smoke are restore-only (`actions/cache/restore@v4`, prefix-matching
on `setup-java-<OS>-` alone, because `runner.arch` renders `X64` while setup-java writes `x64`), because none of them runs
the full verify build and a cache they saved would be partial yet an exact hit for every later job on that pom. The reason: setup-java's `cache: maven` keys on the pom hash alone and never falls back, so every PR that
changed `backend/pom.xml` (every Dependabot bump) logged `maven cache is not found` and downloaded the whole tree cold in
several jobs at once; on PR #2059 Maven Central answered HTTP 429 through every retry and the E2E job died before any test.
`security-scan` still uses setup-java's own `cache: maven` on `main` (its cache input is tied to the NVD handling) and is
the one remaining saver of a non-Backend cache.

**The OWASP scan's NVD database** (`security-scan.yml`) is built from NVD's public data feeds (`-DnvdDatafeedUrl`, no API
key) and cached under `nvd-feeds-db-*`. Only `main` saves and prunes, and only when the download step (`update-only`)
succeeded, so everything under that prefix came from a completed download; a failed download leaves the last good copy.
The old `owasp-db-*` entries are never restored (one held a part-finished database that passed the size test) and are
pruned after the first new save. The 50 MB floor (`NVD_DB_MIN_BYTES`) only catches an empty copy, not a partial one.
A PR scans the cached copy without updating it, and downloads the feeds itself when there is none.
A local `./mvnw dependency-check:check` still uses the NVD API
(with `NVD_API_KEY` if set); pass the workflow's `-DnvdDatafeedUrl` to use the feeds.

The Backend job also warms the `local-dev` profile (`dependency:go-offline -Plocal-dev`, right after `clean verify`), because
the restore-only jobs build with `-Plocal-dev` and its `build-helper-maven-plugin` is not part of the plain verify build. The
2026-12-04 E2E failure proved it: the cache restored (a hit), then `build-helper-maven-plugin-3.8.0.pom` returned HTTP 429
three times and the job died. Any new profile a restore-only job builds with must be warmed in the Backend job the same way. Adding artifacts to the saved cache needs a key bump (the Backend key carries a
`-localdev-` segment for this), because an exact hit never re-saves; the restore-only jobs prefix-match and are unaffected.

Every real Maven command in CI runs through `scripts/mvn-retry.sh`: up to 3 attempts, waiting 60 s then 120 s, and only when
the failure is a transient repository transfer error (429/5xx/timeout/reset). A compile or test failure is never re-run.

### Prompt regression in CI (a label-triggered smoke, never required)

`Prompt regression (approval-gated)` (`.github/workflows/prompt-regression.yml`, Phase 5b) runs the real-Claude
`prompt-regression` classes on pull requests that change prompt or evaluation code, as a **smoke test once per PR** (below). It is **its own workflow**, never a job in
`ci.yml`, and **never a required check**: a skipped run is normal, and a red run is reported, never awaited, before a merge
(CLAUDE.md step 6 names its jobs, `Prompt regression — sky` and `Prompt regression — ask`). The workflow's name still says
"approval-gated" because it is the check name and `prompt-regression-workflow.test.sh` pins it; the gate itself is off (below).

⚠️ **CI does not cover production's sky model (owner rule, 2026-11-28, moved to Haiku 5.5 (thinking) on 2026-12-26; CLAUDE.md
step 6).** The sky job runs on `SKY_MODEL` (Sonnet 5.5), but production's Batch Near-Term and Batch Far-Term have both run on
Haiku 5.5 (thinking), `HAIKU_55_T`, since 2026-12-23. The rule was written when Far-Term ran on Haiku 4.5, which turns any cap in
text sent with every request into a general rule (`haiku-local-caps-plan.md` §1). #1967 put a FOGBOUND cap on the shared
schema; CI and the Sonnet ValleyMist run were green, and on Haiku 4.5 the `st-marys-7apr` clear sky fell from 3★ to 1★ on 8 of 8
runs until #1970 took the cap off. So a PR that changes the sky system prompt, `PromptBuilder`'s user message or
`buildOutputConfig()` asks, in a "Before merge (owner-run)" section of its body, for the owner's Haiku 5.5 (thinking) Sky-Rating Eval
(Operations → Sky Eval, 8 runs per fixture), and does not merge until the owner reports it: **at least 99% of ratings in band, and
no fixture worse than on `main`** (owner, 2026-12-27; it was every fixture in band). One eval is 88 ratings (11 fixtures × 8), so
all 88 in band passes outright. One miss is 87/88 (98.9%), which is under the bar: run the eval once more and pool the two, as
the model's own approval did, where 175/176 (99.4%) passes. Two or more misses fail. One stray rating does not on its own make
its fixture worse than on `main`. A single CI run on Haiku was considered and rejected: Haiku varies too much run to run for
one draw to decide anything.

- **The smoke (owner, 2026-11-27).** The paid jobs run only when the `run-prompt-regression` label is added to the PR (remove and
  re-add it to rerun); never on a push. The session adds the label once, as the last step before merge, when Codex is clean on
  the PR head (the same moment auto-merge is enabled), then reports the result and never awaits it. A PR smoke is the sky quick
  check (`SKY_RUNS=1`) plus `AskPromptRegressionTest`, about $0.25 a run from measured usage (sky 13 Sonnet calls, one Ask
  class). The full suites (every `Ask*RegressionTest`, the ValleyMist advisory step, and `sky_runs=8` if chosen) run from a
  manual `workflow_dispatch` with `scope=full` (the default for a manual run; `scope=smoke` gives the PR shape). This replaced
  full runs on every push, which exhausted the CI key's cap on 2026-11-27.
- **How it triggers.** `pull_request` (opened, synchronize, reopened, ready_for_review, labeled) and `workflow_dispatch`. A `changes` job
  (no secrets, no environment) takes a three-dot `git diff` against the merge base (`fetch-depth: 0`) and feeds it to
  `scripts/prompt-regression-paths.sh`, which prints `sky=` and `ask=`. The globs are written out in that script and pinned by
  `scripts/test/prompt-regression-paths.test.sh`; shared files (the Anthropic client, `PromptUtils`, `AppConfig`, `DayLabels` and
  so on) set both, and `backend/pom.xml` sets both only when its diff mentions `anthropic`, `prompt-regression` or `surefire`.
  Fork PRs and Dependabot never reach the paid jobs; for an SDK bump the owner runs the workflow manually. The job's `paid` output is
  true only on a manual run or when the added label is exactly `run-prompt-regression`; both paid jobs also require it.
- **What runs.** `sky`: `SkyRatingRegressionTest` and `SystemPromptTokenCountTest` with
  `SKY_MODEL=SONNET_55` and `SKY_RUNS` (1 on a PR; 1 or 8 by the dispatch input). On `scope=full` only, `ValleyMistPromptRegressionTest` runs in its own
  `continue-on-error` step and is reported, never failing, until the owner approves its assertions. That step passes
  `-Dregression.model="$SKY_MODEL"`, so it runs on the same model as the sky step (before 2026-11-27 it silently ran on the
  test's HAIKU default). `ask`: `AskPromptRegressionTest` in the smoke, `Ask*RegressionTest` on `scope=full`,
  with `-DforkCount=1`; any skipped Ask test is shown red in the summary, because a skipped paid test checked nothing.
  `PromptReplayHarnessTest` never runs. The step summary (`scripts/prompt-regression-summary.py`, read from the surefire
  `TEST-*.xml`) and the uploaded reports use `if: ${{ !cancelled() }}`, so a red test step still produces them.
- **No approval gate (owner's choice, 2026-11-27).** Both jobs run in the `prompt-regression` GitHub environment, which holds the
  key but has **no required reviewer**: a labelled PR runs the paid jobs at once (before the smoke change, on every open or push; observed on
  PR #1967 and on the `main` run before it: each job started about 3 s after it was queued). The original design (2026-11-08)
  had the owner as required reviewer, so nothing spent money without a click; to restore that, tick Required reviewers on the
  environment and update this section and CLAUDE.md step 6. The key is the environment secret
  `PROMPT_REGRESSION_ANTHROPIC_API_KEY`, a separate, spend-capped key (never the production or smoke key), and a run fails fast
  when it is empty; the spend cap is now the only cost limit. ⚠️ **Same-repository PRs only, and that is the security boundary.**
  A same-repository PR's head workflow, tests, pom plugins and Maven wrapper all run with the key, with no click in between;
  fork PRs and Dependabot never reach the paid jobs.
- **Owner's review checklist (B3, was the pre-approval checklist).** On a prompt-changing PR, read its diff of `.github/**`,
  `backend/pom.xml`, `.mvn/**`, `mvnw` and `backend/src/test/**` as part of reviewing it. Anything there that is not obviously about
  the prompt under test is a reason to look hard at what the paid run did with the key.
- **Costs** (estimates): sky quick (k=1) about 25 calls on Sonnet 5.5, roughly $0.10-0.30 and 5 minutes; sky eval (k=8, dispatch
  only) 80+ calls, roughly $1-2 and 20-40 minutes; ask about 145 asks on Haiku, roughly $1.50-3.60 and 30-50 minutes. A newer push
  to the same branch cancels a stale run (`concurrency` per job). The smoke costs one run per labelled PR.
- **Manual runs.** Actions, Prompt regression, Run workflow: choose `suite` (`sky`, `ask`, `both`), `sky_runs` (`1` or `8`) and `scope` (`smoke` or `full`, default `full`). They
  start at once, like PR runs.
- **Tests.** `scripts/test/prompt-regression-{paths,summary,workflow}.test.sh` run in `Shell — script tests`; the scripts are
  ShellChecked by `Shell — ShellCheck`. `actionlint` is not part of CI.

---

## Dialog history tests (`utils/dialogHistory.js`)

The store behind "Back closes the top dialog" (`docs/engineering/back-closes-dialogs-plan.md`) is tested against a
**fake Chromium history**, not jsdom. `src/test/fakeBrowserHistory.js` (`createFakeBrowser()`) models what jsdom does
not: every queued traversal runs, a push truncates the forward entries, an out-of-range `go` does nothing, a `go` is
relative to the entry the browser is on when it RUNS, `popstate` fires only when the test steps or flushes the queue,
and `userActivation` and `scrollRestoration` exist (with an ordered `log`). The store takes the fake through its seam:

```js
const b = createFakeBrowser();
__resetForTests({ history: b.history, win: b.win });   // enabled: false exercises the off switch
```

`__resetForTests()` (no arguments) puts the real globals back; call it in `afterEach`. Assert **spy calls**
(`go` called once with `-2`), never `popstate` counts. The timeout branch uses `vi.useFakeTimers()` and must call
`createFakeBrowser()`/`__resetForTests` again afterwards so the store's `setTimeout` is the faked one. `tick()` lets the
store's reconcile microtask run; in a React test wrap `tick()` and `b.flush()` in `act`.

**jsdom limits** (why the fake exists): two `history.back()` calls merge into one, a traversal followed by `pushState`
is dropped, and there is no `navigator.userActivation` and no `history.scrollRestoration`. Real jsdom is used only for
a few wiring tests. **Playwright limits**: `goBack` ignores Chromium's skippable-entry rule and always grants user
activation, so Chromium's own activation gate, skippable-entry behaviour and history-manipulation intervention cannot
be automated; they belong to the manual device pass in the plan (a release blocker). The first-run guard's
"before the first click" state IS covered in `smoke/back.spec.js`, by an init script that stubs `navigator.userActivation`
to report active only after a trusted click or key press (the stub never expires and cannot tell click from pointerdown;
the Vitest hook test covers that). Before any `goBack`/`goForward`/
reload, wait for the store to settle by polling `data-back-depth` on `<html>` (a number when idle, `busy` while a
traversal or reconcile is outstanding). In the smoke suite use `historySettled(page, depth)` from `fixture.js`; it matters most
right after a close, because the layer leaves the DOM before its entry is stepped off, and a reload or `goto` issued then
can be cancelled by that traversal (`net::ERR_ABORTED`).

### Back (dialog history), tests of the wired consumers

- **Vitest.** A wired consumer is tested with `src/test/backTestKit.js`: `installBackBrowser()` installs a fresh fake
  Chromium history behind the store's seam (`b.userBack()` / `b.back()` press Back and settle inside `act`;
  `uninstallBackBrowser()` in `afterEach`). Assert what the dialog DID (its `onClose` ran, it stayed open, the layer count
  and `committedDepth`), never real history counts. Suites: `backDialogsConfirm`, `backDialogsSettings`,
  `backDialogsGuide`, `backDialogsAsk`, plus cases added to `UserManagementView`, `LazyEntrySettings` and
  `AppSettingsRoutes` (the engine boots at `App` mount). A suite that fakes only `Date` (the Ask shell) cannot use
  `tick()`'s fake-timer branch: wait a real macrotask instead.
- **Playwright** (`smoke/back.spec.js`). Rules: (1) before every `goBack` / `goForward` / reload, poll `<html data-back-depth>`
  to the expected number (it reads `busy` while anything is outstanding); (2) take `navigation.currentEntry.index` before
  anything opens: after a x, Escape or Back it must return to that baseline with no `history.state.phLayer`, which is the
  "no dead press" property; (3) never click `confirm-dialog-confirm` (the Operations case would reset the shared admin);
  (4) the guide iframe is stubbed by `stubGuideFrame(page, hygiene)` in `fixture.js`: route-fulfilled plain pages that load the repo's REAL
  `landing/guide/guide.js` (served from the stubbed origin), so the real script reports the page and replaces the location on
  a guide link and the history on a `#section` link; the guide host is an expected off-origin request for that test only; (5) `bottom-sheet` is shared, so sheets are selected by `aria-label`; (6) an Operations
  panel is closed by Back only when the entry below it is also a `#manage/...` hash (a non-manage hash is ignored by
  `ManageView`), so the spec clicks the Users tab first; (7) opening Settings runs `selectTab`, which scrolls the page to the
  top and focus-return scrolls to the cog, so the scroll case uses the fixed Ask bar on a phone, scrolls the page WHILE the sheet is up and asserts that value survives
  each close (and `history.scrollRestoration` is `'auto'` again), which fails if the engine stops setting `'manual'`.

## UI Work — Review Cadence

**Every code commit that touches the UI gets an adversarial review before it lands, and the tests go
past "it renders".** Not a rubber stamp and not after the fact: the review runs against the working
tree, its surviving findings are fixed, and only then does the commit happen.

The order is: **build → tests → adversarial review of the diff → fix what survives → re-verify →
commit.**

**Why.** The UI is the product here — the forecasts only reach a user through it, and a pilot with a
handful of people gives very few chances at a first impression. Every review run on this redesign so
far has found real defects that a green test suite, clean lint and a successful build had all passed
over: Tailwind theme tokens silently pruned to the empty string, an escape hatch that disappeared on a
failed settings fetch, a plan citation that concealed a missing region ordering. Review-after-green is
where this project's defects actually live.

**Shape that works** (~15 agents): about six prosecutor lenses over the diff — runtime behaviour,
CSS/tokens, test quality, accessibility, project conventions, and what it makes harder for later
phases — then one refutation agent per charge, prompted to *refute*, defaulting to REFUTED without
citable evidence, then a synthesis pass. Report what was *not* examined as plainly as what was; a
charge that fell below a verification cut is not a finding.

**Verify in the browser rather than asserting — the local path works now, and it earns its keep.**
Run the backend with `./mvnw -Plocal-dev spring-boot:run -Dspring-boot.run.profiles=local` (port
**8083**, not the 8082 this file records elsewhere) and the frontend with `npm run dev`; sign in as
`admin` / `golden2026`. The first phase built with it (P4c) found three defects a green suite, a
clean lint and a successful build had all passed over — a theme token pruned to the empty string, a
12px baseline drift across a rail, and a label rendered twice — plus one that P4a's adversarial
review had explicitly **refuted**. Weigh a reviewer's confidence against a screenshot accordingly.

Where the browser cannot reach, say so rather than implying otherwise: a local DB with no evaluation
run has no ratings, so the rich states need a fixture. State which claims were seen and which were
tested.

⚠️ **Review agents must never write to the working tree.** A reviewer that probes by mutating source
— stripping a guard to see whether a test catches it, then tidying up with `git checkout --` — will
delete unstaged work it never knew was there. This has already happened once: a P0 reviewer's cleanup
destroyed uncommitted test improvements, unrecoverably, because they had never been staged. Tell
review agents to read only, and give anything that genuinely needs to mutate its own copy
(`isolation: 'worktree'` on the Agent/Workflow call). Commit or stash before starting a review that
runs mutations.

---


## The production build: propTypes and shared date formatters

`vite build` drops propTypes (React 19 ignores them) through `frontend/scripts/stripPropTypes.mjs` (`apply: 'build'`,
so `npm run dev` and Vitest keep them and tests may assert them). It removes top-level `X.propTypes = ...`
statements, the constants built from `PropTypes` that only those read (an exported one keeps its name with `undefined`)
and then the `prop-types` import. Removed text is overwritten with spaces, so lines, columns and sourcemaps are
unchanged. The build **fails** if surviving code reads `.propTypes`, or imports a blanked constant and still reads it:
do not use a shape as runtime data (give the data its own constant).

Dates on a reader's screen go through `utils/intlFormat.js` (`formatDate`, one memoised `Intl.DateTimeFormat` per
locale and option content), not `toLocale*String` with options, which builds a formatter on every call. Always pass
`timeZone`, and name the fields to print.

## Speeding Up the Dev Build Cycle

`./mvnw clean verify` runs Checkstyle → compile → test → JaCoCo → SpotBugs → repackage — ~6–7 min, and
**cannot run bare on this machine** — the `test` phase includes the 23 `IntegrationTestBase`
Testcontainers classes and there is no local Docker. Always pass `-Dtest='!**/integration/**'`.
Use targeted commands instead:
(SpotBugs runs in its own forked JVM with `maxHeap` 1024 MB, set in `backend/pom.xml`: at the plugin's
default of 512 MB it ran out of heap writing its report, in CI and locally.)

```bash
# Compile only — catches import/signature errors in seconds        [no Docker]
cd backend && ./mvnw compile -q

# Run a single test class — fastest inner loop   [no Docker, unless it extends IntegrationTestBase]
cd backend && ./mvnw test -pl . -Dtest=AuroraStateCacheTest -q

# Run all aurora-related tests only                                [no Docker]
cd backend && ./mvnw test -Dtest="Aurora*,ClaudeAuroraInterpreter*" -q

# Skip Checkstyle + SpotBugs (still runs all tests + JaCoCo)
cd backend && ./mvnw verify -Dcheckstyle.skip=true -Dspotbugs.skip=true \
  -Dtest='!**/integration/**' -DfailIfNoSpecifiedTests=false -q

# Full verify but skip clean (shaves ~30s)
cd backend && ./mvnw verify -Dtest='!**/integration/**' -DfailIfNoSpecifiedTests=false -q
```

**Checkstyle pre-flight before full verify** — run Checkstyle alone first; it fails fast (~15s) and catches line-length / unused-import violations before wasting 6 min:

```bash
cd backend && ./mvnw checkstyle:check -q
```

⚠️ **Gate on Maven's exit code, never on a grep of its output.** With `-q`, Checkstyle's violation lines are suppressed, so `| grep -E "ERROR"` finds nothing and looks clean. Worse, `$?` after a pipeline is the status of **grep**, not Maven — it is almost always `0`. That combination reported a green build twice on 2026-07-25 while Maven was in fact returning `1`, hiding both a Checkstyle violation and a genuinely failing test until CI caught them. Redirect to a file and echo the exit code as its own statement:

```bash
cd backend && ./mvnw checkstyle:check >/tmp/cs.log 2>&1; echo "exit: $?"
```

**Reproducing CI's `Backend — Build, Test & Coverage` locally** — a plain `./mvnw clean verify` cannot do this. The classes under `src/test/java/.../integration/` need Testcontainers, which needs Docker, which this machine does not have; surefire aborts on them and the build **never reaches `jacoco:check` or `spotbugs:check`** — so the two gates most likely to fail CI are exactly the two a local `verify` silently skips. Exclude them and the build gets there (⚠️ this also means the integration classes, and therefore every Flyway migration, are proven **only in CI** — read the Backend job on the PR):

```bash
cd backend && ./mvnw clean verify --batch-mode --no-transfer-progress \
  -Dtest='!**/integration/**' -DfailIfNoSpecifiedTests=false >/tmp/v.log 2>&1; echo "exit: $?"
grep -E "BUILD (SUCCESS|FAILURE)|Rule violated|Tests run: [0-9]+, Fail" /tmp/v.log | tail -6
```

Exit `0` is the gate; the grep is only for reading the detail. Use the `!**/integration/**` path glob rather than a list of class names — a name list rots (`HttpIntegrationTestBaseProbeTest` ends in `ProbeTest` and slips past `!*IntegrationTest`), and `-Dtest='!com.gregochr.goldenhour.integration.*'` does not work at all, as surefire ignores that form. JaCoCo coverage is then computed without those tests, i.e. slightly pessimistic — if it passes locally it passes on CI. **JaCoCo holds every class to 95% of lines and 90% of branches on its own**, plus a bundle floor (99.3% lines, 95.8% branches, measured 2026-11-05 without the integration tests, rounded down). The seven classes that carry an unreachable branch have their own `<rule>` in `backend/pom.xml`, each at its measured figure with the reason in an XML comment; they are excluded from the default rule and nothing is excluded from checking. A new class arrives with its tests, which bites small new records: cover the defensive null branches with real assertions rather than deleting the guards. Never lower the default to fit a class; add an override only for a branch that truly cannot be reached, with the reason, and raise an override when its class improves.

**Backend changed-lines check.** On `pull_request` runs the backend job also runs `diff-cover` (pinned `10.0.0`) over `backend/target/site/jacoco/jacoco.xml` against the PR's base branch and fails when under 90% of the lines the PR adds or changes under `backend/src/main` are covered; it needs `fetch-depth: 0` on the checkout and a `git fetch` of the base ref, like the frontend step. JaCoCo's `sourcefile` paths are package-relative (`com/gregochr/.../Foo.java`), so `--src-roots backend/src/main/java` is required to map them onto the diff's `backend/src/main/java/...` paths, and it must run from the repo root. ⚠️ Without `--src-roots` nothing matches, diff-cover prints "No lines with coverage information in this diff" and exits 0 (proved locally), so a green run on a PR that changes `src/main` must show real percentages in the job summary. Tests, resources and a PR with no `src/main` change are absent from the report and pass. Line coverage only. Locally, after the `verify` command above (the per-class gate may fail it; the XML is written at the `test` phase either way): `pip install diff-cover==10.0.0` then, from the repo root, `diff-cover backend/target/site/jacoco/jacoco.xml --src-roots backend/src/main/java --compare-branch=origin/main --fail-under=90`. The diff covers committed, staged and unstaged changes.

### The build lock: one heavy build at a time per machine

Several agents build in worktrees of this repository on one box, and parallel full builds can bring it down.
`scripts/with-build-lock.py CMD [ARGS...]` (Python 3.9 or later, standard library only) runs `CMD` while holding an
`flock` on `~/.cache/goldenhour/build.lock` (directory override: `GOLDENHOUR_BUILD_LOCK_DIR`), so every session and
worktree of one user on one machine queues for the same lock. It is a convention, not an enforcement: a command run
without the prefix ignores it.

**Wrap the heavy commands only:** `clean verify`, `npm run test:coverage`, the E2E smoke and the `-Plocal-dev`
package. Not `compile`, a single test class, Checkstyle, lint, `dup` or `npm run build`. CI workflows and
`release.sh` do not use it.

```bash
# from backend/
python3 -I ../scripts/with-build-lock.py ./mvnw clean verify --batch-mode --no-transfer-progress \
  -Dtest='!**/integration/**' -DfailIfNoSpecifiedTests=false >/tmp/v.log 2>&1; echo "exit: $?"
python3 -I ../scripts/with-build-lock.py ./mvnw -Plocal-dev -Dmaven.test.skip=true package >/tmp/p.log 2>&1; echo "exit: $?"

# from frontend/
python3 -I ../scripts/with-build-lock.py npm run test:coverage
python3 -I ../scripts/with-build-lock.py npm run test:e2e:smoke
```

**Exit 75 means "not run, the machine is busy": retry in a new call.** It is neither a pass nor a fail, so never
report it as either. The last line the wrapper writes to stderr says so; with output redirected, that line is at the
end of the log. Any other exit status is the command's own (128+n if signal n killed it; 126 or 127 if it could not
be started).

**Waiting.** A busy wrapper says at once who holds the lock (pid, start time, directory, command), repeats that
every 60 s, and prints the time waited when it gets the lock. It gives up after `--max-wait` seconds (default 90,
`0` = try once), which leaves most of a 600 s foreground command limit for the build itself. To queue for longer,
run the call in the background and say how long:

```bash
python3 -I ../scripts/with-build-lock.py --max-wait 3600 ./mvnw clean verify ...   # with run_in_background
```

This is the exception to "run Maven in the foreground": use it when the machine stays busy across retries.

**Behaviour and limits.**

- The kernel frees an `flock` when its holders die, so there is no stale lock to delete. Deleting the lock file
  while a build holds it lets a second build start.
- The command inherits the lock: if the wrapper is `SIGKILL`ed, the orphaned build keeps holding it until it ends.
  Once the command itself exits, the wrapper unlocks, so a daemon it left behind does not keep the lock, and any
  work such a process still does is not covered.
- A wrapped command that calls the wrapper again runs straight through (`GOLDENHOUR_BUILD_LOCK_HELD=1`). A
  long-lived process started from a wrapped command inherits that variable and so skips the lock.
- It fails open: if the lock file cannot be created or locked (read-only home, sandbox, a filesystem without
  locks) it warns and runs the command unlocked.
- Users with different home directories, containers and other machines do not share a lock.
- SIGTERM, SIGINT and SIGHUP are forwarded to the direct child, which shares the wrapper's process group, so a
  signal sent to the whole group (Ctrl-C) reaches the child twice.
- Tested on Linux only (`scripts/test/with-build-lock.test.sh`, in CI's "Shell — script tests" job); it has not
  been run on macOS.

### Code-metrics budget (Checkstyle)

Plan: `docs/engineering/code-quality-plan.md` §2.2 to §2.3 and §6. `backend/checkstyle.xml` stays the hard gate. A second config, `backend/checkstyle-metrics.xml`, counts size and complexity debt in `src/main` as **warnings**: `MethodLength` 60 (blank lines not counted), `CyclomaticComplexity` 12 (a `switch` counts as one decision), `ClassFanOutComplexity` 25 (annotations and `java.*` types left out), `NPathComplexity` 200, and `ParameterNumber` 7 on **methods only** (counted on constructors it is about 200, nearly all DTOs and records). The sixth limit, file length 500, counts **code lines only** and is applied by `checkstyle_budget.py`, not Checkstyle. There are no suppression filters, so `@SuppressWarnings("checkstyle:...")` and `CHECKSTYLE:OFF` do nothing.

- **Code lines.** A line counts when it holds anything but white space and comments. A line with code and a comment counts; blank lines do not, including inside a text block; a text block's other lines do.
- ⚠️ **The fan-out exclusions** (the XML comment has the detail). `excludedPackages` matches one exact package through the import; `excludedClasses` matches the bare name, so it would hide a project type of that name too (a shell test fails on one). A new annotation from a package that also holds real types is counted until its name is added. The `@Lazy`, `@Query` and `@JsonValue` annotations stay counted because a type of that name exists. A nested JDK type written through its outer class (`HttpClient.Builder`, `Thread.State`) is still counted too; `Map.Entry` is excluded by name.
- **Where it runs.** The `metrics` execution of `maven-checkstyle-plugin` in `backend/pom.xml`, bound to `validate` beside the hard gate's `validate` execution, writes `backend/target/checkstyle-metrics.xml` and never fails the build. Its own `<configuration>` overrides everything the plugin-level block would leak in (the hard gate's `failsOnError=true`, console output, config, suppressions and cache file); the XML comment in the pom says why for each key. ⚠️ `-Dcheckstyle.*` properties do **not** override explicit pom values (a scratch run with `-Dcheckstyle.config.location` silently ran the hard gate). To reproduce it alone: `cd backend && ./mvnw checkstyle:check@metrics` (about 12 s, JDK 21 is enough, no compile). `./mvnw checkstyle:check` with no id runs the hard gate only; `./mvnw validate` runs both.
- **The three files.** `backend/checkstyle-metrics-budget.json` holds how **many** findings each file has per limit (`{"<path from src/main/java/>": {"<Check>": n}}`, sorted). `backend/checkstyle-metrics-sizes.json` holds how **big** each of those is (`{"<path>": {"<Check>": [value, ...]}}`), because a count stays the same when a 600-line file becomes 3,000. `backend/checkstyle-metrics-exemptions.json` names the findings that are kept for good: `file`, `limit`, `ceiling`, `reason`, `findings` (how many, default 1) and, where a later clean-up will lower it, `lowerIn` (that batch). Exempt findings are in neither of the other two. ⚠️ A new exemption, or a higher ceiling, needs the owner; the script never writes that file.
- **Room to grow.** File length, method length and fan-out may reach **10% above their recorded size** (`value * 10 <= record * 11`), so one more line does not fail a build. Path count, branch count and parameters may not grow at all. A recorded size never rises, so the room is given once. An exemption's ceiling already includes its room.
- **`check`** (`python3 -I scripts/quality/checkstyle_budget.py check`, from the repo root) exits 1 on: a count **over** its budget (a pair not in the budget has budget 0), a budget row the code **no longer reaches**, a value past what its record allows or with no record, an exempt value over its ceiling, an exemption that matches fewer findings than it says, or an exemption with no reason (exit 2, as for any malformed file). A value below its record only prints a note. CI runs it in the Backend job after `verify`, with `if: always()`, so a JaCoCo or SpotBugs failure does not hide it.
- **`write`** (`... checkstyle_budget.py write`, after `./mvnw checkstyle:check@metrics`) rewrites the budget and the sizes. A record stays or falls: growth inside the allowance keeps the old record, and a finding that moved to another file inherits the record it came from. It **refuses** (exit 1) when the sum would exceed the current budget's, when a value is past what its record allows, or when the sizes file is missing while the budget is not empty. ⚠️ It also refuses a legitimate split that leaves two files over 500 (one finding becomes two): get both halves under the limit, or take the split to the owner.
- **After merging `main` into an older branch**, do not merge the JSON by hand: take `main`'s copy of the three files (`git show origin/main:backend/<file> > backend/<file>`), run `./mvnw checkstyle:check@metrics`, then `write`. An exemption whose finding is gone is reported as stale and deleted by hand.
- **Rises against the base branch.** On pull requests CI copies the base's exemptions and sizes to `backend/target/metrics-base/` and runs `checkstyle_budget.py compare`, which prints one `::warning::` for each new exemption and each raised `findings`, ceiling or size, and never fails: a person decides. ⚠️ A new exemption for new debt, and the room freed when an old finding is exempted (the budget then has space for a new one), are caught by that warning and by review only.
- **The sum ratchet.** On pull requests the Backend job also runs `scripts/quality/ratchet_sum.py --base <base branch's copy> --head backend/checkstyle-metrics-budget.json` and fails when the head's sum is higher, so hand-editing the JSON upward does not pass. A base without the file (the PR that added it) passes. The same script reads the frontend's ESLint suppressions file.
- **Tests.** `scripts/test/checkstyle-budget.test.sh` and `scripts/test/ratchet-sum.test.sh`, run by `Shell — script tests`.
- **Hotspots.** `python3 -I scripts/quality/hotspots.py 2026-06-01` prints churn × lines for backend and frontend; run it from the repo root after `git fetch origin`.

**Frontend CI jobs.** `frontend-tests` runs Vitest as two shards on two runners (`npm run test:shard -- --shard=N/2`, thresholds off, blob and JSON reports uploaded for one day). `frontend-checks` runs lint, jscpd, the suppressions ratchet, the audit, the build and the nginx checks beside them. `frontend` ("Frontend — Lint, Test & Build", the required check) runs `always()` and fails unless changes, both shards and the checks succeeded (docs-only: it passes and the other two are skipped); it then runs `scripts/check-shard-reports.mjs` (every shard's report present, each ran a test), `npm run test:merge` (the floors below, on the merged coverage) and diff-cover. A failing test is named in its shard's log. "Re-run failed jobs" keeps the passing shard's report for a day; after that, re-run all jobs. Locally, `npm run test:coverage` still runs everything in one go. CI installs with `npm ci --ignore-scripts`, so dependencies' install scripts never run there.

**Frontend coverage floor.** CI applies the floor to the merged shards; locally it is `npm run test:coverage` (`vitest run --coverage`, v8 provider via `@vitest/coverage-v8`, pinned to the exact vitest version). The floor is `test.coverage.thresholds` in `frontend/vite.config.js`: global lines / statements / functions / branches, the figure measured on 2026-11-04 rounded down to a whole percent (99 / 98 / 98 / 95; raised three times: 97 / 96 / 96 / 93 → 98 / 97 / 97 / 93 by tests for the API wrappers and the simulation UIs → 99 / 98 / 98 / 94 by tests for the auth context, hooks, utils and remaining API wrappers → 99 / 98 / 98 / 95 by the per-file branch tests below). `include` is `src/**/*.{js,jsx}` so untested files count as 0%. **Per-file floor:** every file in `src/**` must also reach **95% lines and 90% branches on its own**, enforced by a glob entry with `perFile` in the same `thresholds` block (the run fails naming the file), so a new file must arrive with its tests. Vitest applies a top-level `perFile` to every file and a glob entry cannot relax it, so the glob excludes by name the two files whose remaining branches truly cannot be reached, and each has its own entry with its measured figure (they still cannot fall further): `TurnstileWidget.jsx` (81% branches: the `typeof document` SSR guard, a null container ref, and a re-render over an existing widget id that the once-only effect can never hold, and the `!cancelled` re-checks after the cleanup has cleared the poll) and `runs/StartRunScope.jsx` (87%: the `if (allRef.current)` null arm in an effect, since React sets the ref first). A guard that protects real behaviour (a double submit, a race, a stale response) is never an exception: it gets a test (`FixedDelayEditor`'s double-click guard is tested with two native clicks in one `act`). Do not add a file to that list to dodge writing a test. **Changed-lines check.** On `pull_request` runs CI also runs `diff-cover` (pinned `10.0.0`, installed with pip) over `coverage/lcov.info` against the PR's base branch and fails when under 90% of the lines the PR adds or changes under `frontend/src` are covered, so a PR cannot hide untested code inside a high global total. Only files present in lcov count (the `include`/`exclude` above), so tests, `src/test/**` and `src/main.jsx` are ignored; a PR with no covered source changes reports "No lines with coverage information in this diff" and passes. It gates line coverage only: diff-cover reads `BRDA` but cannot gate branches separately. Locally, after `npm run test:coverage`: `pip install diff-cover==10.0.0` then, from the repo root, `sed 's#^SF:#SF:frontend/#' frontend/coverage/lcov.info > /tmp/lcov-root.info && diff-cover /tmp/lcov-root.info --compare-branch=origin/main --fail-under=90` (the `SF:` rewrite is needed: lcov paths are relative to `frontend/`, diff-cover resolves them against the repo root, and without it nothing matches and the check passes vacuously). **Ratchet rule: raise the numbers when coverage rises; never lower them without the owner's say-so.** `npm test` stays the plain, no-coverage run. Output goes to the ignored `frontend/coverage/`.

**Don't use background Bash tasks for long Maven builds** — the background task output files are unreliable (often 0 bytes until the process finishes writing). Always run `./mvnw` in the foreground with an explicit `timeout` parameter so results come back immediately.

**Frontend tests are fast — run them separately:**

```bash
cd frontend && npm run test -- --reporter=dot   # ~8-10 min for the full suite (15.6k tests); coverage overhead was within run-to-run noise in one local measurement
```

⚠️ **`npm run test` is NOT the frontend CI check.** That check is lint, jscpd duplication ceiling (`npm run dup`), Vitest with the coverage floor, **`npm audit
--audit-level=high`** and build, and the audit step is the one nothing local runs. It blocks on a
*transitive* advisory nobody in this repo introduced, so the PR goes red on a change that touches no
dependency file — which is exactly how P11 lost a CI round. Run all five before pushing:

```bash
cd frontend && npm run lint && npm run dup && npm run test:coverage && npm audit --audit-level=high && npm run build
```

And when `npm audit` does fire, prefer a **surgical lockfile edit** to `npm audit fix`. The fix
command also rewrites lockfile metadata to whatever the local npm emits — on npm 11 / Node 25 it
strips the `libc` field from every optional platform-specific rollup binary, 72 lines of it, and CI
runs Node 22 whose npm does not write that field. `libc` is what disambiguates the glibc and musl
builds of a native dependency, so a security patch would be carrying a change that could alter which
binary the Linux runner installs. Edit the three lines (version, resolved, integrity — take the
integrity from `https://registry.npmjs.org/<pkg>/<version>`), then prove it the way CI will:
`rm -rf node_modules && npm ci` must exit 0, report 0 vulnerabilities, and leave the lockfile
unchanged. ⚠️ **Check `package.json`'s `overrides` first**: `brace-expansion` is pinned there
to one exact version so every `minimatch` shares a node, and twice now (#421, and the v2.22.2
release failure) the pin was itself the newly-vulnerable version — with the pin unbumped, the
three-line lockfile edit leaves `npm ci` refusing the tree (`Missing: brace-expansion@<old>`, once
per `minimatch`), and an audit run over an EMPTY `node_modules` then reports 0 vulnerabilities,
which is not evidence of anything.

⚠️ **Temporary audit allowlist (`scripts/npm-audit-allowlist.txt`).** CI runs `scripts/npm-audit.sh frontend high`,
not bare `npm audit`. When an advisory has no patched release (nothing to pin), the owner can approve a
narrow exception: one line, `GHSA-id | expires YYYY-MM-DD | reason`. When the audit fails with a finding (never
a transport error, which still retries and then fails), the script re-reads the report as JSON and passes only if
every vulnerability at or above the level, direct or transitive, is explained solely by live allowlisted
advisory ids (a dependent that merely lists the package by name is explained only if everything it points at
is). Any other advisory still fails, and a pass prints a `::warning::` naming each tolerated advisory and its
expiry. An entry past its expiry date is ignored and prints an `::error::`, so the gate goes red again: fix the
dependency or have the owner renew the line. Never add an entry without the owner's explicit approval; the
logic lives in `scripts/npm-audit-allowlist.js`, tested by `scripts/test/npm-audit.test.sh`. First entry:
GHSA-fc5q-39xc-vjpf (picomatch ReDoS, build-time tooling only), expires 2026-12-17.

### Size and complexity rules (ESLint) and the suppressions ratchet

Six rules run at `error` in `frontend/eslint.config.js` over `src`: `complexity` 15, `max-lines` 500, `max-lines-per-function` 80
(both skip blanks and comments), `max-statements` 40, `max-depth` 4, `max-params` 5. In `src/test/**` the three length rules are
off (a `describe` is one long function by design). They are `error` because ESLint's bulk suppressions count only severity-2
messages. The debt that existed on 2026-12-04 is the baseline `frontend/eslint-suppressions.json` (`{file: {rule: {count}}}`,
generated once with `--suppress-all`); the rules are in `docs/engineering/code-quality-plan.md` and the short rulebook is
`frontend/eslint-suppressions.README.md`.

- A violation beyond a file's count fails `npm run lint`, and ESLint then reports **every** violation of that file and rule, not only the new one.
- A suppression that is no longer needed fails lint with exit 2: run `npx eslint src --prune-suppressions` and commit the smaller file. Every cleanup PR does this.
- A **moved** violation is re-homed: prune, then `npx eslint src --suppress-rule <rule>`; the sum stays equal. `--suppress-all` is never run again.
- **The sum ratchet.** CI's PR-only step `Lint suppressions never rise` runs `scripts/quality/ratchet_sum.py` over the base branch's copy of the file and the PR's; the sum of the `count` fields may not rise. A missing base file passes.
- **No inline disables** of the six rules: `src/test/qualityDirectives.test.js` scans all of `src` (tests included) for a directive naming one, or a bare disable, and fails naming file and line.
- **jscpd** (`npm run dup`, pinned `5.4.3`, run after lint in CI): `src`, javascript and jsx, tests ignored, strict mode, 70 tokens and 8 lines minimum. The `--threshold` is a percentage of duplicated lines and a **ceiling** (0.1% is about a hundred lines here): set at the measured 0.43% rounded up to 0.5, lowered when a cleanup removes duplication, never raised. Console reporter only, so it writes nothing to disk.

**Gate values are published.** When a gate value changes (`vite.config.js` coverage thresholds, the ESLint suppressions baseline, the jscpd threshold, the JaCoCo minimum, the SpotBugs threshold, `failBuildOnCVSS`, PIT `mutationThreshold`, the ZAP gate's risk level, or the required checks on `main`), update `landing/engineering.html` and its "Last checked" date in the same PR.

The core rule: `compile → single-class test → checkstyle:check → full verify` as a ladder. Only climb to `clean verify` when you're confident everything is clean — and gate each rung on the exit code, not on what the output appears to say. ⚠️ Every rung that reaches the full `test` phase must carry `-Dtest='!**/integration/**'`, because there is no local Docker and never will be; without it you get a Testcontainers stack trace instead of a test failure. The integration classes run in CI.

---

## Backend mutation testing (PIT)

`.github/workflows/pitest.yml` runs PIT weekly (Monday 06:00 UTC) over the service and utility layers; configuration is the `pitest-maven` plugin in `backend/pom.xml` (`mutationThreshold` 60). It never blocks a PR.

- **Runner.** `ubuntu-latest` (free, the repo is public), not the self-hosted runner that serves production deploys. PIT excludes the Testcontainers and full-context tests (`PitExclusionDriftTest` enforces the list), so it needs no Docker.
- **Shards.** One cold run is ~2h07m (10,506 mutations at the last success), so the workflow runs five parallel shards, each with its own report artifact `pitest-report-<n>` and a summary line. `pom.xml` takes the targets from the `pit.targetClasses` property (default: the full list); explicit plugin configuration beats `-D`, so the property is the only override route. Each shard passes `-Dpit.targetClasses=...`. ⚠️ In PIT globs `*` matches dots, so `service.*` already covers every sub-package: shards split the top-level `service` classes by first letter (class names are uppercase, sub-package names lowercase) and list sub-packages explicitly. The `plan` job asserts that every class under `service/` and `util/` that the default targets match is matched by exactly one shard pattern, so a new class or package cannot be missed or mutated twice; add a new sub-package to a shard when it fails. Run one shard locally with `./mvnw test-compile pitest:mutationCoverage -Dpit.targetClasses='com.gregochr.goldenhour.util.*'`.
- **No incremental analysis.** Open-source PIT 1.30.1 has none: `historyInputFile` and `historyOutputFile` fail with "History has been enabled but no history plugin has been installed" (history is the commercial arcmutate plugin). Sharding is the answer.
- **Timeouts.** Each shard 350 minutes (GitHub's cap is 360), the PIT step 320, so the summary and report upload still run.
- **Why it changed.** The last success (2026-10-05) took 2h23m (PIT 2h07m, 10,506 mutations, 77% killed, test strength 80%). The runs of 2026-10-12, 10-19, 10-26 and 11-02 were all `cancelled` by the old 180-minute cap and nobody was told: `notify-failure` used `if: failure()`, and a timed-out job ends as `cancelled`, so the dependent job was skipped. `pitest.yml` and `stryker.yml` now notify on `failure` **or** `cancelled`; `ci-failure-issue.yml` assumes no particular conclusion (its text says only "failed").
- **Never run the full PIT locally**: it takes hours.

## Frontend mutation testing

Stryker (`@stryker-mutator/core` + `@stryker-mutator/vitest-runner`, pinned to the same exact version
so Dependabot bumps them together as the `stryker` group) mutates `frontend/src/utils/*.js` and checks
that some test notices each fault. Config: `frontend/stryker.config.mjs`; workflow:
`.github/workflows/stryker.yml`; plan and review record: `docs/engineering/frontend-mutation-testing-plan.md`.
The dry run is the whole suite run serially under `bail 1`, so a test that races a 0 ms timer against React's async `act` fails there first (and fails every shard); `npx stryker run --dryRunOnly --mutate <one file>` reproduces it locally.
It **runs weekly (Wednesday 03:00 UTC) and never blocks a PR**; a failed run opens a report through
`ci-failure-issue.yml`, as `pitest.yml` does. Each shard has a mutation-score floor (`thresholds.break`).

- **Per-shard floors.** `thresholds.break` applies to each Stryker process's own score and each CI shard is its own process, so one number would fail the weaker shards. The floors are the scores of the first full forced run after the survivor sweeps (run 42380927482, 2026-11-07), rounded down: overall 96.28% (18,402 killed, 710 live), up from an 87.81% pre-sweep baseline (run 42202344388).

  | shard | score | floor |
  |---|---|---|
  | 1 | 96.77% | 96 |
  | 2 | 95.99% | 95 |
  | 3 | 94.15% | 94 |
  | 4 | 97.90% | 97 |
  | 5 | 95.47% | 95 |
  | 6 | 96.51% | 96 |
  | 7 | 96.75% | 96 |
  | 8 | 97.21% | 97 |
  | 9 | 96.20% | 96 |
  | 10 | 96.50% | 96 |

  The floor lives in the `plan` job's matrix (`"break"` per shard, asserted numeric), reaches Stryker as `STRYKER_BREAK` on the run step, and `stryker.config.mjs` reads it (a whole number 0-100, otherwise it throws; unset, as in every local run, it is `null`, so there is no floor). Ratchet rule: raise a floor, never lower one without the owner's say-so.

- **Locally:** `cd frontend && npm run test:mutation` (add `-- --mutate 'src/utils/heatField*.js'` to
  narrow it; `heatField.js` itself is now only the re-exporting barrel, the code is in `heatFieldKernel/Masks/Contours/Draw.js`). The dry run alone is about 18 minutes (15.4k tests, one worker, because the runner forces
  `maxWorkers: 1`); a full run is 18,902 mutants at roughly 18 per minute (measured 2026-11-06 on a loaded laptop, four
  runners), about 17 hours, so **always narrow it**. An interrupted run (Ctrl-C) saves a partial
  incremental file and restores the originals; it may leave `stryker-setup-*.js` files behind (git-ignored). ⚠️ Interrupt only the main `stryker`
  process (SIGINT) and let it finish restoring: killing its children, or deleting `.stryker-tmp/` first,
  strands the whole tree with a `// @ts-nocheck` header and the mutants' instrumentation (1,286 files
  were left modified once). **Run mutation testing only in a separate clean worktree** (`git worktree add`), so nothing of yours is in the tree; then the recovery is to delete that worktree. If you must recover in place, commit or copy your own work out first, then restore (CLAUDE.md forbids restoring with `git checkout --` over uncommitted work).
  Stryker runs `inPlace: true` (the originals are backed up to `.stryker-tmp/` and restored on exit):
  `windowFirstTopics.test.js` reads a backend source file by a path that climbs out of `frontend/`,
  which the default one-level-deeper sandbox copy breaks. Run it on a clean checkout, and if a run is
  killed, check `git status` for a half-mutated `src/utils` file. The pool is `forks`, not the runner's
  default `threads`, because the suite pins `process.env.TZ`.
- **Shape:** ten shards, split by first letters of the file name and balanced by line count, because one job
  would run for most of a day. The `plan` job owns the shard list and fails the run if the patterns do not take
  every `src/utils/*.js` file exactly once. Every first letter has a home, so a new file needs no edit: shard 4
  takes the other `m` names, shard 7 the other `s` names, and shard 10 the other `w` names, `n`, `x`, `y`, `z`
  and anything not starting with a lower-case letter. A pattern starting `!` removes files that the shard's
  earlier patterns added, so the order within a shard matters. `frontend/src/test/strykerShards.test.js` runs
  the workflow's own script on every PR, including the missing-file and doubled-file failures. **Add shards,
  never widen one**, if the run time grows; the first full run of a shard must fit in its 350-minute job cap
  on its own.
- **`disableTypeChecks: false`.** Stryker's default inserts `// @ts-nocheck` into JS files and HTML
  `<script>` tags, and with `inPlace` that rewrites `index.html`, so `bootScript.test.js` (the boot script's
  CSP hash) fails the dry run of every shard whose related tests include it. A test that reads a file's text
  from disk sees what Stryker wrote there.
- **Incremental state** (`incremental: true`) is saved only when a shard's run finishes. It travels as an
  artifact `stryker-incremental-<shard>` (30-day retention, uploaded `if: always()`), fetched at the start
  from the newest of the last 10 completed `stryker.yml` runs on `main` that has one for the shard, whatever its conclusion; `actions/cache` is not
  used because GitHub evicts caches unused for 7 days, which is the weekly boundary. With no earlier run,
  a shard starts from scratch.
- **Forced runs.** Incremental mode cannot see changes to `setup.js`, `vite.config.js` or dependency
  bumps, so `stryker run --force` re-tests everything: via the `force` input of a manual dispatch, and
  automatically on any scheduled run whose UTC day of the month is 7 or less (the first Wednesday).
- **Import inside the test for module-level code.** A test meant to cover a module's constants or top-level functions must
  import the module inside the test or in `beforeEach`. With `beforeAll` the module runs outside any single test, so Stryker
  cannot attribute those mutants: they stay alive even on a forced run, and incremental mode keeps the old result.
- **Deliberate trade-offs, revisit once reports exist:** `ignoreStatic: true` (module-level tables are
  static mutants that re-run every covering test) and `mutator.excludedMutations: ['StringLiteral']`
  (strings in `utils` are mostly user-facing labels: low value, high cost). `coverageAnalysis` is not
  set; the vitest runner always uses per-test coverage.
- **Reading survivors.** A mutant in code that only runs inside a `React.lazy` import can survive falsely:
  the first test that triggers the lazy load may time out, and a covering test that runs only after the
  module is cached sees no difference. Check the report (`reports/mutation/mutation.html`, uploaded as the
  `stryker-report-<shard>` artifact) before writing a test for a survivor.
- `.stryker-tmp/` and `reports/` are git-ignored and docker-ignored, and `**/.stryker-tmp/**` is excluded
  from Vitest so a failed run's leftovers cannot duplicate tests.

---

## solar-utils

Resolved from **JitPack**, not GitHub Packages. `backend/pom.xml` declares
`com.github.gregochr:solar-utils:2.1.0` against the single `<repository>` whose `<id>` is `github` but
whose URL is `https://jitpack.io` — the id is misleading. No `read:packages` token is required.

A jar is also vendored in-tree at `backend/.m2/repository/com/gregochr/solar-utils/2.1.0/` and staged by
`backend/Dockerfile`, but its groupId is `com.gregochr` — a *different* coordinate from the one the POM
asks for, so it cannot satisfy the dependency; the Docker build still resolves 2.1.0 from JitPack.
Treat the vendored copy as a leftover from the pre-JitPack local-install era.

Public API (v2.1.0, `com.gregochr.solarutils.SolarCalculator`): `sunrise`, `sunset`, `civilDawn`,
`civilDusk`, `goldenHourStart`, `goldenHourEnd`, `solarNoon`, `dayLengthMinutes`, `sunriseAzimuth`,
`sunsetAzimuth`. The jar also ships `LunarCalculator` and `MoonriseMoonsetCalculator`.
