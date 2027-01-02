# Met Office weather warnings — plan

Status: **planned, not started** (2026-11-17). Source: the owner's design handoff
(`design_handoff_weather_warnings/README.md` and the placement mock `Weather Warnings.html`).
This doc is the build plan; the handoff README stays the product spec (acceptance list, copy, weather-type
table, symbols). Where the two differ, this doc records the engineering decision.

## 1. Decisions up front

### 1.1 Source: the Met Office NSWWS Public API (v1.1 on Weather DataHub), polled

- **The Met Office does not push.** The API is an Atom feed that "needs to be regularly polled". There is no
  webhook. The feed changes whenever a warning is issued, updated, cancelled or expires, so there is no fixed
  cadence; our job reads the feed, and only when it has changed fetches the changed warnings.
- **Polling is cheap.** One small Atom GET per poll. Full warning bodies are fetched only for entries we have not
  stored (keyed by `warningId` + `warningVersion`). A 5-minute fixed delay (the `aurora_polling` pattern) means a
  cancellation reaches the app within about 5 minutes plus the briefing serve memo. A faster poll is a config
  edit on the scheduler row, bounded by the call limit that comes with the key.
- **Is it the best source?** Yes for the UK: it is the statutory source (NSWWS), carries the polygons (the whole
  point: per-place matching), levels, likelihood/impact and the official page link. Alternatives:
  - Regional RSS (`PWSCache/WarningsRSS/Region/...`): no key, no polygons, region-level only. Too coarse for a
    place card. Fallback only if the key is refused.
  - MeteoAlarm (EUMETNET): aggregates the Met Office feed, adds latency and a layer, no benefit for UK-only.
  - Open-Meteo: no warnings product.
- **Licence is the one unknown.** The NSWWS Open Licence and the style guide (v1.3, Jan 2026) must be read by the
  owner in W0: attribution wording ("Met Office Weather Warnings" is what the style guide asks for), whether
  their weather-type icons may be shown (the handoff assumes not), call limit, cost.

### 1.2 Confirmed against the code (2026-11-17)

| Piece | Where it goes |
|---|---|
| Poller | New `@Component` modelled on `service/aurora/AuroraPollingJob` (fixed delay on a `scheduler_job_config` row; fire outcome via `DynamicSchedulerService` / `SchedulerFireOutcome`). Row inserted by migration, gated like `aurora_polling` (`config_source` key `photocast.warnings.enabled`, see V68 and V126). Add the job to `SchedulerJobCatalogue` (a missing entry serves `catalogue: null`, so add one: alias, why, external service Met Office, no Claude spend). Use `Purpose.FORECAST`; do not add a new purpose unless the catalogue tests allow it. |
| Client | `MetOfficeWarningClient`, an `@HttpExchange` interface, config under `photocast.warnings.*` (`application-example.yml` has the `photocast:` block at line 165; add the keys there and in `reference/configuration.md`). The key goes in `x-api-key`; never logged. |
| Migration | Next after **V223** (`V224__weather_warning_version.sql`). Postgres first; proven in CI only (no Docker locally). |
| Serve | Shared ETag path (`/api/briefing`, per-location rows). `HttpCachingConfigTest` needs no new personal path: warnings are not personal data. `GET /api/warnings` is new, all signed-in roles. |
| Invalidation | Briefing/hot topics are memoised and keyed by `ServedBriefingEpoch`. A poll that stores a new version or a cancellation must bump the epoch, or a cancellation would wait on the 30 s memo plus the briefing cache. Warning ids ride an in-memory carrier merged per serve, never written into the briefing cache (same rule as hot-topic build-time enrichment). |
| Coming up | `service/comingup/ComingUpAssembler` builds the feed server-side; the client renders it (`utils/comingUpFeed.js`). |
| Surfaces | `components/LocationFourDaySheet.jsx`, `components/map/MapCallout.jsx`, `components/WindowGlanceLanes.jsx`, `components/WindowSheetDialog.jsx`, `components/map/MapTopicChips.jsx`. Guides live in `landing/guide/` (hub `index.html`, `guide-search.js`, `frontend/src/utils/guide.js`). |

### 1.3 Rewind is simpler than the handoff fears

The `Clock` bean is a `RewindAwareClock`, honoured for admin GETs only, up to `ForecastHorizon.SERVE_PAST_DAYS`
(3 days) back, and never visible to the scheduler or pollers. So: the poller always runs on the real clock
and writes `received_at` from it; the **serve path** computes "active at T" using the injected `Clock`, which is
the rewound instant for a rewound admin. One rule, no extra plumbing. Client clock reads go through `appNow()`.

## 2. Principles (from the handoff, all adopted)

1. A warning never changes a rating, verdict, Best bet, count, heat field or prompt. Golden test required.
2. Two-question rule: warnings are "what is happening"; never silenced by stand-down, stability skip or unscored.
3. Lite sees exactly what Pro sees.
4. Met Office language and level colours; the level word is always printed.
5. No Met Office artwork without written permission; generic triangle plus our own type glyphs.
6. Backend-heavy: the server does all point-in-polygon and window coverage; the client renders.
7. Simulated warnings never reach non-admins (`simulated` column, `isSimulated()` gate).

## 3. Data model (W1)

`weather_warning_version`, insert-only, one row per `(warning_id, warning_version)`:
status, level, weather types (JSON array text, never a closed enum), likelihood, impact, valid_from, valid_to,
issued, modified, headline, what_to_expect (JSON), further_details, affected_areas (JSON), Met Office URL,
geometry (GeoJSON text) and simplified geometry for the map, `simulated`, `received_at`.
Unique key `(warning_id, warning_version)` makes ingest idempotent (re-polling the same version is a no-op).

- **Active at T:** the latest version with `received_at <= T`, status not CANCELLED, `valid_from`/`valid_to`
  considered against T. Computed in one service (`WarningTimeline`), used by every surface and by `/api/warnings`.
- **Upgraded:** level rank rises between consecutive versions → `upgradedFrom`, `upgradedAt` served for 24 h
  after that version's `received_at`, against the injected Clock. Downgrades and area/time-only edits: no flag.
- **Never delete.** The poller has no delete path; a test asserts it. Archive (not delete) after a year only if
  size ever bites. Expected volume is tens of rows a day, so geometry text is fine.
- Enum note: no new `@Enumerated` column, so no `LocalH2EnumWidener` change. Types and levels are strings on purpose.
- Failure: feed unreachable → serve stored warnings until `valid_to`; "last checked" only in Operations; never
  synthesise "no warnings". A malformed entry is skipped and counted, never fails the poll.

## 4. Matching (W1)

`WarningCoverage`: pure, point-in-MultiPolygon (JTS if already on the classpath, else a ray-cast handling holes)
of each enabled location's coordinates. Cached per `(warning_id, warning_version)` → set of location ids.
A place is covered for a window when it is inside the polygon and the window's event time is within
`[valid_from, valid_to]`. Per-window rows carry `warningIds` and, for region/briefing windows, "N of M places in
reach" computed where the reach pool already lives. **Scope (Q3):** only warnings touching enabled locations'
regions are served; a warning that covers none is stored but not surfaced.

## 5. Phases (one PR each, each branched from updated `main`)

| Phase | Scope | Notes |
|---|---|---|
| **W0** (owner) | Request NSWWS key; read licence + style guide; ask about icons; answer Q1–Q4 | Blocks the live feed, not the fixture-driven build |
| **W1** | Migration, client, poller + scheduler row + catalogue entry, `WarningTimeline`, `WarningCoverage`, upgrade flag, `GET /api/warnings`, `warningIds` on briefing windows and location rows (carrier + epoch bump), Operations status row (last poll, active warnings, unknown types, errors), admin simulation toggle. Behind `photocast.warnings.enabled=false` | Recorded GeoJSON fixtures; **never the live feed in tests**. Docs: `api-endpoints.md`, `configuration.md`, `database-migrations.md`, new `reference/weather-warnings.md` and index line in CLAUDE.md |
| **W2** | `LocationFourDaySheet` chip (incl. stood-down and unscored rows), `MapCallout` chip | Shared `WarningChip` and `utils/warnings.js` (words, ordering, accessible names) built here, reused after |
| **W3** | `WindowGlanceLanes` lane first in the stack, card triangle, `WindowSheetDialog` WARNING row | |
| **W3b** | Coming up entries (built: `ComingUpWarningMerger` at the controller edge, not in `ComingUpAssembler`; see `reference/weather-warnings.md` "Coming up, W3b") | Beyond the scored days; upgraded entry floats to top of its day |
| **W4** | Map warning chip row (`MapWarningChips`, in `.wf-map-chrome-tl` under the topic chips) | Not in the hot-topics bar. **No outline, legend entry or geometry layer:** the dashed no-fill outline of the original plan is superseded by §12 and §13 (style guide v1.4: map geometry must be colour-filled and must not be overlaid with other information), so the chip is the whole map presence. Built; see `reference/weather-warnings.md` "The client, W4" |
| **W5** | Guides (`weather-warnings.html` + sections in four existing pages plus the hub (built: At a Glance, Map, Coming up, Reading the forecast; the location sheet and callout are covered inside At a Glance and Map) + search/hub/`guide.js`/`guideSections.test.js`), landing index/FAQ/acknowledgements/terms, `GuideLink` `?` in the app | **Warnings must not reach users (flag on) before W5 ships** |

Flag stays off in production until W5 has merged. Each phase: Sonnet builds in its own worktree, runs the gates in
`CLAUDE.md` (backend ladder; frontend lint, coverage, audit, build; E2E smoke where UI), adds a `changelog.d/`
entry; the planner reviews the diff read-only; PR, wait for CI and Codex 👍 on the head commit, squash merge.

## 6. Risks and answers to the adversarial lenses

- **Stale after cancel:** the epoch bump on every changed poll, plus a test that a cancellation shows on the next serve.
- **ETag:** `warningIds` are shared data, fine; but they change the payload, so the epoch must be what invalidates it.
- **Rewind:** `WarningTimeline` is clock-parameterised; a test with a v1 Yellow and v2 Amber at a time between them shows Yellow.
- **Simulation isolation:** `simulated` rows excluded unless the caller is an admin with the toggle; test the non-admin path on every endpoint and in the Coming up assembler.
- **Rating invariance:** a golden test builds the briefing with and without a warning and asserts identical ratings, verdicts, picks, counts.
- **Unknown types:** rendered from the served value in lower case with the generic glyph; counted in Operations.
- **a11y:** word always printed; level colours never the only signal; contrast checked on `--color-plex-surface`; triangle has an accessible name listing every warning on the card.
- **Phone-only:** none of this is phone-only; desktop and tablet are in scope.
- **Cost:** no Claude calls anywhere in this series. The poll spends nothing but the Met Office call quota.

## 7. Open questions for the owner

1. **W0:** key, licence, attribution wording, icon permission. (Needed before the live feed; not before W1 fixtures.)
2. **Q1 levels:** recommend all three; fall back to Amber/Red on lanes and cards only if Yellow is noisy.
3. **Q2 types:** decided, every type.
4. **Q3 scope:** recommend only warnings touching enabled locations' regions.
5. **Q4 likelihood/impact:** recommend popup row only.
6. Poll interval: 5 minutes proposed.

Later (out of scope): drive-route warnings, Ask PhotoCast mentions, notifications.

## 8. Review amendments (2026-11-17, three adversarial reviews; these supersede §1.2, §4 and §6 where they differ)

**Serve path**
- **Overlay, not carrier.** `warningIds` are a serve-time overlay derived from the DB, `WarningCoverage` and the injected `Clock`. The precedent is `bigSeas` (`DailyBriefingResponse`, attached last in `ServedBriefingAssembler.assembleForPlan`, null on stored payloads, `@JsonInclude` omit-when-null), not the hot-topic carrier. Nothing is ever written to `daily_briefing_cache`. Attach after `PlanWindowProjector.apply` and after `BriefingHonestyFilter` / `VerdictSampleGate`, so stood-down, unrated and `verdictBlanked` windows still carry the id. Beware positional `withX` record rebuilds (see the `BriefingRegion` Javadoc) and pin `PersistedBriefingRemovedKeysTest`. `LitePickShaper` must pass the field through untouched, including on `gated` slots (a warning is not a rating); test it.
- **Epoch.** `ServedBriefingEpoch` keys only `BriefingService.servedMemo`. The ETag is body-hashed (`RevalidatableReadEtagFilter`) and follows automatically; it is not a risk. The poller bumps the epoch only when something changed (new version stored), after commit (inside the transaction or after save returns). Time-driven transitions (`valid_from` reached, `valid_to` passed) never bump; they lag by at most the 30 s memo. Check whether the Ask snapshot memo is epoch-keyed and say so in the reference doc.
- **Coverage cache** is not keyed by warning version alone (the location roster changes; `LocationService`/`LocationFailureService` bump the epoch). Compute per serve (a few active warnings × enabled locations is cheap), or key by version + epoch. Rewind bypasses the memo, so it must stay cheap.
- **"N of M places in reach" is cut from the shared payload.** Reach is per caller and must never ride `/api/briefing` (`ReachEntry`). Serve "N of M places in this area" over all enabled places in the region (non-personal). Owner to confirm the copy change from "in reach".
- **Scope (Q3) is global:** any warning covering at least one enabled location. No server-side filtering by the reader's sub-region picks (`/api/almanac` takes no user; Lite parity). The client may offer "in your picks" later from served ids.
- **Coming up (W3b) is NOT in the day-cached feed.** It is served by `AlmanacService.getFeed` (`CachedFeed` keyed by UK date, not the epoch, `/api/almanac` strong-revalidation). Warning entries are merged **per request after the cache**, at the controller edge like `ComingUpRoleShaper`, role-free and Rewind/simulation-aware. `ComingUpRoleShaper.forLite` rebuilds entries through `liteEntry`: test it passes warning entries through. Detail in the W3b brief.
- **`GET /api/warnings`** is added to `REVALIDATABLE_READ_PATHS` (exact-match set) with `HttpCachingConfigTest` updated; it is not under `/api/admin/` (so Rewind applies).

**Simulation.** Hot-topic simulation is a global in-memory flag; ours is a per-row `simulated` column (aurora pattern). Simulated rows are **kept** (insert-only) but excluded from every shared payload for everyone, including `/api/warnings`, the briefing overlay and the almanac merge. Admin-only preview goes through a separate admin endpoint (`/api/admin/warnings/...`). Because the briefing memo takes no user, nothing user-specific can live in it. Test the non-admin path on every endpoint.

**Ingest**
- **Config gate.** `DynamicSchedulerService.configGateFor` recognises only the literal `aurora.enabled`. Add a `WarningsProperties` bean, inject it, add a branch for `photocast.warnings.enabled`, seed the row `DISABLED_BY_CONFIG` (or rely on `syncConfigGatedStatus` at startup; a flag flip needs a restart) and make `poll()` self-gate on the flag. Extend `DynamicSchedulerServiceTest` and `DynamicSchedulerServiceEdgeCasesTest`.
- **Registration checklist.** V224 inserts the `scheduler_job_config` row (`FIXED_DELAY`, 300000 ms, explicit `time_zone`, copy V68's column set); `registerJobTarget("weather_warning_poll", this::poll)` in `@PostConstruct`; `SchedulerJobCatalogue` entry (`Purpose.FORECAST`; the `why` may not name a clock time or "every N minutes", say "On a repeating interval"); `SchedulerJobCatalogueSeedTest` (CI) must agree both ways; check `SchedulerJobOverviewServiceTest`, `SchedulerDayServiceTest`, `SchedulerControllerTest`, `RunsDayServiceTest`, `StartupListenerOrderTest` for hard-coded job counts.
- **Client.** `@HttpExchange` interface with its own bean in `AppConfig`, built from `restClientBuilder()` (timeouts) with `defaultHeader("x-api-key", …)`. No Resilience4j retry: the next tick is the retry. 401/403 (bad key) and 429 are recorded as the poll's failure reason in Operations; stored warnings are never blanked by a failure. The key lives in a properties class and never appears in logs or config dumps.
- **Semantics.** Never infer cancellation from absence in the feed. Active at T requires status not CANCELLED **and** `valid_to > T`. A 404/410 on a detail fetch (24 h update expiry) is skipped and counted, not a failed poll. First poll after downtime inserts every unstored version; `received_at` is the poller's clock, so Rewind shows "what we had received", stated deliberately (the timeline uses `received_at`, not `first_seen`). A stored CANCELLED version with no earlier versions is stored and shows nothing. One transaction per entry; no watermark; idempotency from the unique key alone; insert with conflict-do-nothing (or catch the unique violation); an `AtomicBoolean` guard against overlapping runs (Run Now + schedule).
- **Data model.** `TIMESTAMP WITH TIME ZONE`, `TEXT` for geometry and JSON, index `(warning_id, warning_version DESC)` and `valid_to`, CHECK on status; every column `updatable = false`; the repository exposes no delete or update (a test asserts it). No JTS on the classpath: write a small ray-cast (MultiPolygon, holes, malformed input tolerated) with a test per branch (jacoco 95%/90% per class).

**Stale feed (user-visible).** An empty state must not read as an all-clear. `/api/warnings` serves `lastCheckedAt` and `stale` (last successful poll older than `photocast.warnings.poll-stale-minutes`, default 10 min since W5). When stale, warning surfaces show "Warnings last checked HH:MM — check the Met Office" and the "none" state is suppressed. Stored warnings stay shown until `valid_to` (a withdrawn warning could therefore linger during an outage; the stale line says so). Flag-on in production is an owner decision after the licence answer and after W5.

**Frontend notes for W2–W4.** The Met Office link is an anchor (`target=_blank`, `rel="noopener noreferrer"`), never a layer that competes with a dialog. The map chip is a row of Met Office links with no layer and no history entry (`dialogHistory.js` untouched); the canvas outline in the original plan was dropped by §12/§13 and is not built.

## 10. Met Office reply and DataHub findings (2026-11-17)

The Met Office replied (Brandon Birch, Data Provisioning) with a pointer, not answers: sign up for the NSWWS API key yourself on **Weather DataHub (Warnings Overview)**; read the Style Guide and the FAQs under warning products. From the DataHub FAQ page:

- **Cost and limits:** free within usage limits; **20,000 calls per 24 h (resets 00:00 UTC), burst 200 req/s**. A 5-minute poll is 288 feed calls a day plus detail fetches: comfortably inside. Interval stays at 5 minutes.
- **Attribution:** applications must include "**Powered by Met Office data**"; warnings must always be called "**Met Office Weather Warnings**" (the W5 acknowledgements and every warning surface's source line use these exact words, replacing the plan's "Source: Met Office").
- **Licence:** commercial use is permitted subject to the licence terms; non-commercial is not separately addressed. One search result described the NSWWS API as "business use only": **unverified, owner to confirm on the DataHub terms before the flag goes on in production.**
- **Header name:** the DataHub FAQ says `apikey`; the NSWWS Public API page says `x-api-key`. W1a used `x-api-key`. Make the header name a config value and confirm against the real v1.1 docs once the key exists (W1c).
- **Not retrievable here:** the v1.1 base URL/paths/field names, the Style Guide's exact level colours and icon permission (the PDF is compressed and no PDF renderer is installed). Owner to read the Style Guide (v1.3) and say whether its icons may be reused; until then the generic triangle and our own glyphs stand, and level colours stay the handoff's placeholders.
- **W1c (new, small, after the key exists):** configurable header name, base URL and entry-link parsing aligned to the real v1.1 feed; fixtures re-recorded from real responses.

## 9. Owner decisions (2026-11-17)

- **Poll interval:** 5 minutes (the scheduler row default). Revisit only if the Met Office call limit forbids it.
- **Q1 levels:** show Yellow, Amber and Red everywhere. Narrowing Yellow later is a display change only.
- **Q2 types:** every type (earlier decision).
- **Q3 scope:** only warnings covering at least one enabled location; global, not per reader.
- **Q4 likelihood/impact:** shown only in the window popup row ("medium likelihood · low impact"); chips and lanes stay level plus type.
- **W0 request:** API key, licence, attribution and icon permission requested from the Met Office on 2026-11-17 (asked for a 30-minute poll in the message; we intend 5, adjust to their reply). Awaiting the reply.
- **Popup copy:** "N of M places in this area" (replacing "in reach"), approved by the owner 2026-11-17.

## 11. The real v1.1 feed (recorded from the owner's key, 2026-11-17) — W1c

Base `https://data.hub.api.metoffice.gov.uk/nswws/v1.1`; **header `apikey`** (HTTP 200; `x-api-key` untested). Paths end in a slash. Samples were saved to the owner's `~/nswws-sample` (feed, an empty `issued` snapshot, one `updated` document with one EXPIRED snow warning) and copied for the W1c build.

What W1a guessed wrong (the flag is off; nothing live is affected):
- **Entry ids are change-event uuids**, not warning ids. `warningId` (uuid) and `warningVersion` come from inside the GeoJSON feature properties.
- **`warningVersion` is a decimal string** ("3.0"), not an integer. Store NUMERIC and order numerically (V225 alters the column).
- **An `updated/{uuid}` document is a FeatureCollection of N warnings**, not one. Each feature is one version row.
- **`warningStatus` is ISSUED, CANCELLED or EXPIRED.** ISSUED = live; CANCELLED and EXPIRED both mean ended (store both as the ended status, keep the source word).
- **`warningLikelihood` and `warningImpact` are integers** (3 and 2 in the sample), not words. Serve them raw; word mapping (the Met Office matrix) waits for the Style Guide, never guessed.
- `warningLevel` is upper case (`YELLOW`). Extra useful fields: `warningUpdateDescription`, `whatShouldIDo`, `affectedAreas[].regionCode` (NE, NW, YH, ...). There is no per-warning URL in the feed: the "Read it on the Met Office site" link is a configured public warnings page until the owner confirms a better target.
- The feed's `rel="related"` link is the **issued snapshot** (all currently valid warnings, latest version of each; empty today). Use it on the first poll after a start and after a gap longer than the feed's 24 h memory; otherwise process only unseen update entries.
- Atom root, namespace, entry `alternate` link and 404-on-expired-update all match W1a's assumptions.

Sequencing: W1c runs after W1b merges (it changes the entity's version type and the timeline's ordering, which W1b reads) and never concurrently with another Maven run.

## 12. Met Office NSWWS style guide v1.4 (Oct 2026): what it changes (owner supplied the PDF, 2026-11-17)

The guide is binding for third parties; items marked "Required by the Licence" are licence terms (the Open Licence (Version 1) - NSWWS itself is a separate document the owner accepts at subscribe; read it for the business-use question in §10). These supersede the handoff design wherever they differ.

**Colours (alternatives need Met Office agreement):** RED `#ca0a37` (white text), AMBER `#ff9900` (black text), YELLOW `#ffe923` (black text). Replace the handoff's placeholder hues (`#E0201B`, `#FFA500`, `#FFD700`). The level word is also stated in text (already planned). Coloured text must match its warning colour or be neutral, never another level's colour.

**Attribution (Required by the Licence):** always "Met Office Weather Warnings" and "Met Office Weather Warnings © Crown Copyright 2026" (year of publication) when redistributing in the UK; the logo may be shown only under Met Office brand guidelines (ask `enquiries@metoffice.gov.uk`; do not use it until agreed). A link to the UK warnings overview, `https://www.metoffice.gov.uk/public/weather/warnings/`, is the Met Office link on every warning (the feed has no per-warning URL). Optional "What should I do" link, strongly encouraged for v1.1, must go to `https://www.metoffice.gov.uk/weather/warnings-and-advice/seasonal-advice`, prefixed "What should I do", suggested text "If you would like further advice and guidance on what to do in severe weather, click here". Also the DataHub FAQ's "Powered by Met Office data" on the acknowledgements page.

**Timeliness (Required by the Licence):** a new or updated warning viewable within 5 min on average and never more than 10 min after the Met Office shows it; expired and cancelled warnings removed within 5 min on average, never more than 10. So: the 5-minute poll is the ceiling (not 30), the served path must not add minutes (no browser max-age on `/api/warnings`; the briefing serve memo is 30 s; the Coming up merge is per request after the day cache; client refresh cadence for any warning surface must be checked in W2/W3), and time-driven expiry is computed at serve time against `valid_to`, which W1a already does. A feed outage beyond ~10 min must show the stale line (§8).

**Text content:** weather type(s), headline, what to expect and (v1.1, guidance) what should I do must be included **in full** wherever warning text is assembled. So the window popup row shows the full headline and the full `whatToExpect` list (not "first line"); `warningFurtherDetails` if shown is headed "Further details"; `warningUpdateDescription` may be shown. Weather type must be stated in text and visible on first access, including for overlapping warnings. Multiple types are listed in the order received (priority Rain, Thunderstorm, Wind, Snow, Lightning, Ice, Extreme Heat, Fog).

**Status:** every warning clearly shows its status (issued, **updated**, cancelled) and severity; an updated warning is `ISSUED` with version >= 2.0 and **must be clearly labelled updated**. This is separate from the handoff's 24 h "↑ upgraded" flag: show "Updated" (with `warningUpdateDescription` in the popup) on any version >= 2.0, and keep "↑" only for a level rise. Cancelled and expired warnings are removed, not shown.

**Ordering:** overlapping warnings sort by level (RED > AMBER > YELLOW), then `warningImpact`, then `warningLikelihood`, then `validFromDate`. W1c changes `WarningTimeline`'s sort (it is level then id today) and the chip order and the card triangle follow it.

**Time:** UK local time, converted by the consuming app (BST/GMT suffix allowed).

**Likelihood/impact:** optional; if shown, only as the Met Office's own matrix with its labels and palette (matrix image on page 9 of the PDF; the numeric-to-label mapping is not in the extractable text). **Decision: do not show likelihood or impact words in v1** (serve the raw numbers only). This replaces owner decision Q4's popup line until the matrix is reproduced from the PDF.

**Map (conflicts with the handoff's W4):** warning geometry is optional, but if drawn it must be **colour-filled** in the level colour, labelled with type and severity when zoomed in, differentiated from non-UK land, and **must not be overlaid with any other information, including meteorological**. A dashed outline over the heat field is therefore not compliant. **Decision (planner default, owner may overrule): W4 ships the map warning chip only; no warning geometry on the map.** The server still stores geometry and does all matching.

**Icons:** weather-type icons are optional and need prior design agreement with the Met Office; text is recommended. Until agreed, no type glyphs and no logo. The handoff's generic triangle in the level colour is also an "icon": text chips in the level colour are the safe form; ask the Met Office whether the triangle on a window card is acceptable and ship text-only until they say yes.

**Inconsistent visual messaging (3.1c):** Red and Amber warnings must not be shown alongside inconsistent visual messaging; Yellow warnings (recommended to show) should avoid it. Whether our own star rating or "Go" style verdict beside an Amber or Red warning counts is **an open question for the Met Office** (the handoff's principle 1 keeps the rating beside the warning, unchanged). Mitigation is a display decision, never a rating change.

**Other:** no forward propagation of warnings or the feed to other organisations (`/api/warnings` stays signed-in only, never public, no third-party sharing); emphasising weather must not imply a warning has been or will be issued; push notifications are out of scope (if ever built, Amber and Red are mandatory); a dedicated warnings page would need a seven-day overview (we have none); developers must follow Met Office changes to the service (3.2f).

**Owner actions from this:** (1) reply to the Met Office with the placement mock and ask: the 3.1c question, whether text chips plus a generic level triangle are acceptable, and logo/brand guidelines; (2) read the Open Licence for non-commercial use; (3) screenshot page 9 of the PDF (the impact matrix) if likelihood/impact words are wanted later.

### 12.1 The impact matrix (owner supplied PDF page 9, 2026-11-17): supersedes the "no likelihood/impact in v1" decision in §12

The Met Office matrix carries **no words**: a 4×4 colour grid, axis labels "Likelihood" (vertical arrow up) and "Impact" (horizontal arrow right), and a tick on the warning's cell. So the Q4 owner decision stands in a compliant form: **show the matrix graphic in the window popup row only**, with the tick at (`warningLikelihood`, `warningImpact`), axis labels exactly "Likelihood" and "Impact", and an accessible text alternative ("Likelihood 3 of 4, impact 2 of 4"). Never invent words like "medium" or "minor". The grid (read from the page image; **verified against the PDF page 9 at the W3 build, 2026-11-18: correct, no change**; likelihood 1 bottom to 4 top, impact 1 left to 4 right), using the level palette plus matrix green `#c4e90c`:

| Likelihood | Impact 1 | Impact 2 | Impact 3 | Impact 4 |
|---|---|---|---|---|
| 4 | green | yellow | amber | red |
| 3 | green | yellow | amber | amber |
| 2 | green | green | yellow | amber |
| 1 | green | green | yellow | yellow |

Consistency check against the recorded feed sample: likelihood 3, impact 2 is yellow, matching that warning's `warningLevel` YELLOW. A test asserts that the served level agrees with this grid for the fixtures (never recolour a warning from the grid; the served `warningLevel` always wins, the grid only draws the cell). The same grid orders overlapping warnings by impact then likelihood (§12 ordering). The page image is in the owner's PDF; do not copy Met Office artwork into the repo, draw the grid from these values.

## 13. W0 closed with defaults (owner, 2026-11-17): no further Met Office contact

The owner chose to proceed on sensible defaults rather than wait for the Met Office. Defaults, all reversible:
- **Marks:** text chips in the official level colours (§12). No triangle, no type glyphs, no Met Office logo (all need their agreement). W2/W3 build the chip as text plus colour only; the accessible name is the full phrase ("Yellow warning of wind").
- **Ratings beside warnings:** unchanged (principle 1). For Amber and Red the warning is the more prominent element on its row and card; ratings are never altered or hidden. Revisit only if the Met Office objects to clause 3.1c.
- **Licence:** the owner subscribed on Weather DataHub (accepting its terms). The "business use only" remark stays unverified; the production flag-on remains the owner's decision, taken with the Open Licence in hand.
- **Likelihood/impact:** the Met Office matrix graphic in the popup row only (§12.1).
- **Map:** chip only, no geometry (§12).
- **Attribution and links:** exactly as §12.

### 13.1 W3 note (2026-11-18)

The Plan card marker is text ("Warning: snow +1": first type, count of the others). *Amended 2026-12-30 (`days-ahead-lanes-plan.md`):* the card no longer prints the level word (the fill shows the level and the spoken name says it); the day's warning lane, directly above the cards, prints it. This narrows principle 4 for the card only; the Map chip keeps "Yellow rain". It cannot also carry "Updated" or the
full phrase without growing the card, so the lane above the cards is the first-access place for "Updated" and the full phrase; the
popup row has everything. Its prominence relative to the verdict word is not measured or guaranteed.

## 14. W6: Ask PhotoCast mentions warnings (owner approved, 2026-11-17; after W5)

Owner example: asking Ask about fresh snow at Hadrian's Wall, the answer says an Amber warning of snow is in force so expect a lot of snow.

- **Scoring prompts never see warnings** (Sky Eval, batch evaluations): principle 1; a warning would silently mark down snow and big-sea scenes and invalidate the prompt-regression baselines.
- **Ask gets the active warnings as read-only facts** in its snapshot (Pro and Admin, behind `photocast.ask.enabled`): level, types, headline, validity and the places or areas covered, from `WarningTimeline`/`WarningCoverage` (simulated excluded). Style guide rules for the prompt and the answer: quote the Met Office's level, type and headline verbatim (never paraphrase or soften a warning); never imply a warning exists, or will, when none is in force (§1.4); carry "Met Office Weather Warnings" attribution and the overview link; a cancelled or expired warning must be gone within the snapshot memo (30 s, inside the 10-minute licence bound); ratings and ranking in the answer are exactly as served.
- **Tests:** an Ask golden test for the same question with and without a warning (only the warning sentence differs, no served rating changes), a no-warning-implied test (an answer never mentions a warning when none is in force), and an Ask prompt-regression case added only as a NEW case (never edit an existing assertion; the real-API run waits for the owner's approval).
- **Separate, no model:** the "Fresh snow" hot topic and Coming up cross-reference ("Amber warning of snow covers this area") is deterministic server-side text from W3b.

### 14.1 W6 as built (2026-11-18)

Built as specified, with these engineering decisions (full detail in `reference/weather-warnings.md`, "Ask, W6"):
- **Facts ride a tool result, rules ride the prompt tail.** No new tool and no change to `submit_answer` (the cached tools and static rules are byte for byte as before). The first successful result of a typed conversation gets a leading `warnings` block; the rules paragraph is added to the uncached per-question tail only when a block will be shown.
- **Relevance, not the whole country.** Only warnings covering a place in the question's regions are shown (at most three, the rest counted), so a question the warnings do not touch pays nothing.
- **A typed guard, not a trusted model.** `AskWarningGuard` removes a claimed warning (or level) that no tool showed in this conversation; the server, not the model, attaches the attribution, link, level, types, validity and headline to an answer that mentions one. The summary prose itself is still not fact-checked beyond that (the residual the validator already states).
- **Uncacheable, and Ready never sees one.** A conversation shown a warning is never offered to the typed cache; Ready (user-less) conversations get none, so no stored or ETag-shared payload can freeze a warning.
- **Not built:** the Ask prompt-regression case (owner's, new case only, run on approval); a warnings tool the model calls on demand (decided against: it would change the cached prefix for every typed question).

## 15. Default on (owner, 2026-11-18)

Owner decision "Default on, keep switch": `photocast.warnings.enabled` (`PHOTOCAST_WARNINGS_ENABLED`) now defaults to **true** and remains the kill switch
(`false` turns everything off exactly as before). The feature is **active** only when the switch is on **and** `photocast.warnings.api-key` is non-blank
(`WarningsProperties.isActive()`); a default-on build without a key must be completely dormant (as it was until the owner set one).
Without that rule, "no successful poll" reads as stale and every surface would show the stale line forever.

- One effective-on check for everything user-visible: `WarningService.served()` (so `/api/warnings`, Coming up and Ask), `WarningOverlay` and the
  scheduler config gate for `weather_warning_poll`. No key behaves byte for byte as the switch off.
- No migration: the V224 row is seeded `DISABLED_BY_CONFIG` and the startup sync re-enables it when active.
- The poll job with no key records `NOT_CONFIGURED`, reports SKIPPED and makes no outbound call; it logs one INFO line at startup and nothing at WARN.
- The admin status gains `active`; the Operations panel shows "Switched off", "On but no API key (dormant)" or "On and polling". Admin simulation still
  works in every state; simulated rows never reach users.
- As of 2026-11-18 the owner has set the key in production's `backend/.env` and released the landing site, so **the next app release containing this change is the go-live moment**. Remaining: the licence check. The kill switch `PHOTOCAST_WARNINGS_ENABLED=false` in the production `.env` (then recreate the backend container) prevents or reverts go-live; verify afterwards on Operations, Testing, Warnings (reference doc, "Go-live checklist").

## 16. Where a warning applies (WW0–WW3; owner, 2026-11-29)

Handoff: `design_handoff_warning_where` (owner, v2.42.7 on iPhone). The owner asked "At no point does the weather
warning say which of the onboarded regions are impacted?", wanted a generic answer that keeps working as regions are
added, and asked whether to draw the warning's shape on the map as the Met Office site does.

**Owner decision (2026-11-29): no area is drawn, and readers are not sent to the Met Office to see it.** §12's
no-geometry rule stands unchanged: a filled shape cannot share the map with anything else, and its edge is broad by
design. Instead PhotoCast shows **which of its own places are inside**, by region, and fades every other place on the
forecast map. The level colour appears only on the text chip; covered markers get no new mark (a coloured mark on a
marker would be an icon, §12 "Icons").

One PR per phase, in order, each from updated `main`, no feature flags.

### 16.1 WW0 (urgent): dates that read the same on every engine; Updated as its own tag

- Cause: `validityShort` / `validityCompact` sliced `formatDayClockUk` output at `lastIndexOf(', ')`. iOS Safari's
  newer ICU prints "Mon 30 Nov at 09:00", the index is −1 and the row read "Mon on 30 Nov at 09:00 – Tue ue 1 Dec".
  Node's ICU still prints the comma, so tests passed.
- Fix: `formatDayClockUk`, `validityShort` and `validityCompact` are built from `Intl.DateTimeFormat#formatToParts`
  (weekday, day, month, hour, minute; literal parts ignored) and joined by us. No string slicing or regex of `Intl`
  output anywhere in `frontend/src`.
- Tests stub `Intl.DateTimeFormat` with the " at " and the comma forms, plus same-day, BST/GMT change and midnight.
- "Updated" leaves the chip: an outlined, neutral (ink, never level colour) tag after it. The chip's accessible name
  keeps ", Updated"; the visible tag is `aria-hidden`.

### 16.2 WW1: `regions` and `affectedAreaNames` on `WarningDto`

- `regions: [{id, name, placeCount}]`, derived **at serve time** in `WarningService` from the warning's
  `locationIds` × each enabled location's region, **enabled regions only**, sorted by `placeCount` descending then
  name. Nothing is stored or listed by hand: a region onboarded later appears in every warning whose polygon covers one
  of its places. A region with no places inside never appears. A place with no region, or in a disabled region, is
  still in `locationIds` (chips are unchanged) but counts in no region row.
- `affectedAreaNames`: same order as `affectedAreas`, from a fixed server table of the 16 NSWWS regions (OS Orkney &
  Shetland, HE Highlands & Eilean Siar, GR Grampian, TA Central, Tayside & Fife, ST Strathclyde, DG SW Scotland,
  Lothian Borders, NI Northern Ireland, WL Wales, NW North West England, NE North East England, YH Yorkshire & Humber,
  WM West Midlands, EM East Midlands, EE East of England, SW South West England, SE London & South East England). The
  names match the feed's own `regionName` (checked against `warnings/real/*.json`, pinned by a test). An unknown code
  passes through as the code.
- Both are shared facts, not personal: fine on `/api/warnings`, its ETag, the admin status and Ask's snapshot (Ask's
  `AskSnapshot.Warning` is unchanged in WW1).
- Tests: a new region appears with no code change; disabled regions excluded; ordering; unknown area code passes
  through; table matches the real fixtures.

### 16.3 WW2: the Where section

`WindowWarningsBody` is no longer rendered in production; the shared full-text component is **`WarningDetail`**
(the map row's expanded text and Further ahead's Coming up warning). The Where section goes in `WarningDetail`,
after the headline, so every surface that shows a warning in full shows it through one component.

- **WHERE, IN PHOTOCAST**: one row per served region, `Name · N places ›`, up to 6, then "+N more regions" expands in
  place (the U3 disclosure/Chevron). Each row is a button whose › opens the map showing that region's covered places
  (WW3). Until WW3 lands the rows are plain text (no ›).
- **Includes** (client-side, personal): the open place if covered, and the reader's bookmarked places
  (`useFavourites().placeIds`, Pro only) that are covered: "Includes Tynemouth (open now) and your places Angel of the
  North, St. Mary's Lighthouse." Absent when nothing matches, and for Lite. Names come from the client `locations`
  list. This is a new licensed client derivation (a set intersection of served `locationIds` with the reader's private
  list, which can never ride the shared payload) and is added to `architecture-decisions.md` "Backend-heavy".
- **Met Office areas: …** in a quiet mono line, from `affectedAreaNames`.
- **Show these N places on the map ›** (WW3; absent until then). N = the warning's `locationIds` that are in the
  client's `locations`.
- **Nothing of ours inside** (`regions` empty): "Outside PhotoCast's regions" replaces the list; Met Office areas
  remain. (`/api/warnings` serves only warnings that cover a place, so this is the defensive case.)
- **Map row, collapsed**: a second meta line, the first two region names and "+N" on one line with ellipsis; the row's
  accessible name adds "covers N PhotoCast regions".
- The old per-card `placeCountLines` ("X of Y places in this area") is superseded and removed with its unused
  `counts` prop; `WindowWarningsBody` (test-only) is deleted or reduced, the planner decides in review.

### 16.4 WW3: the places inside, on our own map

- **Doors**: "Show these N places on the map ›" and each region row's ›. On the map's own warning row it acts in place.
  From Further ahead it goes through `openMap` with a new focus `{kind: 'warning', warningId, regionId?}`.
- **Window**: if the map's current window lies within the warning's validity it stays; otherwise the map steps to
  the first solar window inside the validity.
- **On the map**: chips for places in `locationIds` (∩ the region, when filtered) render as normal; every other chip
  fades (opacity ~.3, still tappable and focusable). Done with a data attribute on `.wf-map-tab` and a CSS rule, as the
  topic dim is. The heat field, bookmarks, selection, window and every other control are unchanged.
- **Strip** under the event bar (after `MapWarningChips`): `[chip] N places inside · ✕` (CloseButton, "Stop showing
  the warning's places"); with a region, "· 14 in Northumberland & Tyneside"; when the reader's filters hide some,
  "· M hidden by filters". The map fits the covered places' bounds once, on entry. The attribution footer stays.
- **State**: a filter, not a dialog. The `#map` route gains an optional `?warn=<id>[&region=<id>]` and the filter is
  its own Back layer (so Back clears it, not the map). ✕ clears it; stepping to a window outside the validity clears
  it; inside keeps it. A warning that disappears from the poll clears it.
- **Accessibility**: a polite announcement on entry ("Showing 23 places inside the Yellow warning of rain"); faded
  chips keep their names and add ", outside the warning"; the ☰ List puts covered places first under a heading.
- **Compliance tests**: no polygon, outline, hull, halo or ring is drawn; no element in the map pane carries a level
  colour class except the strip's chip; no new endpoint.

### 16.5 User guide

`weather-warnings.html` gains "Where a warning applies" (region list, Includes, Met Office areas, Show on the map: the
places inside stay, the rest fade, the area is not drawn); the "Map warning rows" entry gains the second line.
`map.html` keeps "The map draws no warning outlines or shading" and adds that "Show on the map" fades every place
outside a warning. Shots from the seeded E2E backend at 2×: new `warn-where.webp` (phone) and `warn-places.webp`
(desktop); retake `warn-map-chips.webp` and any shot showing the merged UPDATED chip.

### 16.6 Review amendments (2026-11-29; five adversarial lenses: style guide, personal data and roles, Back and dialogs, map mechanics and a11y, backend). These supersede §16.2–§16.5 where they differ.

**Back and state (supersedes the handoff's `?warn=` url and §16.4 "State").** The filter is **map-pane state, a lens, not
a dialog and not a Back layer, with no url form**, exactly like the Find-area row and the door lens `focusLensNames`.
A Back layer would push existing routes (map + location sheet + Settings; map + ☰ List + guide) past `MAX_LAYER_DEPTH`,
make Back and Escape disagree with a callout open, need two Backs from a Further ahead door, and break
`parseMapRoute` (positional `/` split). Warnings expire, so a restorable url mostly lands on "gone". So: MapView holds
`warnFilter {warningId, regionId}`; the Further ahead door is `openMap({focus: {kind: 'warning', warningId,
regionId}})` through `normalizeMapTrigger` / `planHandoff`, cleared by `clearDoorLens` and the handoff-withdrawn
effect; **one Back closes the map and the lens together** (that is how "Back clears it" holds); ✕, a step to a window
the warning does not apply to, and the warning leaving the poll set it to null with no history work. Escape gains a
rung in `closeInnerLayer` after the topic. `mapRoute.js`, `MAX_LAYER_DEPTH`, `closeShellLayers` and the two-deep guards
are unchanged.

**Its own state, never `focusLensNames`.** That lens narrows the heat field, unhides stand-down and unrated places,
writes its own breadcrumb and is owned by Find. The warning lens changes none of that, and sets its window without
`selectEvRow`'s light-type reset of `minStars` / `showUnrated` / `showStandDown`.

**Covered places must have chips.** `chipCandidates` (utils/mapLabels.js) offers the top places by rating within a
zoom budget, so low-rated covered places would have no label and the budget would be spent on faded ones. Covered
in-view places are offered outside the budget, as topic-ring places are, in `chipSpots`, `chipCandidates` and the
stood-place candidates.

**The fade.** Every chip kind (ordinary, pick, stood, big-seas) gets `data-warn="in|out"` while the lens is on. The
topic-dim rule gains `:not([data-warn='out'])`; the warning rule excludes `[data-ask]`, selected, hover and
focus-visible. Order: Ask .25 < warning .3 < topic .5 < tide miss .72. Pinned by a cascade test like
`mapTopicDimCascade.test.jsx`. axe includes opacity in contrast, so the faded chip's **text** must still pass AA (fade
the plate and swatch, set the text to a passing muted token) and the lens state is added to the a11y spec's states. The
accessible name adds ", not in this warning" (not "outside", which gated chips already use, and "this" because a faded
place may be inside another warning). Other warnings' rows stay visible in `MapWarningChips` while the lens is on.

**Window.** Further ahead's door is offered only when the warning's validity overlaps the map's horizon (today to
T+3). On entry the map keeps its window if the warning applies to it (per `warningsForMapWindow`, the same test the
warning row uses), otherwise steps to the first map window it applies to; if none (a night-only validity), it keeps
the window and the strip says "Not in force at this sunrise or sunset". A later step clears the lens only when the
warning does not apply to the new window.

**Fit.** Only when no covered place is in view, using the door variant's padding (chrome-tl height, peek sheet on a
phone); skipped when the selected place is covered or a region panel or jump is open. Pressing the door closes the
open warning row and moves focus to the strip.

**Counts are served.** "N places inside" is the served `locationIds.length`; the region form uses the served
`regions[].placeCount`. "· M hidden by filters" counts only covered places hidden by the reader's own filters
(star floor, drive, dark-sky, Find area); places held back for the role or not rated are not counted there and never
named as filters. Gated (outside a Lite reader's picks) covered chips stay gated and simply don't fade.

**Attribution.** The strip renders `ServedWarningFooter` itself when the warning row box is not mounted; a test
asserts the strip never shows without `warning-attribution`.

**Includes.** The open-place clause is for every role (not personal). Only "your places" is personal: covered
`placeIds` from `useFavourites()` when `status === 'ready'` (Lite is `locked`, sets empty, so no role check), plus
"your area X" for a bookmarked area whose members meet the warning (the YourPlacesRow precedent). No Pro pill: an
inline clause is too small to carry one, as with the tide clauses. Licensed in `architecture-decisions.md` beside the
outcome-ratings join, with one more line for "the first map window a warning applies to".

**Marks (C3).** › only where the row goes to another view: Further ahead's region rows and "These N places on the map
›". On the map's own row, which acts in place, the region rows and "Pick out these N places" are quiet buttons with no
mark; no "Show" word beside a mark. "+N more regions" follows the neighbouring "+N more warnings" (the button reveals
the rest and removes itself). The collapsed row's second line is `min-w-0 truncate`; its accessible name gets an
sr-only ", covers N PhotoCast regions" appended (no `aria-label`, to keep label-in-name).

**Threading.** `MapWarningChips` → `WarningRegion` → `WarningDetail` receive `locations`, the selected place and the
in-place lens callback; `FurtherAhead` passes `locations` and the map door down through `WindowComingUpWarning` (no
open place there).

**☰ List.** Two sections while the lens is on, "In this warning" then "Others", each in `compareSpots` order, with
the footer's sort claim saying so.

**Strip size (screen-spec §4).** One row at `--h-row` (36) in chrome-tl after the warning rows; it may stand with the
Find-area row. Re-run the label-obstacle measurement.

**Backend (WW1).** Keep `findAllByEnabledTrueOrderByNameAsc()` (an inner-join fetch would drop region-less places);
build `Map<Long, LocationEntity>` once per call; group by region id in a `LinkedHashMap`, sort count desc, name, id;
`simulate` and admin status get the fields too; a compact constructor normalises nulls to empty lists. The fixed
table is preferred over storing the feed's `regionName` (no migration); the fixtures pin 7 of 16 names.

**Style guide, kept as designed with reasons.** Where stays right after the headline (owner's order; nothing is cut,
every required text block still shows in full). Fading every other place while Amber or Red is in force spotlights
the ratings inside it (3.1c); this is put to the owner in the WW3 PR rather than changed: ratings are never altered,
and the strip, chip and attribution stay the most prominent warning elements.

**E2E seed and shots.** The seed has one warning (Lake District, 6 places, area NW). WW2 may add a second fixture
warning spanning two regions for the guide shots, only if the E2E smoke and `E2eWarningFixtureTest` stay green.

**WW3 as built.** The fade is applied to the chip's parts (swatch, glyphs, ring and plate) with the text in the secondary ink, so faded chips pass AA, rather than as opacity on the whole chip. The ✕ is labelled "Dismiss the warning's places" (C1). The strip wraps under the chip when the words do not fit on one 36px row. The lens waits only until the first warnings reply, then clears if its warning does not resolve (an `enabled: false` reply included). The Further ahead door opens on the warning's first day inside the map's days, and the map's entry step corrects the window. The hidden count reads "hidden by filters". With a topic selected, the topic dim leaves the lens's chips alone. "Not in force" shows only the strip: nothing fades and the List does not split.

## 17. What's under a warning, at a glance (WG1–WG2; owner, 2026-11-30)

Handoff: `design_handoff_warning_glance`. On the Mon 30 Nov sunset map, with a Yellow warning of rain over The Lake
District and The Yorkshire Dales, the owner said "It's still not clear to me what's under a warning." After WW0–WW3
the map's default view still says nothing, the lens is three steps deep (expand, scroll, press), and the stood-down
hatch over the same regions is the only shape on the map, so it reads as the warning. One PR, no flag.

### 17.1 WG1: region labels carry the warning (no tap)

- When a warning applies to the window on screen (the same test as the map's warning row, `warningsForMapWindow`),
  every region label whose region has covered places gets a line under its name (and under any "STOOD DOWN · …" line):
  the warning's short text chip (`cardMarker`'s text, e.g. "Yellow rain", in `levelClasses`) and "9 of 31 places" in
  quiet mono. Two warnings on one region: both chips on one line, most severe first (`compareWarnings`), with no count
  line (the counts go in each chip's accessible name). Regions without covered places show nothing new. It appears and
  goes with the window, exactly when the warning row does.
- Data: WW1's `regions[{id, name, placeCount}]` gains **`totalPlaces`**, the region's enabled places (served, shared,
  computed in `WarningRegions` from the same enabled list), so "N of M" is a served fact and never a client count.
- Accessible name of the region label adds "Yellow warning of rain covers 9 of its 31 places".
- Compliance: text chips only, the level colour on the chip and nowhere else; the label stays at the region's existing
  label position (nothing draws or implies the area); the attribution is on screen in the warning row's footer.

### 17.2 WG2: the Where row is the lens door (one press)

- The collapsed warning box gets a second full-width row, a **sibling** of the disclosure button (not inside it):
  `The Lake District, The Yorkshire Dales   23 places   [Show on map]`. The toggle is a chip with `aria-pressed`
  (C5) that turns WW3's lens on and off for the whole warning. Region names wrap (never truncate); the count and the
  toggle never wrap. On a phone it is the same full-width row with a 44 px target.
- It replaces WW2's collapsed meta line (and its sr-only ", covers …" text moves to the row).
- When on: the row tints, the toggle shows pressed, and the WW3 strip shows as now. Pressing again or the strip's ✕
  clears it; **Back** keeps §16.6's rule (one Back closes the map and the lens together; the lens is not a Back layer).
- When the reader's filters hide covered places, the count reads "23 places · 5 hidden", the same number as the strip.
- The expanded text's "Pick out these N places" stays as a second door.

### 17.3 Also

- Map Legend gains one line: "Hatched: a region stood down for this window. Not a weather warning." `map.html` gets the
  same sentence. The hatch itself is not restyled.
- Guide: `weather-warnings.html` "Where a warning applies" (region chip and "N of M places"; "Show on map" from the
  row); `map.html` near L160 (region labels; the hatch sentence). Retake `warn-map-chips.webp` and `warn-places.webp`,
  add `warn-region-label.webp`, from the seeded E2E backend at 2×.

### 17.4 Review amendments (2026-11-30; two lenses: style guide and controls, map mechanics and a11y). These supersede §17.1–§17.3 where they differ.

1. **Region labels stay visual only.** The label layer is `aria-hidden` and click-through (`MapLabels.jsx`), and unhiding it would put ~16 nodes in the reading order. The spoken sentence ("Yellow warning of rain covers 9 of its 31 places in The Lake District") lives in the Where row (sr-only text inside it), not on the label.
2. **WG1 is best-effort; the Where row is the guaranteed carrier.** Region labels exist only below zoom 11.2, are built from the filtered pool, and can be dropped by the greedy placement. The row, rendered whenever the warning applies, always names every covered region. Covered-region labels do **not** skip the budget. Test: a covered region whose label is dropped is still named in the row. Test: a covered place chip still places beside a 3–4 line region label.
3. **The chip names every type.** New `regionChipText(warning)` in `utils/warnings.js` returns the level word plus every type ("Yellow rain, wind"), one chip per warning. `cardMarker` (first type only, folds to "+N") is not used on labels.
4. **Counts stay visible with two warnings.** One line per warning, most severe first (`compareWarnings`): `[Amber wind] 3 of 31` / `[Yellow rain] 9 of 31`. "N of M" is always shown; it is what says the area is not the whole region.
5. **M is served, never client-derived.** `WarningDto.Region` gains `int totalPlaces`: enabled places in that (enabled) region, from the same `enabledById` map in `WarningRegions.of`. Role-free, ETag-safe; Lite sees the same M. Labels join served regions by **name** (`loc.regionName` = `RegionEntity.getName()`, as `lensCoverage` already does); add a test pinning that equality.
6. **The label body gets a warning line in all three variants** (plain, stood-down, picks), after the existing lines. Add `data-warn` on the label and release the `[data-tiny]` 90px clip for it exactly as the picks and stood-down variants do (CSS test like the picks one). The chip opts out of the base label's `uppercase`, `.6` ink and kicker size. The Yellow chip gets a dark 1px edge so it never merges into warm heat.
7. **No dimming on a level chip.** No fade reaches region labels today (the Ask, topic and warning fades target `.wf-maplab-chip`); pin it with a cascade test.
8. **3.1c:** suppress `data-hot` (the brighter "hottest region" ink) on a region carrying an Amber or Red warning. Add this to the open 3.1c owner question in the PR body. "STOOD DOWN" beside a chip is consistent (both negative) and stays.
9. **Amend the WW3 compliance test on purpose** (`MapViewWarningLens.test.jsx`, "level colour on the warning chips only"): the allowed set becomes the row chip, the strip chip and region-label chips; assert no level colour on the label body, the Where toggle or the row tint (the tint is neutral).
10. **Where row mechanics.**
    - Hidden count: MapView builds `Map<warningId, hidden>` over `mapWarnings` with `lensCoverage` + `hiddenByFilters` and passes `hiddenById` to `MapWarningChips`; it equals the strip's number when the lens is on.
    - MapView passes `lensWarningId` / `lensRegionId` down. `aria-pressed` = `warnFilter?.warningId === w.warningId` (pending included; a region-narrowed lens counts as pressed). Pressing a pressed toggle clears the lens; pressing another warning's toggle replaces it.
    - The toggle path neither collapses the open row nor moves focus (focus stays on the toggle). The existing "Pick out these N places" path keeps its focus-to-strip behaviour.
    - Region names keep WW2's two-names-plus-"+N" cap (`regionsSummary`), and wrap rather than truncate; count and toggle never wrap.
    - The toggle opts back in to pointer events inside `.wf-map-chrome-tl` (which is `pointer-events: none`).
    - Moving the sr-only ", covers …" text out of the disclosure button changes its name: update `MapWarningChips.test.jsx` on purpose.
    - Toggle label stays the owner's "Show on map" (no chevron beside it, so C3 holds; C5 chip with `aria-pressed`).
11. **Chrome height.** Re-run `scripts/measurements/label-obstacle/` and check 390×844 with three warnings plus the strip; the attribution footer must stay on screen there (render it before the expanded text if it falls under the peek sheet).
12. **Legend line** shows whenever the hatch does, not only when a warning applies.

### 17.5 Built (WG1 and WG2, one PR)

Built as §17.4 amends it. Two deliberate readings: the Where row's "N hidden" is the whole warning's `hiddenByFilters` count (so a region-narrowed lens, whose strip counts only that region, can read a different number from the row), and `MapView` passes only `lensWarningId` to the row (a region-narrowed lens counts as pressed, so `lensRegionId` is not needed). The count line reads "9 of 31 places" for one warning and "9 of 31" when a region carries two or more; "9 places" when an older payload has no `totalPlaces`. The label-obstacle instrument (`scripts/measurements/label-obstacle/`) no longer builds on `main` (its harness imports the deleted `MapLandingCard`), so the chrome and placement were measured on the real app instead: the warning box grows the top-left group by about 34 px on a laptop and 45 px on a phone. Reference: `reference/weather-warnings.md`, "What is under a warning, at a glance".

### Amendment (owner, 2026-12-31): the map's chips say "Warning: rain"

The map's phone chip and the region label chip no longer print the level word ("Yellow rain" read oddly, and with snow
it read "Yellow snow"). They print the card marker's words: the phone chip `Warning: rain` (`shortWarningText`, shared
with `cardMarker`), the region chip `Warning: rain, wind` (every type), and `Warning` with no type. This supersedes §17.4
item 3's "level word plus every type" and the "Map chip keeps 'Yellow rain'" note above. The fill still shows the level,
every spoken name keeps the level (the phone row is named "Warning: rain, yellow": the printed words first, for WCAG 2.5.3,
every type, then the level; other names read "Yellow warning of rain"), and the full rows, the opened warning and This week's lane are
unchanged.

## 18. The map's warning becomes a chip in the chip row (WC1; owner, 2027-01-01)

The open box under the map's toolbar (about 190 px on a laptop, more on a phone) repeats what the region labels already
say. It goes. Each warning is a chip beside Filters and the topic chips; its full text opens from the chip; the credit
moves to the map's credit bar. No flag, one PR. This supersedes the map parts of section 17.2 and of
`map-warning-row-plan.md`. Never a see-through panel: the words must stay readable over the heat.

### 18.1 The chips

- One chip per warning that applies to the window (`useMapWarnings`, unchanged), in served order, never merged. Chip =
  `WarningChip` exactly as worded today ("Yellow warning of ice"; `compact` "Warning: ice" on a phone, with the level in
  its spoken name) + `validityCompact` (spoken "valid ... UK time") + the shared chevron (C3). Opaque surface, pill,
  `--h-chip` high (at least 44 px target on a phone).
- **Laptop and tablet:** inside `MapToolbar`, after Filters, before the topic chips, as flex items of that wrapping row.
- **Phone:** there is no toolbar and the topics are a right-hand column, so the chips are a wrapping row of their own in
  `.wf-map-chrome-tl`, where the box was. Nothing scrolls sideways at 320; a long type wraps inside its chip.
- **"+N more":** every chip is drawn unless the chips take more than two lines at the row's measured width; only then do
  `visibleWarnings` (3, or 2 on a phone) and `moreLabel` apply, and the button shows the rest in place. Measured in a
  layout effect, re-measured only when the width or the warning ids change, so it cannot loop.
- **Stale feed:** the stale line is a safety admission, not part of the box. It stays as one small line under the chips
  whenever the feed is stale (with no warning, exactly the line of today).

### 18.2 The popover

- The chip is the button: `aria-expanded`, `aria-controls` while open. The popover follows its chip in DOM order so Tab
  goes into it, hangs under the chip and is clamped to the map's room (`--wf-room-w`, as the toolbar's menus are). It is
  absolutely placed, so it never changes the height of `.wf-map-chrome-tl` (no re-pan, no label re-layout from the
  group); it declares itself a label obstacle (`data-map-obstacle="box"`) as Filters' panel does. Opaque surface, scrolls
  inside, and stays clear of the peek bar and the credit bar.
- **Phone:** the same non-modal region, the full width of the chip row, hanging from it. No `BottomSheet`, scrim, Back
  layer or history entry.
- Contents, in order: the Where row (regions, "88 places · 21 hidden", Show on map) on every width; the full validity;
  **Issued** (new, 18.5); `WarningDetail`; the two Met Office links; the full footer (`ServedWarningFooter`, with this
  warning's own year).
- One open at a time (`openWarningId`). It closes on the chip again, on Escape (the existing rung), on a window change,
  and on a **tap** anywhere else, the map included. This is a deliberate exception to `useOutsideDismiss`'s "a press on the
  map dismisses nothing" (owner asked for it). A drag or pinch is not a tap, so the reader can still pan with it open. A
  press under a foreign modal never closes it (`mapForeignModal.js`).
- Focus returns to the chip, except when the tap put focus on another control.
- The lens is unchanged: Show on map keeps the popover open and the focus; "Pick out these N places" closes it and moves
  focus to the strip.

### 18.3 The credit, in the map's credit bar

- **Owner decision, 2027-01-01:** the credit must be visible whenever a warning shows. Neither the licence nor style guide
  v1.4 has an adjacency rule, so the credit bar is the place.
- While a chip, a region label's warning line or the lens strip is on the map, the Leaflet attribution begins with the
  served line, a link to the Met Office UK warnings page (new tab), then the tile credits. Done through
  `attributionControl.setPrefix`, which survives Leaflet's own redraws of the control (a basemap swap rewrites its
  HTML, so an appended node would vanish). `setPrefix` takes HTML: the served text and URL are escaped and the URL must be
  http(s).
- The credit line is never truncated, faded or behind a tap: on a phone it is a line of its own above the one-line,
  tap-to-expand tile credit, in readable ink on an opaque ground, wrapping rather than clipping. `.wf-map-chrome-bl` rises
  by the extra line while it shows.
- **It rides above whatever covers the foot of the map.** On a phone the place sheet and an open peek section stand over
  the corner; while a warning shows, the corner is lifted above them. Where a sheet covers the chips as well, no warning
  shows and nothing is owed.
- The lens strip drops its own footer (it existed for when the box was absent) and keeps only the stale line.

### 18.4 The year

- The credit carries the year the warning was issued, in UK time: `Met Office Weather Warnings © Crown Copyright 2027`
  for one issued at 00:30 on 1 January 2027, `2026` for one issued the evening before.
- Backend: one small class builds the line. `WarningDto` gains `attribution` (from `issuedAt`, else `modifiedAt`, else
  now); `WarningsResponse.attribution` is the latest year among the warnings served, or the current UK year with none. The
  configured `photocast.warnings.attribution` is **deleted**, so an old fixed year left in a production file is ignored.
- Client: the popover prints its warning's own line; the credit bar prints that of the latest-issued warning on show. The
  fallback before the first answer is built from the current UK date (`appNow()`), read when used, never at module load.

### 18.5 Licence checks (NSWWS Open Licence)

- **Issue time:** was missing from the map's text. The popover now says "Issued Thu 31 Dec, 10:12 (UK time)".
- **Link to the UK warnings page:** popover link, popover footer and the credit bar.
- **Disclaimer about delays:** was only implied in the terms. Added to the acknowledgements page.

### 18.6 Tests, guide, screenshots

- The test that the strip never shows without `warning-attribution` becomes: no chip or region label line without the
  credit in the credit bar.
- E2E at 1280, 390 and 320, both themes: no box under the chips, the map under them is clear (hit-tested), the credit is
  wholly inside the map and on top, including with a place sheet open on a phone.
- `map.html`, `weather-warnings.html` and the home page's map picture are updated. The pictures are local sample captures
  ("Example forecast."), dark with a light twin, until the release allows production ones. (Retaken from the live app on
  2027-01-02, v2.48.2; see `landing-screenshots-to-replace.md`.)

### 18.7 Review amendments (2027-01-01; two adversarial reviews). These supersede 18.1–18.6 where they differ.

**The credit's place**
1. **Phone: the credit is the foot of the map, and the sheets stand on it** (lifting it above them cannot work: a full
   place sheet stops 12 px under the chips). While a warning shows, the attribution control is measured and published on
   the pane as `--wf-credit-h`. On a phone the corner drops its `--psh` padding and sits at the very bottom at z 1360
   (above the peek bar 1120 and the place sheet 1350, below menus 1500; the `wf-attr-open` rule must not lower it);
   `.wf-map-peek` stands on it (`bottom`), both its max-heights subtract it, and the published `--psh` is the resting
   height **plus** it, so the place sheet, the fold split, the bottom-left chrome, the topic column, the peek target
   and `askPlaceCover` all follow. The tile credit's old 14 px slot above the peek bar is given back meanwhile, so the
   map loses about 14 px net. With no warning, every figure is exactly as before.
2. **Off the phone** the credit is its own block line, allowed to wrap (the docked panel's `nowrap` rule must not reach
   it), and `.wf-map-chrome-bl` and `.wf-map-scored-legend` rise by `--wf-credit-h`, so neither the legend nor the toast
   covers it. Panels fitted to the frame (`useFitToFrame`) subtract it from their room.
3. **Exception:** a layer over the whole map covers it, chips included: a phone's modal `BottomSheet` (Regions or Filters), the
   List dialog's scrim, and a tablet's Ask sheet. And on a short phone (under 620px tall) with the place sheet open, the tile
   credit's line goes and the Met Office line stays: the sheet covered the tile credit there before.
4. Ink and ground need rules stronger than the attribution's own `!important` 9 px ones. The prefix is saved and put back.

**The popover**
5. It hangs under the toolbar (or the phone's chip row), its left edge at its chip's, clamped to the room. Chip wrappers
   are `position: static` and `pointer-events: none`; chips and popover are `auto`. On a phone it may run over the topic
   column's 52 px. The group is raised to 1500 while it is open (the `:has()` list in `map.css`), else the legend, peek
   and place sheet paint over it. It uses `useFitToFrame`, with `--psh` off the foot on a phone.
6. It is excluded from `chromeBottom` (`useSheetPan.js`) and `placePanelObstacles.js`, which read any descendant of the group,
   so an open popover never pans the map. `chromeKey` gains `openWarningId` and the credit's height, so labels re-place.
   The lens's camera fit insets by the lower of the group and the popover.
7. **Mark:** a caret (C3: a caret opens a popover), not a chevron.

**Closing it**
8. One tap closes one layer. Bare map: a branch in the Leaflet ground-click controller (`onBackgroundClick`) closes the
   popover and leaves the selected place alone; Leaflet already drops a click after a drag. A place label or mark: closes
   and selects. Other chrome in the frame: a document `click` that ignores the chips, the popover and the Leaflet
   container. Outside the frame: `useOutsideDismiss` unchanged (Ask, guide and foreign modals stay exempt). Never a
   document `mousedown` for the map: it commits before Leaflet's click, so one tap would also deselect. Zoom and Home leave
   it open, as panning does.
9. Focus returns to the chip when it is on `<body>`, the pane, the Leaflet container (which takes focus on any press) or
   inside the popover. If the chip was remounted (the phone breakpoint), it is found by warning id.
10. "+N more" moves focus to the first revealed chip, and the open warning's chip is never collapsed.

**The year**
11. An updated warning keeps its first issue date in the feed (v3.0 of the recorded sample: issued 15 Nov, modified 16 Nov), so
    one issued on 31 December and updated on 1 January says 2026. The popover prints both: "Issued ..." and, when the
    warning is an update, "Updated ...".
12. One client helper, `creditFor(warnings, served)`, returns the served line of the latest-issued warning it is given. The
    popover, the credit bar and the map's place panel use it. This week and Further ahead keep the response's line.
13. Ask carries each warning's own line and prints the latest among the warnings its answer attaches.
14. `NO_WARNINGS` is a module constant, so its `attribution` becomes a getter.
15. The stale line is printed once: by the chips' row when it draws, else by the lens strip.

**From the review of the build**
16. The popover is never squeezed out on a short screen: it is at least 240px tall, or all the room between the map's top and
    the credit when that is less. It runs over the peek bar first, then up over the chip rows; never over the credit.
17. Its room and left edge are measured again whenever the toolbar or chip row it hangs from changes size ("+N more",
    topic chips arriving) and after the phone breakpoint remounts it. The two-line limit is judged again when the docked
    place panel or the topic column comes or goes.
18. When the poll withdraws the open warning with focus inside its popover, focus goes to the pane.
