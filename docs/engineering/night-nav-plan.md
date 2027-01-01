# Night navigation: Sun | Night

Owner's handoff, 31 Dec 2026: `docs/design/night-nav/` (`PROMPT-A-server.md`, `PROMPT-B-client.md`, mocks).
**The prompts are the specification.** This plan adds what they leave open: the wire contract, the rules chosen where
they are silent, and who builds what. Where a mock and a prompt differ, the prompt wins.

## Findings that change the brief
- **The missing astro window has two causes.** Timing: the job runs in the afternoon and writes that night and the next, so each
  morning only tonight is stored until that day's run (production served 264 rows for 1 Jan once the 31 Dec run had finished).
  And a client bug: `useAvailableNightDates` asks for the dates once per page load, so a map opened before the run never learns of the new
  night. A1 pins the first with a test; B0 fixes the second. The recording cannot show which one it caught.
- **Same effect at four nights.** Each morning the fourth night is "Not scored yet" until the afternoon run. The owner's
  number (four) and that state's copy both stand. Reported to the owner, not changed.
- **Open-Meteo.** `fetchForecastBatch` sends no `forecast_days`, so it returns 7 days, enough for the fourth dawn. The cost risk is a null
  hour on a later night forcing refetches; see A1's amendments.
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
      "byTier": { "45": { "verdict": null, "best": null } },
      "order": [1, 7, 3] },
    "aurora": { "scored": true, "cloudAssumed": false, "verdict": "…", "best": {}, "byTier": {}, "order": [] } } ] }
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
| **A1** four nights | `AstroConditionsRefreshJob`, `AstroConditionsService`, `AstroCycleCoverage`, `ask/AskNightsBuilder` (to keep Ask unchanged) | PR to `main` |
| **A2** nights endpoint, `showerName` | new `NightsController`, `service/nights/*`, DTOs, `MeteorHotTopicStrategy`, `HotTopic` | PR to `main` |
| **A3** interests | `UserSettings*`, `AppUser*`, V253, `E2eRoleUsers` | PR to `main` |
| **B0** client foundation and all wiring | `MapView.jsx`, `WindowFirstMapPane`, `useMapDateDomain`, `mapEvents`, `useMapWindow*`, `useMapNight`, `useNightAnswers`, `useMapAsk`, `usePlanDoor`, `mapWindowRows`, `api/nightsApi`, `useNights`, `mapSequences`. Exposes one `nightNav` object (mode, `modeRows`, `allRows`, active night, layer, setters) to stub `SunNightSwitch` and `NightChrome` | integration branch, first |
| **B1** "What do you shoot?" | see the interests amendments | integration branch |
| **B2** switch and arrows | `WindowControl*`, `useWindowControl`, `windowControlModel`, `mapBarProps`, `MapPhonePeek`, `MapPeekSheet*`, `mapPhonePeekProps`, `mapPeek`, `SunNightSwitch` | after B0 |
| **B3** Night view | `NightChrome`, `mapHeader`, `useMapHeader`, `useMapField`, ramps, legend, List, topic chips | after B0 |
| **B4** This week cards | `fourDayTiles`, `WindowGlanceLanes*`, `mapDoor`, `mapOpenRequest`, `useMapDoors`, `useMapHandoffs`, `useShellWeekDoors`, `shellTables` | after B0 |
| **B5** guide, landing, screenshots, e2e, docs | `landing/`, `e2e/`, reference docs | after B1 to B4 |

After B0, only the planning session (through a Sonnet agent) changes `MapView.jsx`. B4 emits `{night: {date, layer}}`, which B0 consumes.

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

### Four nights (A1)
- **Ask must not change.** It reads "tomorrow" straight from the table, so every morning it would see a night it does not see today. In
  `AskNightsBuilder.astroNight`, before taking the latest generation, drop rows whose date is after the UK date of `runTimestamp` plus one. Test: a next-day
  morning snapshot holds tonight only, and after the afternoon run holds both; the version string follows.
- **Reusing a held forecast** is decided on the first two nights, as now. Nights 3 and 4 are scored from it under the existing rules and never cause a
  refetch. Test: a null on night 4 makes no fetch and tonight is still scored.
- **SKIPPED** needs all four. When nights 1 and 2 are fresh, the fallback scores only the missing nights and dispatches no Ask precompute.
- **Evening path:** a night with no stored rows is written only when every enabled dark-sky place was scored.

### `GET /api/nights` (A2): these replace Contract 1 where they differ
- **AURORA event** exactly when the date is in `AuroraNightsService.offeredNights()`. A served AURORA topic (which can fire on forecast Kp alone) never
  creates the event; it only supplies `topicId`.
- **Before dawn** the briefing no longer holds the running night's topics. For a running night dated before UK today, detect METEOR and NLC for that date
  directly, gates unchanged; `topicId` null if not served. Do not widen the briefing's range. Test 02:00 on 4 Jan 2027.
- **Verdict:** a scored night never serves AWAITING. No region through the sample gate: UNRATED. Regions rank by gate passed, mean, name. Places with no
  region are in `order` but do not vote. A tier with no place in reach has null `verdict` and null `best`.
- **Triaged (overcast) aurora rows** count as examined and are left out of the rated count and the mean, as triaged sunset slots are; a region at least
  half examined with nothing rated is STAND_DOWN. They stay in `order` as 1.
- **LITE:** `darkSky.verdict` is over the full roster for every role (verdicts are free); picks filter only `best` and `order`.
- **Away (`origin`):** `verdict`, `best` and every `byTier` entry cover the origin region only, as the Sun header does. `order` stays roster-wide, so `best`
  is its first entry in that region.
- **Current night's aurora:** stored stars per place, else live, read once through `AuroraStateCache.realAlertView()` with an alert-worthy level. A live
  alert with no rows yet is `{scored: false}`, not null.
- **Reads:** the location-fetching queries (or one date-`IN` form), enabled Bortle-rated places only, reach read once; a test caps the statement count.

### Navigation (B0, B2)
- **Two lists.** `allRows` (Sun and every night) serves place cards, topic grid, empty states, verdicts, tide next-fit, High-water expiry, doors and Ask.
  `modeRows`, with its own active index, serves the pill, arrows, dropdown, the peek's windows and "Other windows/nights". "Is better" uses `allRows`, in Sun only.
- **Night rows match by date only.** Doors and Ask resolve against every served night, whatever the interests, and set layer and row together.
  `eventType` is the only store of the layer on screen; `layerByDate` only remembers choices. An AURORA request falls back to dark sky when `aurora` is null.
- **Row shape:** `nightRows` also takes `todayStr`, `forecastDates` and the formatter, and emits every field the old `nightRow` did (`bestRating` a number,
  `best` separate). `switchTarget` reads `nightDate`, never `App.date`.
- **Mode is explicit:** `sun` or `night`, plus `nightEmpty` (event-only reader, nothing on), which paints no heat or rating and has its own title. The switch is
  drawn outside `WindowControl`'s "no events" return.
- **Running night for every role** from `currentNightEndsAt` and the first served night, fed to `useMapDateDomain`, `useMapWindow` and `isForwardableRow`, and
  to the clock ticks. LITE keeps the running night until dawn; this closes O-21.
- **Freshness:** `useNights` refetches with the briefing, on focus, and every 5 minutes while visible (`useVisiblePoll`), because astro scoring finishes after the
  briefing is published. It replaces both availability lists on the map, and a per-night revision joins the answer and preview fetch keys.
- **Staying put:** when an alert ends, Night moves to Dark sky on the same night and says so. The aurora auto-jump goes. A map with no solar rows at all is the
  one exception to "opens in Sun".
- **Reopening** the map with no named window resets to the next Sun window and clears the visit-only choices.
- Arrow steps already replace history; add a regression test, not new history code.

### Aurora facts on `GET /api/nights` (A2)
- **`aurora.cloudAssumed`** (boolean): true when the served rating comes from a stored run made before that night became the current one (`runTimestamp`
  against the previous night's dawn), because such a run assumes half cloud. False for live ratings. The client cannot work this out from the date.
- **Stored first, live per place only where nothing is stored.** The Night field, labels, place card, List and header all follow it (the field reads live first today).

### Night view (B3)
- **List.** A new `utils/nightCard.js` builds the card the spot sheet needs (`key`, `eventType`, `when`, `kicker`, `time`, `reachMeasured`, `allSpots`), rating from
  the night's rows, drive from the active reach map, roster from `order`. The map passes it in the `openList` request, and the shell accepts it instead of
  requiring a `windowCards` hit. `planCardFor` stays solar. Night spots carry `serverRank` (index in `order`), which replaces `compareSpots`; the order statement
  gets a night sentence. `LIST_REASON.NIGHT` goes; an unscored reason joins. B3 therefore also owns `useShellMapList`, `shellSheetCard`, `ShellSpotList`,
  `WindowSpotSheet`, `WindowSpotCard`, `windowSpotBrowse`, `mapListReason`, `mapList` and the `WindowFirstShell` wiring for them.
- **Standout.** Pass `eventType` through the header, the night card and `WindowSpotCard`: an astro 5 is Worth it (N10), an aurora 5 is Standout. Aurora badges carry `data-night="aurora"`.
- **Not scored yet** comes from `scored` in `/api/nights`, never from an empty rows answer; a failed rows request on a scored night keeps its retry line. Dark-sky places
  (`isDarkSkyLocation`) are drawn unrated whatever the rating floor; drive and scope still apply. *(Amended 2027-01-01, owner: the subject filters, types and seasons, do not apply on any night.)* The old "not scored" line and the whole legend are hidden.
- **Dark base.** One `isNight` drives both switches (the surface theme and the CSS token block). The legend bar, its popover and the phone key use the surface ramp. Extend
  `nightMarkContrast` to the ordinary, unrated and outside marks and names on the dark base from a light page.
- **Lines under the chips** are always shown, from the night's served topic: `showerName` and `glance` for meteors; the aurora line on the Aurora layer only, with
  "cloud not forecast yet, rated as half cloud" when `cloudAssumed`. No served `glance`, no line. AURORA and METEOR leave the night's topic chips.
- **Header** reads `byTier[active tier]` for verdict and best together; a tier with no best prints its verdict and no place. Any, unmeasured and LITE use the top level.
  Rating floor, type, dark-sky and scope filters never change it; List applies them (not type: *amended 2027-01-01*, as above). `useNights` sends the active `origin`.
- **LITE door** shows on a night whose event is AURORA, labelled from that night's date. The door in the window list goes.

### This week cards (B4)
- B4 also owns `heatStripModel`, `useHeatStripModel`, `windowGlanceLanesModel` and `WindowFirstHeatStrip`.
- **A lane gains `nightDoor {date, layer}`**, checked after "watched" and before `mapDoor`, for AURORA, METEOR and the dark-sky card, whatever `glance.weather` says (Meteors has
  no map door today and falls through to the sunset). It speaks "opens the Map that night". NLC, SUPERMOON and LUNAR_ECLIPSE keep today's Sun route.
- **Night doors** match by date, enter Night, set the layer, and fall back to Dark sky if aurora is not served. While nights load, the door is held; if they fail, the night
  opens with a retry note. (B0 consumes this.)
- **Which best:** cards and header both read the active tier. The dark-sky card tests that same best (4 or 5).

| State | Aurora | Meteors | Dark sky |
|---|---|---|---|
| Loading, or failed with nothing held | as today, tappable | title only, tappable | none |
| Failed refetch | keep the last answer | keep | keep |
| Not scored | as today | "Not scored yet" | none |
| Scored, no best | as today | title only | none |
| LITE | opens Night on Dark sky, Pro door in the chip's place | best from their picks | from their picks, if opted in |

- The dark-sky card is a synthetic night lane: last in order, counted in the cap, absent on travel days and past columns, no almanac jump, with its own palette and icon entry.

### Tests, budgets, pictures (every B slice)
- Each slice fixes the specs its change breaks. B2: `map-basemap-swap`, `map-window-menu-icons`, `ask` (all in `e2e`), `KindChipAurora.test.jsx` goes. B4: `this-week-days`. B5 adds only the new walks.
- Every slice runs the five frontend commands and `check:entry`. `mapSequences` is imported only from lazy map code, Night CSS goes in `map.css`, card logic in a new util. No ceiling or suppression rises.
- **Pictures.** Locally made shots are retaken in the PR with the sample backend and `capture.mjs`, captioned "Example forecast.", dark only (the tool has no light mode).
  Pictures captured from production cannot be retaken truthfully until this is released: they are listed in `landing-screenshots-to-replace.md`, and no production picture is swapped for a sample without the owner.
  Production: `landing/map-phone`, and in `guide/shots/` `map-phone`, `map-split`, `map-sunset`, `open-map`, `warn-map-chips`, `warn-map-open`, `warn-places`. Local: `map-window`, `map-book`, `ask-on-map`. New: a Night map, a night card.
- **Guide pages:** `map`, `night-sky` (keep the ids `alerts` and `aurora-map`; the app links to them), `this-week`, `reading-the-forecast`, `index`, `settings`, `getting-started`. `landingGuideKeys.test.js` pins some night sentences.
- **Docs:** `reference/` `map-tab`, `aurora`, `plan-tab`, `architecture-decisions`, `roles-and-gating`, `api-endpoints`, `ask-photocast`; `screen-spec.md`; `map-tab-v2/README.md`; `night-words-plan.md`; `aurora-pro-door-plan.md`; `landing/README.md`.

### The switch's event name (B2, from the layout review; amends PROMPT-B's "at 320")
The name is drawn whole or not at all, never cut: the icon and "Night" stay, and the accessible name keeps the event.
- Desktop and tablet: the switch is at least 236px, which holds "Night · Noctilucent cloud", so the arrows never move.
- Phone from 440px: the same. 390 to 439: "Aurora" and "Meteors" whole (at least 184px), "Noctilucent cloud" dropped.
- Phone under 390px: no event name.
- The pill gives the width: where the control is 504px it shows day, sunrise or sunset, time and verdict word (see the amendment below).

**Amendment, 2027-01-01 (owner: the switch was "massive" and unbalanced, and the window button did not say sunrise or
sunset).** This replaces the four bullets above except the last.
- The switch reads **Day | Night**. The code still calls the first mode `sun` (`mode === 'sun'`, `data-option="sun"`,
  `SunNightSwitch`, class names, addresses), so no link or stored state changed.
- Its two segments are equal, each as wide as the icon and "Night" need (about 67px, 51px under 360px), and the same
  whatever the night holds, so the arrows still never move. The event's name is drawn at no width: its icon takes the
  moon's place, and the accessible name ("Night, aurora forecast tonight") and the segment's `title` say it.
- A Day row's pill draws a sun-up or sun-down glyph against the time at every width, and the word ("sunrise", "sunset")
  after the day on every wide layout. The phone, which draws no day, puts the word ("Sunrise") on its own line over
  the time, with the Past tag beside the time on a past window; the glyph gives way before the word is cut (under
  375px, under 440px on a past window, which under 375px gives up its chevron too). All are `aria-hidden`: the pill's
  name says the kind once, at its head, as before.
- A 504px control now leaves about 293px for the pill, which holds "Wednesday sunrise", the time and the widest verdict
  word. The verdict's region, scope and rated count return from a 560px slot, the pick medallion from 640px.
