# Night navigation: Sun | Night

Owner's handoff, 31 Dec 2026: `docs/design/night-nav/` (`PROMPT-A-server.md`, `PROMPT-B-client.md`, mocks).
**The prompts are the specification.** This plan adds what they leave open: the wire contract, the rules chosen where
they are silent, and who builds what. Where a mock and a prompt differ, the prompt wins.

## Findings that change the brief
- **No bug behind the missing astro window.** The job runs in the afternoon and writes that night and the next, so each
  morning only tonight is stored until that day's run. The recording was made before that day's afternoon run; once it had run, production
  served 264 rows for 1 Jan. A1 confirms this in code and pins it with a test; there is no separate fix to make.
- **Same effect at four nights.** Each morning the fourth night is "Not scored yet" until the afternoon run. The owner's
  number (four) and that state's copy both stand. Reported to the owner, not changed.
- **No extra Open-Meteo cost expected.** `fetchForecastBatch` sends no `forecast_days`, so it returns 7 days. A1 proves it.
- **`DECISIONS.md` does not exist.** Decisions go in `docs/engineering/reference/architecture-decisions.md`.

## Contract 1: `GET /api/nights` (A2 serves, B reads)
Bearer, every role. Optional `origin` = away region id, resolved as `/api/user/settings/reach-verdicts` does (400/404 alike).
Personal (drive times, picks), so `no-store`, never in `HttpCachingConfig`'s list, and pinned by
`HttpCachingConfigTest.personalDataPathsAreNeverFiltered`.
```json
{ "currentNightEndsAt": "2027-01-01T07:10:10Z",
  "nights": [ { "date": "2026-12-31", "nightStart": "…", "nightEnd": "…",
    "nightEvent": { "kind": "AURORA", "label": "Aurora", "topicId": "AURORA:2026-12-31" },
    "darkSky": { "scored": true, "verdict": "MAYBE",
      "best": { "locationId": 1, "name": "Copt Hill", "rating": 5 },
      "byTier": { "45": { "verdict": "MAYBE", "best": null } },
      "order": [1, 7, 3] },
    "aurora": { "scored": true, "verdict": "…", "best": {}, "byTier": {}, "order": [] } } ] }
```
- **Nights:** the UK civil today and the next three, always all four, plus the running night first while it is before dawn
  (`AuroraForecastRunService.currentNight`). `nightStart`/`nightEnd` are UTC-naive like the astro rows', or null.
- **`darkSky`** is never null. Not scored: `scored: false`, `verdict` and `best` null, `byTier` `{}`, `order` `[]`.
- **`aurora`** is null without a stored night (best at least `MIN_OFFERED_NIGHT_STARS`) or live non-simulated alert. For a LITE
  reader it is **always null** (aurora ratings are Pro); `nightEvent` still says AURORA, which places the Pro door.
- **`order`** is every rated place, rating first then the tie-break, so the List and the header share one order and the
  client sorts nothing. `best` is its first entry.
- **Tie-break:** `skyBrightnessSqm` descending (missing last), `bortleClass` ascending (missing last), the reader's drive
  minutes ascending (missing last; from `origin` when away; not read for LITE, since drive time is Pro), name, id.
- **`byTier`** keys are `ReachVerdictService.TIERS`, with that service's in-reach rule. `{}` with no measured drive, and for LITE.
- **`verdict`** (the prompts want "the night's verdict" and define none): the rule sunsets follow. Region means banded by
  `BriefingRatingStats`, `VerdictSampleGate` applied over the scored roster, the top region's word. Values are `DisplayVerdict`.
- **LITE picks:** a place outside the reader's picks (`LitePickShaper`) never appears in `best` or `order`, nor counts in the verdict.
- **`nightEvent`:** AURORA > METEOR > NLC, at most one, from the served hot topics plus stored/live aurora nights. Labels
  "Aurora", "Meteors", "Noctilucent cloud". `topicId` is `type:date`, null when no topic is served. Simulations never count.
- No `confidence` is served for a night, so the header prints none ("where served").

## Contract 2: the hot topic
`showerName` (nullable string), METEOR only, omitted elsewhere. `glance` unchanged.

## Contract 3: interests on `GET /api/user/settings`
Adds `nightSkyEvents` (default true), `darkSkyNights` (default false), `interestsAsked` (boolean).
`PUT /api/user/settings/interests` `{nightSkyEvents, darkSkyNights}` (both required, else 400) saves both, sets asked, answers
the settings. `PUT /api/user/settings/interests-dismissed` (no body) sets asked, changes nothing else. Every role.
Columns are `updatable = false` with scoped updates. Migration V253, existing users: true, false, not asked.

## Client model (B0)
Internal event types stay `ASTRO` and `AURORA`, so ratings, Ask, routes and doors keep their keys. What changes is the list:
- `utils/mapSequences.js`: `sunRows(events)`; `nightRows({nights, interests, layerByDate})`, one row per night, `id`
  `night:<date>`, `kind` and `eventType` those of the layer on show (AURORA when offered, unless Dark sky was chosen), with
  `nightEvent`, `scored`, `verdict`, `best`; `switchTarget({mode, activeRow, lastSunRow, …})`; `nightSegment(nights, date)`.
- `api/nightsApi.js` and `hooks/useNights.js`: one fetch, shared by This week and the map, refetched with the briefing.
- The High-water row is a Sun row. A past window is a Sun row. An ended night leaves the list (D-14).
- "Showing dark sky for this visit" (quiet-week link) and the layer choice are component state, never stored.
- Ask, an address (`#map/<date>/night`) or a card landing on a night puts the map in Night, even for a reader whose interests hide that night.

## Slices
| Slice | Owns | Lands |
|---|---|---|
| **A1** four nights | `AstroConditionsRefreshJob`, `AstroConditionsService`, `AstroCycleCoverage`; Ask must see the same nights as now (Ask is out of scope) | PR to `main` |
| **A2** nights endpoint, `showerName` | new `NightsController`, `service/nights/*`, DTOs, `MeteorHotTopicStrategy`, `HotTopic` | PR to `main` |
| **A3** interests | `UserSettings*`, `AppUser*`, V253 | PR to `main` |
| **B0** client foundation | the three new modules above and their tests, nothing wired | integration branch |
| **B1** "What do you shoot?" | postcode prompt, `UserSettingsModal`, `settingsApi` | integration branch |
| **B2** switch and arrows | `WindowControl*`, `mapEvents`, `useMapWindow*`, phone picker row and bottom bar, history | after B0 |
| **B3** Night view | surface theme, heat ramp, layer chips, meteor line, notes, header, List, Sun-map removals | after B0 |
| **B4** This week cards | `fourDayTiles`, `WindowGlanceLanes*`, `mapDoor` routing | after B0 |
| **B5** guide, landing, screenshots, e2e, docs | `landing/`, `e2e/`, reference docs | after B1 to B4 |

Part A is three independent PRs. Part B is **one** PR from the integration branch, because a half-built switch would leave `main`
unreleasable. It opens when A1 to A3 are merged. Sonnet writes the code; the planning session reviews every slice.
A slice edits only what it owns; a change needed elsewhere is reported, not made.

## Not in this change
Scoring, thresholds, prompts, Ask, and sunrise and sunset maps beyond removing the Aurora chip and caption.

## Amendments from the plan review (31 Dec 2026)

### Interests (A3, B1)
**A3**
- `AppUserEntity` is a Lombok builder: `nightSkyEvents` needs `@Builder.Default = true` and a `columnDefinition` default (H2). V253 uses
  `BOOLEAN NOT NULL DEFAULT TRUE/FALSE`. "Asked" is a nullable `interests_asked_at`, no backfill; the wire keeps `interestsAsked`.
  Test the defaults through `UserService` creation, not only a migrated row.
- `/home` and `/postcode-prompt-dismissed` do **not** set asked (an old client keeps working); pinned by a test.
- `E2eRoleUsers` stamps asked, or every signed-in e2e spec meets the prompt.

**B1** also owns `useReaderSettings`, `usePostcodePrompt`, `AppOverlays`, the settings wiring in `App.jsx`, `SettingsDialogHost`, `SettingsBody`,
`RegisterPage`'s home step and the e2e `global-setup.js` (dismisses interests for admin).
- `useReaderSettings` whitelists fields: add all three to it and to its change test; expose `interests` and `interestsDue`. Neither the home nor the drive counter moves.
- Due only when `interestsAsked === false`; a missing field never prompts, and missing interests read as events on, dark sky off.
- The prompt is keyed on the two due flags, never on `homePostcode`:

| Postcode due | Interests due | Shows | Save | Not now |
|---|---|---|---|---|
| no | no | nothing | | |
| yes | no | today's prompt | home | postcode dismissed |
| no | yes | interests alone, own heading, no postcode or Pro line | interests, always enabled | interests dismissed |
| yes | yes | both in one dialog | interests, then home if looked up, else postcode dismissed | both dismissed |

- In the last row Save is enabled once a place is found or a box has changed. Which sections show is latched when the prompt opens. Save sends
  interests first, then home, in sequence; a failure keeps the prompt open, names the failed half and retries only that. "Not now" attempts both
  dismissals independently and always closes. Both new PUTs use the existing 10 s timeout.
- Registration: the boxes join `HomeStep`, state held in `RegisterPage`. Save writes interests and home; "Skip for now" writes both dismissals. A finished
  registration opens the app with no prompt.
- Settings: the pair goes through one `settingSaveQueue` line and reverts to the last confirmed pair; the opening read never overwrites a pending choice.
