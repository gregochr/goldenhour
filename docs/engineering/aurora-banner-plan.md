# Aurora alert banner — field thumbnail on desktop, glow strip on phone: implementation plan

**Source**: the design bundle vendored at `docs/design/aurora-banner/` — `README.md` (the spec) and
`Aurora Alert Banner.html` (the design reference). `docs/design/aurora-banner/VENDORING.md` records
what was copied and what was not. Read the spec before any phase; **this document is the *port*
plan**: what the codebase already has, what is genuinely new, where the spec and the code disagree
on purpose, and how the work cuts into single-session phases for **Sonnet** sessions. It follows
`docs/engineering/aurora-heat-plan.md` in shape, and depends on that series (A1–A6, all merged
2026-10-11) for the aurora ramp, the kernel's ramp injection and the corrected viewline.

**The one-sentence version.** The aurora alert banner escalates amber → red today, colours that
mean "marginal / stand down" everywhere else in PhotoCast; an aurora storm is good news, so
severity moves onto the aurora ramp, the banner gains a 96×118 thumbnail of tonight's aurora field
(Kp and a nine-step meter in the same slot until per-location scores exist), and on a phone it
collapses to a 56px glow strip.

**The one-paragraph correction.** The spec is right about the design and approximately right
about the code; §1 lists where it is not. The two that change the build: (1) the kernel's ramp and
bloom injection the spec says to "build first or confirm" **has landed** (`utils/heatField.js`
takes `opts.ramp`/`opts.bloomRGB`; the ramp is `utils/auroraRamp.js`, whose stop 3 is `#1F7F78`,
not the spec's `#22867E` — an owner decision, aurora-heat §5 Q3), and the geometry helpers the
spec calls `HeatField.bbox` live in `utils/heatGeometry.js`; (2) `AuroraBanner` is mounted in
`App.jsx` **outside** `WindowFirstBriefingProvider`, which is where the planning area
(`heatSpots`, `reachById`, `origin`) lives — so "framed to your planning area" and "ties → shorter
drive" need the banner brought inside that provider (§4 D1), not a new data path. Everything else
the thumbnail needs — lat/lon per rated location — already rides the two aurora score payloads.
No backend change anywhere: `hexColour` stays on the API, unread.

**Cadence per phase** (CLAUDE.md "UI Work — Review Cadence"): build → tests → adversarial review of
the diff (~6 prosecutor lenses + one refuter per charge, all **read-only**) → fix survivors →
commit → push → PR → CI green → Codex clean → squash-merge. Frontend gate before any push:
`npm run lint && npm test && npm audit --audit-level=high && npm run build`, gated on **exit codes,
never on a grep of the output**. Every phase adds a `changelog.d/YYYYMMDD-<slug>.md` entry (never a
direct `CHANGELOG.md` edit) and appends its own row to §0 in the same commit. Paste the relevant
section of THIS plan and the spec into every review agent's prompt — review agents cannot see
untracked context, and must never write to the working tree.

**Autonomy note (2026-10-12).** This series runs overnight on the owner's instruction, with no
owner interaction unless genuinely blocked. Decisions a session would normally ask about are taken
here in §4 and named as such. The one the spec reserved for the owner — enabling the viewline —
**the owner answered the same evening** (§4 D4: A6 is fixed and deployed, the line ships ON).
Sessions never tag and never run `release.sh`.

**Check open PRs first.** `gh pr list --state open` and grep the titles for *aurora*, *banner*,
*viewline*. Checked 2026-10-12 at plan time: **no overlap** (#843 is a CLAUDE.md facts PR; #815 a
measurement doc). The stale remote branch `claude/aurora-banner-inconsistency-b2c6a3` is the
already-merged #1056 work (topic dating), not this feature.

---

## §0 Status

**Status: ✅ SERIES COMPLETE — B0 #1120, B1 #1121, B2 #1122 merged 2026-10-12, B3 #1124 merged 2026-10-13 (the viewline-enabled amendment was #1123), B4 follow-ups on branch `fix/aurora-banner-followups` (2026-10-13). Released: B0–B3 in v2.26.6, B4 (#1156) in v2.27.1. Nothing seen in a browser by anyone — §8 is the owner's checklist.**
Phase log (every phase appends its own row in the same commit as
its code; the `PR` column names the PR, not a SHA, because the repo squash-merges):

| phase | what | PR | notes |
|---|---|---|---|
| B0 | vendoring, this plan | — | this document |
| B1 | severity on the aurora ramp; banner ≥640 with the Kp slot; glow strip <640; `breathe`; CSS block | #1121 (merged 2026-10-12) | built 2026-10-12, presentation only. Deviations, each deliberate: (1) breathing is STRONG-only, per the spec's table (§1 #10 corrected); (2) the when-line, the strip's second line and the pending label use `--color-plex-text-secondary` (6.7:1), not the spec's `.42` muted bone (3.5:1, under AA) — the same call as stop 3, reversible in three declarations; **owner decision, 2026-10-13 (§4 D16)**; (3) the CSS block sits BEFORE the Ask block with an end marker (two Ask CSS tests slice to end of file); (4) the strip's simulated door reads `Scores →`, not `Map →` (it goes to `#manage`); (5) keyboard activation ignores a key pressed on the dismiss button (Enter on ✕ used to open the map as well); (6) extra `data-testid`s (`-pill -when -best -thumb -slot -kp -meter -bar -strip-headline -strip-detail`) and a `position: relative` on the thumb slot for B3's label; (7) `AuroraStatusContext.test.jsx` lost its viewline-request observable (the banner no longer asks; B3 may count it again). Open for the owner, unchanged from the old banner: the root is `role="alert"` + `tabIndex` + key handler with a plain-text CTA (spec-mandated; a real button/link CTA is a separate call), and a layout swap at 640px remounts the alert node. In the strip, `clip-path` clips its own `box-shadow` (spec-faithful) — look at the glow in the browser check (it clipped, by the CSS rules; **fixed at B4**, unseen) |
| B2 | `useAuroraScores`; the lazy field thumbnail; the best line; App brings the banner inside the briefing provider | #1122 (merged 2026-10-12) | built 2026-10-12, frontend only. New: `hooks/useAuroraScores.js`, `components/AuroraFieldThumb.jsx` (lazy), `utils/auroraBannerScores.js` (pure: `ratedFromLive/Stored`, `areaField`, `bestOf`, `isRealAlert`). Deviations, each deliberate: (1) the score read treats a body that is not a list as a FAILED read (null), like a rejection, and a stored run with rated rows serves when the live read failed — an empty answer from one source never blanks a held field unless both answered; (2) the ready line says `N dark-sky sites` (not `N sites clear`) when triage has not run, and `Best: X 4★` alone when the status counts no sites; (3) a star rating is spoken as `N stars` (glyph `aria-hidden`, `sr-only` word — NVDA does not speak U+2605, the repo pattern in `WindowSheetDialog`); (4) the strip's ready line puts the site NAME in a shrinking ellipsis span and the rating in one that never shrinks (`.wf-aurora-strip-l2-best`), so a 320px phone keeps the answer; (5) the hook is handed `null` once the banner is dismissed at its level, so a dismissed banner asks for nothing; (6) the provider lift moves `PlanErrorBoundary` OUTSIDE App's `<main>`, so its fallback now carries its own `<main className="px-4 py-6 flex-1 min-h-0 overflow-y-auto">` (two review lenses caught the lost landmark and inset); (7) `ALERT_WORTHY` lives in the util and is mirrored by hand in `MapView` (not touched, §6); (8) the three test files that mount the real banner got `getAuroraLocations`/`getAuroraForecastResults` mock entries. **Bundle check**: the plan's `grep -l geoMercator dist/assets/index-*.js` is VACUOUS (d3 is minified: it finds nothing in the `heatField` chunk either); the real check is that the entry chunk's static imports and `index.html`'s modulepreloads exclude the `heatField`/`geo` chunks (they appear only in the lazy `__vite__mapDeps` list). Accepted, named: `field` is rebuilt (and the canvas redrawn) on every poll even for identical rows; the D8 area is the whole roster until the reach fetch lands, so `Best:` can name a far site and re-settle; a failed lazy chunk is not retried until reload; `role="alert"` re-announces once on the pending→ready swap (plan §5). **For B3**: do NOT put the whole `viewline` object in the thumb's `[points, fit]` effect deps (it is a fresh object each poll) — depend on `lineLat` and read the rest through a ref, capture the 2d context in the same callback as `drawGeo`, wrap the line in `ctx.save()/restore()`, and use `isRealAlert(status)` for the viewline gate; `onProjection` hands over a d3 projection (a function — `setP(() => p)`), and the B3 spec has no `y0 < 0` case |
| B3 | viewline on the thumbnail, enabled (owner decision 2026-10-12); CLAUDE.md sweep; close-out | #1124 (merged 2026-10-13) | built 2026-10-12, frontend only. `AuroraBanner` calls `useAuroraViewline(viewlineEnabled)`; `AuroraFieldThumb` takes `viewline` and `kp` and draws the line itself after the field. Deviations, each deliberate: (1) the request is ALSO withheld below 640px (the strip has no thumbnail) and while the overcast gate hides the banner, beyond the brief's real-alert/undismissed/field-ready gate; (2) the third placement, `y0 < 0`, is §4 D15; (3) the effect is keyed on the scalar `lineLat`, not the `viewline` object, and the label's placement is recorded by the draw callback (the only place the projection exists) together with the latitude it was drawn for, so a poll that returns the same line neither redraws the field nor flickers the label, and a line that has moved is never worded with its old placement; (4) the line is drawn in the same callback as `drawGeo` on the context captured there, inside `save()` and a `finally { restore() }`; (5) `AuroraStatusContext.test.jsx` counts the viewline request again (an ended alert's stale answer must not re-enable it); (6) CLAUDE.md's aurora bullet names the banner as built; (7) B2's `onProjection` prop was REMOVED — B3 draws inside the draw callback and nothing else read it; (8) the overcast gate is one function (`hiddenByOvercast`) shared by the render and the viewline request. Mutation-checked by hand: both clamps and their thresholds, each of the five enable-gate terms, the scalar deps, the `restore()` and the label's Kp precedence each fail a test (with the score hook mocked, as the banner suite does; against the real hook `isRealAlert` and `!dismissed` are redundant with `field !== null` — a dismissed banner hands the hook `null`, a simulated one gets no field — and stay as defence in depth, not dead code). Accepted, named: the LIVE line's `southernmostLatitude` is the contour's true minimum (west of −2°E), so the horizontal line slightly overstates southward; the label sits at the top-left, so an in-frame line whose y falls in roughly 4–14 strikes through it (the clamped `y = 2` line passes above it); contrast and the aria-hidden label are §5 and §6. Not seen in a browser: a session cannot sign in (§8) |
| B4 | the owner's follow-ups to B0–B3: the strip's glow paints; the viewline gets one spoken sentence; two written decisions recorded | `fix/aurora-banner-followups` (PR number on open) | built 2026-10-13, frontend only. (1) **Bug**: `.wf-aurora-strip::after` no longer uses `clip-path` (it clipped the element's own `box-shadow`, so the glow never showed); the lit fraction is the element's `width: var(--fill)` with `left: 0` only, and the ramp still spans the whole strip through `background-size: calc(100% / var(--fill-ratio)) 100%; background-repeat: no-repeat`, `--fill-ratio` (0.62 Moderate, 0.92 Strong) being set inline beside `--fill` (62% / 92%, unchanged). (2) **Viewline spoken** (reverses §6's open item in part, owner decision 2026-10-13): the line and its label stay `aria-hidden`; ONE `sr-only` sentence, `data-testid="aurora-banner-viewline-sr"`, sits in the card's body between the best line and the call to action, so it is part of the `role="alert"` card's text. It carries the response's `summary` with one small DELIBERATE departure from "verbatim": a full stop is appended when the sentence has no terminal punctuation (the API's summaries never do; a stop followed by a closing quote or bracket counts as present), so a screen reader pauses before "View on map". Rendered only when the thumbnail reports the line drawn (`AuroraFieldThumb`'s new `onViewlineDrawn(boolean)`, false on every decline path - chunk loading or failed, no context, declined or throwing draw, unplaceable latitude - and on unmount; a review found the data predicate alone could speak a line the slot never drew) AND `viewlineEnabled` (the request's own gate: real alert, not dismissed, wide layout, field ready, not overcast-hidden) AND `viewline.active === true` AND a non-blank string summary - so never over the Kp meter, a 🧪, the strip, a dismissed card or an inactive line. Accepted: the sentence sits inside `role="alert"`, so its arrival and a changed summary can re-announce the card (§6). (3) §4 D16 (brighter secondary ink) and D17 (breathe on Strong only) record two B1 deviations as owner decisions; the existing tests already pin all four of breathe's conditions (live, Bz < −1, not simulated, STRONG) and its reduced-motion override, so none was added. Mutation-checked by hand: each term of the sentence's gate, the blank-summary guard, `--fill-ratio` (dropped and wrong), the strip rule's `width`, `background-size` and a restored `clip-path` each fail a test. Tested, not seen: a session cannot sign in (§8) |

---

## §1 Corrections to the spec (what the code actually does)

Read off the code on 2026-10-12 at `793c9e5d`. The *design* stands; these change only what a
session builds against.

1. **The kernel dependency has landed.** `frontend/src/utils/heatField.js` takes `opts.ramp` and
   `opts.bloomRGB` (aurora-heat A1, #1097). The ramp module is `frontend/src/utils/auroraRamp.js`:
   `AURORA_RAMP = { rgb, hex, gradientCss }`, `auroraRampRgb(score)`, `auroraRampHex(score)`,
   `auroraRampGradientCss()`, `AURORA_BLOOM = { rgb: [120,255,170], from: 3.4, a: 150 }`.
   ⚠️ **Stop 3 is `#1F7F78`, not the spec's `#22867E`** — an owner decision for AA contrast
   (aurora-heat §5 Q3). Every ramp colour this banner paints — the thumbnail, the meter bars, the
   strip's bottom edge — comes from that module, so the deviation is inherited, never re-typed.
   `HeatField.bbox` is `bbox(spots, padDeg)` in `utils/heatGeometry.js`; `drawGeo`, `load`, `land`
   are in `utils/heatField.js`. There is no `HeatField` namespace object to import.
2. **`useIsMobile` is the breakpoint.** `hooks/useIsMobile.js` is `(max-width: 639px)`, i.e.
   `< 640`, exactly the spec's switch. No `matchMedia` of its own.
3. **`useAuroraStatus()` returns `{ status, loading }`** from `AuroraStatusContext` (one fetch,
   5-minute poll). `status` also carries `currentNightDate` and `currentNightEndsAt`; "today" for
   a stored-results read is **`resolveAuroraNight(status)`** (`utils/mapDates.js`), which before
   nautical dawn is yesterday — never the civil date (CLAUDE.md, aurora bullet).
4. **Two score sources, both already fetched by `MapView`, neither shared.** Live:
   `getAuroraLocations({ maxBortle: 9, minStars: 1 })` (`api/auroraApi.js`) — no date parameter,
   the alert's own scoring held in `AuroraStateCache`, rows `{ location: { id, name, lat, lon,
   region, bortleClass, … }, stars, alertLevel, summary }`. Stored:
   `getAuroraForecastResults(night)` — rows `{ locationId, locationName, lat, lon, bortleClass,
   stars, triaged, triageReason, … }`, simulated rows already filtered server-side (V154). **Both
   carry lat/lon**, so the thumbnail's POINT SET needs no join to the roster; only its FRAME does
   (§4 D1). `MapView`'s own fetch effects carry per-night cancellation and retry semantics tuned
   over #803/#814 and are **not** refactored by this series (§6).
5. **There is no `nextScoringAt`.** Nothing on `AuroraStatusResponse` or any other payload names
   when the per-location run lands. The spec says omit the line when unknown, so the
   `Location scores due 19:40` line is **never drawn**. No backend change to add one.
6. **`AuroraGlyph` is a private function in `AuroraBanner.jsx`.** The strip lives in the same
   file, so nothing is exported.
7. **The banner is outside the briefing provider.** `App.jsx` mounts `<AuroraBanner>` at ~:654 in
   the `flex-shrink-0` banner block; `WindowFirstBriefingProvider` (heatSpots, reachById, origin,
   homePlace) wraps only `<main>`'s shell, inside `PlanErrorBoundary` (~:733). Calling
   `useWindowFirstBriefing()` outside the provider does not throw — the context default carries
   `heatSpots: EMPTY_ARRAY`, `reachById: EMPTY_REACH` — it just answers empty. §4 D1.
8. **`status.hexColour` has no other frontend reader** (grep 2026-10-12: `AuroraBanner.jsx` only).
   It stays on the API; the banner stops reading it. Backend untouched.
9. **A6 has landed and is deployed, so the viewline ships enabled.** The spec's "open dependency"
   — the forecast line refreshing and the Kp table being corrected — is #1107, merged and released
   before this series started. The spec says *ask the user before enabling*; the owner was asked on
   2026-10-12 and said enable it (§4 D4). There is no `viewlineReliable` flag in the build.
10. **The existing pulse rule IS the spec's `breathe` rule — plus the spec's level term.**
    `isFavourable = !simulated && triggerType !== 'forecast' && bz < -1` — "live and Bz < −1 nT,
    not simulated". Keep the predicate, replace the keyframes. ⚠️ *Corrected at B1:* this item
    first said the predicate alone was the rule, but the old pulse had no level term because the
    old banner had no ramp, while the spec's severity table gives MODERATE motion "none" and
    STRONG "`breathe` only if live and Bz < −1 nT" (and §8 expects "the Strong card breathing").
    The build gates on the severity row (`SEVERITY[level].breathes`), so a MODERATE alert never
    breathes.
11. **`bzStatus()` has an importer outside the banner** (`SkyRatingEvalView.jsx`,
    `test/instantsAbroad.test.jsx`). It stays exported even though the banner no longer renders the
    sentence it builds. `formatDetectedAt` stays and is used by the "Active now · detected HH:MM"
    line.
12. **Styles.** The current banner injects three `<style>` strings from JSX. The v2 surfaces put
    their CSS in `frontend/src/index.css` as `.wf-*` blocks (the peek sheet, the tide strip, Ask),
    pinned by tests that read the stylesheet (`askCss.test.js`). The new banner does the same.
    Per-level colour reaches the CSS as two custom properties on the root element (`--acc`,
    `--acc-ink`), the pattern the current banner already uses for `--aurora-accent`.
13. **jsdom has no canvas.** `getContext('2d')` returns null; `WindowFirstHeatStrip.test.jsx`
    shows the pattern — `vi.mock('../utils/heatField.js', …)` for the kernel, a `getContext` stub
    where a context must exist, and the FIELD is never asserted pixel by pixel (the kernel's own
    tests do that).
14. **The coastline is in the repo.** `heatField.load()` imports `assets/uk-land-50m.json` and
    resolves the shared `LAND`; `drawGeo` returns null until it has. No `world-atlas` fetch.
15. **The CTA routes exist.** `onViewOnMap` (from `App.handleAuroraViewOnMap`) opens the Map tab on
    the aurora night; simulated → `window.location.hash = 'manage'` (a documented no-op since v1
    retirement D1, kept and named). The strip's `Map →` and the card's whole-surface click take the
    same handler.
16. **What the redesign deletes from the current banner**: the Kp meta line (`Kp 6 forecast
    *tonight*`), the Bz sentence (`✅ Bz south (−9.2 nT) — favourable for aurora`), the live
    viewline sentence (`🌌 …`) and its `useAuroraViewline` call, the roundel, the rail and the
    corner glow. What survives: the overcast gate and its copy, dismiss per level with re-show on
    escalation, `role="alert"`, keyboard activation, the simulated hatch and dashed border.

---

## §2 What the codebase already has (do not rebuild)

- `utils/auroraRamp.js` — the ramp, the bloom constants, the gradient string (§1 #1).
- `utils/heatField.js` `drawGeo(cv, w, h, spots, win, opts)` — host A, static canvas clipped to the
  coastline, with `fit`, `sea`, `plate`, `stroke`, `line`, `radius`, `grid`, `blur`, `bloom*`,
  `ramp`. `load()` for the land chunk; `land()` to tell "not loaded" from "declined".
  `fit(cv, w, h)` handles device pixel ratio. Returns the projection, which the viewline needs.
- `utils/heatGeometry.js` `bbox(spots, padDeg)`.
- `utils/planningArea.js` — the planning area (`areaSpots`, `regionDriveMinutes`) — and
  `utils/planOrigin.js`'s `scopeSpots(heatSpots, reachById, origin)`, the area at home and the
  origin's own region when away; `WindowFirstMapPane.jsx` ~:461 is the Map tab's own framing call.
- `context/WindowFirstBriefingContext.jsx` → `useWindowFirstBriefing()` — `heatSpots` (the
  catalogue with lat/lng/regionName/id), `reachById` (HOME drive minutes by location id),
  `origin`.
- `hooks/useIsMobile.js`, `hooks/useAuroraStatus.js`, `hooks/useAuroraViewline.js`
  (`useAuroraViewline(enabled, { includeForecast })` → `{ viewline, source }`; the response carries
  `southernmostLatitude`, `kp`, `asOf`).
- `api/auroraApi.js` — `getAuroraLocations`, `getAuroraForecastResults`.
- `utils/mapDates.js` `resolveAuroraNight(status)`.
- `components/AuroraBanner.jsx` — `formatDetectedAt`, `bzStatus`, `AuroraGlyph`, the overcast
  gate, dismiss state, activation handlers; `test/AuroraBanner.test.jsx` (809 lines) covers them.
- `utils/windowFirstSpots.readableInkOn(fillHex)` — if any ink ever has to be derived from a fill.
  This design needs none: the ink column is fixed per level.

---

## §3 Phases

Each phase is one Sonnet session in its own worktree, one PR. B1 → B2 → B3 are sequential (one
file). Each session's first act is reading §0 and `gh pr list --state open`.

### B1 — severity on the aurora ramp; the banner at ≥640 with the Kp slot; the glow strip at <640

Pure presentation over `status`. **No new fetch, no new hook, no App change.** After B1 the
thumbnail slot ALWAYS shows the pending state (Kp + meter), because nothing yet knows whether
scores exist; B2 swaps the field in.

- `components/AuroraBanner.jsx`:
  - Severity from `status.level`, never `hexColour`: `MODERATE → { acc: '#3AC884', ink: '#8CE6B6',
    fill: 62 }`, `STRONG | SEVERE | EXTREME → { acc: '#76FFA0', ink: '#A8FFC4', fill: 92 }`. Export
    the table (`SEVERITY`) so tests read the same constants. `ALERT_WORTHY` stays
    `MODERATE|STRONG` (the API emits those two; SEVERE/EXTREME map onto STRONG's row if they ever
    arrive).
  - `useIsMobile()` picks the layout: `<AuroraStrip>` below 640, `<AuroraCard>` at 640 and up. Both
    are inner components in the same file, both `role="alert"`, `tabIndex={0}`, whole surface
    clickable with Enter/Space, dismiss button `stopPropagation`. `data-testid="aurora-banner"` on
    the root of EITHER layout, `data-layout="card"|"strip"`.
  - **Card** (`.wf-aurora-card`): thumbnail slot `.wf-aurora-thumb` (96 wide, 118 tall, radius 8,
    `overflow:hidden`, bg `#13100e` = `var(--color-heat-sea)`, inset 1px border) holding, in B1,
    the **pending** state `.wf-aurora-thumb-pend`: `Kp N` (mono 22px 700, ink, text-shadow
    accent 50%), the vertical nine-bar meter (`34×4`, gap 2, radius 1.5, `flex-direction:
    column-reverse`; bar `k` lit when `k < round(displayKp)`, colour `auroraRampHex(1 + 4·k/8)`,
    bars `k ≥ 6` add `box-shadow: 0 0 5px <same>`; unlit `rgba(242,231,211,.08)`), then
    `SCORING / LOCATIONS` (mono 8.5px, .06em, uppercase, muted, two lines). Simulated: the slot
    holds a 🧪 (centred, ~28px) instead. `displayKp = status.forecastKp ?? status.kp`, rounded; with
    no Kp at all the slot shows the meter unlit and no figure.
  - Card body: pill (`.wf-aurora-pill`: leading 6px dot in accent with `0 0 8px` glow; text
    `Moderate · G2` from `levelWord` + `status.gScale` when present, `Moderate · simulated` when
    simulated); when-line (`Forecast · tonight` when `triggerType === 'forecast'`, else `Active now`
    plus ` · detected HH:MM` from `formatDetectedAt` when it answers, `Simulated` when simulated);
    title `status.description` (15px 700, 1.3, ink `#F2E7D3`); **best line** in its B1 form —
    pending: `<b>{N}</b> dark-sky sites clear` where N is `clearLocationCount` (fall back to
    `<b>{darkSkyLocationCount}</b> dark-sky sites` when triage has not run, exactly the current
    branch), with ` · Bz <b>−9.2 nT</b>` appended when live and `bzNanoTesla != null`
    (`toFixed(1)`, a true minus sign U+2212, never a hyphen); all-overcast replaces the whole line
    with the existing copy `All locations overcast — no clear skies forecast tonight`
    (`data-testid="aurora-banner-overcast"` kept); CTA `View on map →` / `Generate scores →`
    (12px 600 ink).
  - Dismiss: 44×44, `margin: -4px -8px 0 0`, `✕` 16px secondary, hover `rgba(255,255,255,.06)`,
    `aria-label="Dismiss aurora banner"`, `data-testid="aurora-banner-dismiss"`. Dismissed per
    level; escalation re-shows (unchanged logic).
  - **Strip** (`.wf-aurora-strip`): `min-height:56px; padding:0 6px 0 12px; display:flex;
    align-items:center; gap:11px; overflow:hidden; position:relative`, `--fill: 62%|92%`; `::after`
    2px bottom edge `background: auroraRampGradientCss()` (so it carries the `#1F7F78` stop — put
    the gradient in the CSS block as a literal copied from that function's return, and pin equality
    in the CSS test), `clip-path: inset(0 calc(100% - var(--fill)) 0 0)` (⚠️ built that way at B1 and
    replaced at B4 by `width: var(--fill)` + `background-size: calc(100% / var(--fill-ratio))`, because
    a clip-path clips the element's own glow), `box-shadow: 0 0 10px var(--acc)`. Glyph 22px with `filter: drop-shadow(0 0 6px var(--acc))` (🧪 when simulated).
    Line 1: level word (mono 10px 600 uppercase ink) + `Aurora tonight` / `Aurora active now` /
    `Aurora simulated`, 13.5px 700, single line, ellipsis. Line 2 (mono 11px muted, ellipsis):
    `<b>Kp N</b> · {N} dark sites clear`; with `clearLocationCount === 0` on a STRONG alert it reads
    `<b>Kp N</b> · all sites overcast` (§4 D12). `Map →` (mono 12px 600 ink). Dismiss 44×44, no
    negative margin. No Bz, no overcast sentence, no viewline.
  - **`breathe`**: class `wf-aurora-breathe` on either layout's root when `isFavourable` (§1 #10).
    Keyframes exactly the spec's, 3.2s ease-in-out infinite, `@media (prefers-reduced-motion:
    reduce) { animation: none }`. Delete `PULSE_STYLE`.
  - Simulated keeps the hatch + dashed border, now as `.wf-aurora-simulated` in the CSS block
    (delete `SIM_BORDER_STYLE`). Delete `AURORA_A_STYLE`, the rail, the glow, the roundel.
  - Remove the `useAuroraViewline` call and the `aurora-banner-viewline` paragraph (B3 brings the
    hook back, for the thumbnail only and enabled — §3 B3, §4 D4). Remove the `aurora-banner-bz` paragraph
    and the Kp meta line. Keep `bzStatus` exported.
- `index.css`: one new block, headed `/* ── Aurora alert banner (docs/engineering/
  aurora-banner-plan.md B1) ── */`, holding every `.wf-aurora-*` rule, the keyframes and the
  reduced-motion rule. Fonts via `var(--font-mono)`/`var(--font-sans)`; surface, border and ink via
  the `--color-plex-*` tokens where they are byte-equal to the spec (`#221A15`, `#3A2C23`,
  `#F2E7D3`, the .66/.42 inks — they are); `#13100e` via `var(--color-heat-sea)`.
- Tests. Rewrite `test/AuroraBanner.test.jsx` around the new layout (mock `useIsMobile` as
  `FiltersPopover.test.jsx` does, default desktop): MODERATE sets `--acc` `#3AC884` and STRONG
  `#76FFA0` **with a contradicting `hexColour`** in the fixture so the test fails if the API colour
  is read; the pill text with and without `gScale`; the when-line in all three states; the pending
  slot shows `Kp 6` and exactly 6 lit bars of 9, bars 6–8 unlit, the glow only on lit bars ≥ 6;
  Kp null → no figure; `breathe` only when live and Bz < −1 and not simulated (four cases); the
  strip at 639px and the card at 640px (`data-layout`); strip line 2 pending and all-overcast
  forms; every surviving behaviour test (gates, overcast, dismiss, escalation, keyboard, hash
  fallback, `formatDetectedAt`, `bzStatus`) kept and green; the deleted lines asserted ABSENT
  (`aurora-banner-bz`, `aurora-banner-viewline`, "forecast tonight"). New
  `test/auroraBannerCss.test.js` reading `index.css`: the keyframes exist once, the reduced-motion
  rule names `.wf-aurora-breathe`, the strip's gradient literal equals
  `auroraRampGradientCss()`, no `aurora-pulse` anywhere in `src/`.
- Changelog: `### Changed — the aurora alert banner escalates on the aurora ramp, shows Kp on a
  nine-step meter, and collapses to a glow strip on a phone (aurora banner, B1)`.

### B2 — `useAuroraScores`, the lazy field thumbnail, the best line, and the provider lift

- `hooks/useAuroraScores.js` (new): `useAuroraScores(status)` → `{ ready: boolean, spots:
  Array<{ id, name, lat, lng, rid, stars }> }`. Gated exactly as `MapView`'s live fetch: nothing is
  asked unless `status` is alert-worthy and not simulated. Asks BOTH sources in parallel —
  `getAuroraLocations({ maxBortle: 9, minStars: 1 })` and
  `getAuroraForecastResults(resolveAuroraNight(status))` — and publishes **live when it answered
  with ≥ 1 rated row, else stored** (the Map's D1 rule, aurora-heat §5 D1; §4 D2 here). A row is
  rated when `stars` is a finite integer 1–5 and (stored) `triaged !== true`. Live rows map
  `location.{id,name,lat,lon}` → `{ id, name, lat, lng, rid: name, stars }`; stored rows map
  `locationId/locationName/lat/lon`. `rid` is the location name: the thumbnail uses no `focus` and
  draws no region labels, and the kernel only needs it truthy. Re-asked when `status` changes
  (every 5-minute poll, as `MapView` does); a late response is dropped (`cancelled` flag); **a
  failure publishes nothing** — the banner stays on the pending slot, never "no scores".
  `ready === spots.length > 0`.
- `components/AuroraFieldThumb.jsx` (new, **loaded with `React.lazy`** from the banner): takes
  `spots`, `fit`, draws a 96×118 canvas through `drawGeo(cv, 96, 118, points, 0, { fit, ramp:
  AURORA_RAMP.rgb, radius: 7, grid: 3, blur: 2.2, bloom: true, bloomFrom: AURORA_BLOOM.from,
  bloomRGB: AURORA_BLOOM.rgb, bloomA: 140, bloomBlur: 1.6 })` with `points = spots.map(s => ({ lat,
  lng, rid, r: [s.stars] }))`. Calls `load()` first and draws when it resolves; a rejection, a null
  projection or a null `getContext` leaves the canvas blank over the slot's `#13100e` ground — the
  slot never changes size, so there is no layout shift. Canvas `aria-hidden`; the best line is the
  accessible answer. Exposed the projection it drew with through an `onProjection` callback for B3
  (removed at B3, §0: the line is drawn inside the draw callback and nothing read it). `radius`, `grid`, `blur` and the bloom dials are the spec's — this is
  a new host, not a retune of an existing one.
  ⚠️ Why lazy: `heatField.js` pulls `d3-geo` and the land chunk; `App.jsx` imports the banner on
  every tab, and `WindowFirstMapPane.jsx`'s own note records that a static kernel import on a
  shared surface puts `d3-geo` on the network for readers who never see it. The `Suspense`
  fallback IS the pending slot, so the swap is invisible in layout.
- `components/AuroraBanner.jsx`: `useWindowFirstBriefing()` for `heatSpots`, `reachById`,
  `origin`; `scoped = scopeSpots(heatSpots, reachById, origin)` (`scopeSpots` from
  `utils/planOrigin.js`). **The rated spots are then restricted to the scoped set** — the spec's
  "`spots` = area locations with an aurora rating" and "best = max(stars) among area locations" —
  by location id, name as the fallback join (§4 D8): `areaRated = scoped.length ? spots.filter(in
  scoped) : spots`. `fit = bbox(scoped, 0.25)` when `scoped` is non-empty, else `bbox(spots, 0.25)`
  over every rated spot. `ready` is `areaRated.length > 0` (an alert whose only rated sites are
  outside the area stays on the pending slot — the Map tab is where that answer lives), and swaps
  the pending slot for `<Suspense fallback={<PendingSlot/>}><AuroraFieldThumb spots={areaRated}
  …/></Suspense>`. **Best line, ready form**: `Best: <b>{name}</b> <span class="s">{stars}★</span>
  · {N} sites clear` (+ Bz when live), where best = max `stars` over `areaRated`, ties → shorter
  HOME drive (`reachById.get(id)?.driveMinutes`, unknown last), then name A→Z (§4 D3). Strip line 2
  ready form: `<b>Kp 8</b> · best {name} {stars}★`. Simulated never asks for scores and never shows
  the field (🧪).
- `App.jsx`: bring the banner block inside the provider — `PlanErrorBoundary` → 
  `WindowFirstBriefingProvider` now wrap BOTH the `flex-shrink-0` banner block and `<main>`, in
  that order, with `AskWhenLive` staying where it is around the shell. Neither adds a DOM node, so
  the Map tab's flex column (`flex-shrink-0` block + `flex-1` main as direct children of the root)
  is unchanged — pin that in a test. Update the two comments that describe the structure
  (the "provider is mounted INSIDE the boundary" note still holds; the "banner block is outside"
  state no longer exists). §4 D1 records the crash-semantics change.
- Tests: `useAuroraScores.test.jsx` (not asked when QUIET / simulated / null; live wins over
  stored when both answer; stored serves when live is empty; a triaged stored row is not a spot;
  a late response for a superseded status is dropped — awaited `act`, see
  `frontend-test-standards.md` "A late response"; a rejection publishes nothing and `ready` stays
  false; refetch on status change). `AuroraFieldThumb.test.jsx` with `heatField.js` mocked:
  `drawGeo` receives 96, 118, the mapped points, `fit`, `AURORA_RAMP.rgb` and `AURORA_BLOOM.rgb`;
  `load` rejection → no throw, no draw; the canvas is `aria-hidden`. `AuroraBanner.test.jsx`:
  ready renders the lazy thumb (await it) and the `Best:` line with the tie rule (two 5★, the
  nearer wins; unknown drive loses to a measured one); **a rated site outside the planning area is
  neither drawn nor named** (a 5★ out-of-area spot beside a 4★ in-area one → `Best:` names the 4★;
  an alert whose only rated sites are out of area stays pending; with no scoped set every rated spot
  counts); pending slot before scores; the slot's CSS size identical in both states; LITE never reaches here (status null). `App.test.jsx` /
  `AppSettingsRoutes.test.jsx` green; one new assertion that the banner block is a direct child of
  the root alongside `<main>`. Build check: after `npm run build`, `grep -l "geoMercator" dist/
  assets/index-*.js` finds nothing (the kernel is in a lazy chunk, not the entry).
- Changelog: `### Added — the aurora banner shows tonight's aurora field and the best location
  once per-location scores exist (aurora banner, B2)`.

### B3 — the viewline on the thumbnail, enabled; docs sweep

- `components/AuroraBanner.jsx`: `useAuroraViewline(viewlineEnabled)` where `viewlineEnabled` is
  "alert-worthy, not simulated, not dismissed, the wide layout, the overcast gate not hiding the
  banner, and scores are ready" — the line is drawn on the field only, so no request is made while
  the slot shows the Kp meter, a 🧪 or no thumbnail at all (§4 D4, D9). Both sources, the hook's
  default: live first, forecast else, matching the Map tab's own precedence. Pass `viewline` to the
  thumb. **No `viewlineReliable` flag**: the owner enabled the line on 2026-10-12, so a constant
  that only ever reads true would be dead weight and a false suggestion that the line is doubtful.
- `components/AuroraFieldThumb.jsx`: takes `viewline`; after drawing, when `viewline?.active` and
  a projection exists: `y0 = projection([-2, viewline.southernmostLatitude])[1]`, placed in frame
  (`y = y0`), clamped to 116 when `y0 > 116`, or to 2 when `y0 < 0` (§4 D15); dashed `#E0A542`,
  1.2px, `setLineDash([4,3])`, horizontal across the 96px.
  Label (DOM, not canvas, so it is text): `Kp {round(kp)} line`, `Kp {kp} · all ↓` when
  `y0 > 116`, or `Kp {kp} · line ↑` when `y0 < 0` (with no Kp known anywhere: `Viewline`,
  `Viewline · all ↓`, `Viewline · line ↑`); absolute `top:4px; left:5px`, mono 8.5px 600 `#E0A542`, `white-space:nowrap`,
  text-shadow `0 1px 3px #000`; `kp` from the viewline response (`viewline.kp`, nullable) falling
  back to the banner's `displayKp`. ⚠️ `-2` is `UK_REFERENCE_LONGITUDE_DEG`'s value — the
  FORECAST response's `southernmostLatitude` is already evaluated at that longitude (CLAUDE.md,
  A6), so a horizontal line at that latitude is the honest reading; the LIVE response's figure is
  the contour's true minimum (west end), which this horizontal line slightly overstates
  southward — stated in the component's comment, accepted (the Map draws the real curve).
- Tests: no viewline request while scores are pending or the alert is simulated; one once the
  field is ready; the label reads `Kp 6 line` for a latitude inside the frame and `Kp 8 · all ↓`
  when the projected y exceeds 116; an inactive viewline (`active: false`, or neither source
  drawable) draws no line and no label; canvas draw calls asserted on the stubbed context
  (`setLineDash([4,3])`, `moveTo(0,y)`, `lineTo(96,y)`); the live source wins over the forecast
  when both answer (the hook's own rule, asserted through the label's `kp` fallback).
- Docs: CLAUDE.md's aurora bullet — replace `` `AuroraBanner` React component (shows Kp reading) ``
  with a sentence naming the field thumbnail, the Kp meter, the strip, the ramp-driven severity,
  `hexColour` unread, and the viewline on the thumbnail (live first, forecast else, owner-enabled
  2026-10-12); `AGENTS.md` if it names the
  banner (it does not at plan time — check). §0 final row; `aurora-heat-plan.md` §7 gains a
  pointer here if it lists the banner as a follow-up.
- Changelog: `### Added — the aurora banner's thumbnail carries the southern viewline (aurora
  banner, B3)`.

---

## §4 Deliberate disagreements with the spec, and the decisions taken

1. **D1 — the banner comes inside the briefing provider; the provider does not move out of its
   boundary.** The spec's frame rule ("planning area, same rule as Map tab") and tie rule ("shorter
   drive") both read per-user data that lives only in `WindowFirstBriefingProvider`
   (`heatSpots`, `reachById`, `origin`). Three routes were weighed: (a) frame the rated spots alone
   — rejected, because aurora rates highest in Scotland, so a rated Skye would push the reader's
   own area to three pixels at the bottom of a 96×118 frame, the exact failure `planningArea.js`
   exists to prevent; (b) lift the provider above `PlanErrorBoundary` — rejected, `App.jsx`
   records that the provider is inside the boundary so a provider crash lands on the same fallback
   as a shell crash; (c) **chosen**: move `PlanErrorBoundary` → `WindowFirstBriefingProvider` up
   one level so they wrap the banner block AND `<main>`. Neither renders a DOM node, so the Map
   tab's flex column is byte-identical. The one behaviour change, stated: a shell or provider crash
   now also removes the banner block (session-expiry, rewind pill, run-complete, backend-down)
   behind the boundary's fallback, which carries its own Sign out. Accepted — a crashed page with
   a session-expiry banner above the fallback was not a state anyone relied on.
2. **D2 — live first, stored else, on the night in progress.** The spec says "scores ready" is
   either endpoint returning ≥ 1 rated location. Where both answer, the banner is ABOUT the live
   alert, so the live scoring wins (the heat field's D1 rule on the Map, aurora-heat §5). The
   stored read is for `resolveAuroraNight(status)` — never the civil date.
3. **D3 — the tie rule's drive is HOME.** `reachById`, never `effectiveReachById`: an away origin
   would make "best" a statement about Keswick (the `AskContext` rule). Unknown drive sorts last;
   then name.
4. **D4 — the viewline ships ENABLED (owner decision, 2026-10-12 evening).** The spec says "ask
   the user before enabling"; the first draft of this plan shipped a `VIEWLINE_RELIABLE = false`
   constant and left the flip to the morning. The owner saw the plan land, confirmed A6 is fixed
   and deployed, and asked for the line to be incorporated and enabled — so B3 builds it on, with
   no flag. The request is gated on the field being drawn (no line over the Kp meter) and on the
   alert not being simulated, dismissed, hidden by the overcast gate or shown as the phone strip —
   the full gate is §3 B3's, and it is the only cost control the line needs.
5. **D5 — CSS in `index.css`, not `<style>` strings.** §1 #12. The custom properties `--acc`,
   `--acc-ink`, `--fill` (and, from B4, `--fill-ratio`) are set inline on the root element per render,
   the existing pattern.
6. **D6 — the thumbnail is a lazy chunk**, with the pending slot as its `Suspense` fallback. §3 B2.
7. **D7 — copy follows the spec where they differ**: `147 dark-sky sites clear` (pending) and
   `147 sites clear` (ready) replace `147 dark-sky locations clear`. Singular forms: `1 dark-sky
   site clear` / `1 site clear`. The overcast sentence is unchanged (the spec keeps it).
8. **D8 — the field's points and the best candidate are the planning area's rated sites, and the
   frame is the planning area.** The spec says so twice ("`spots` = area locations with an aurora
   rating"; "best = max(stars) among area locations"); the first draft of this plan framed to the
   area but drew and ranked the nationwide set, so the banner could name a site outside its own
   picture and beyond any drive the reader would make — a Codex P1 on #1120, accepted. This is NOT
   the planning-area filter `planningArea.js` forbids: that rule protects the Map and Plan FIELD
   from the reach lens, where a reader pans and every spot is on the table; the banner's thumbnail
   is a fixed 96×118 frame whose whole claim is "your area tonight", and a recommendation outside
   it is a different statement from a field that extends past an edge. **Fallback**: `scopeSpots(…)`
   is empty before the scores payload has loaded (the provider's `heatSpots` is a join with the
   scores) and whenever the roster is unknown; then every rated spot counts and the frame is their
   own padded box rather than no thumbnail. The degrade path, never the rule.
9. **D9 — a simulated alert asks for nothing.** No score fetch, no viewline fetch, 🧪 in the
   slot, `Generate scores →` to `#manage` — the admin preview tool must cost nothing and show
   nothing real (CLAUDE.md, simulation isolation).
10. **D10 — the overcast gate is unchanged**: MODERATE + all overcast → not rendered; STRONG + all
    overcast → rendered with the overcast sentence in the best line's place; unknown clear count →
    fail open.
11. **D11 — dismiss state stays in memory**, per level, re-show on escalation. The spec's "keep
    existing rule".
12. **D12 — the strip's line 2 under full overcast reads `Kp 8 · all sites overcast`.** The spec
    puts the overcast note on the Map tab only, but `{0} dark sites clear` is a worse sentence than
    the truth. Decided here; one phrase.
13. **D13 — `SEVERE`/`EXTREME` take STRONG's row.** `ALERT_WORTHY` is unchanged (`MODERATE`,
    `STRONG`); the table carries the two extra keys so the mapping is one lookup if the API ever
    emits them, as the spec's table says.
14. **D14 — nothing moves in the backend.** `hexColour` stays on `AuroraStatusResponse`; no
    `nextScoringAt`; no viewline change. A frontend-only series, no migration, no `job_run`.
15. **D15 — a viewline north of the frame clamps to the top and says `line ↑`.** The spec handles
    only a limit south of the frame (`all ↓`). The opposite case is real — a low Kp puts the oval's
    edge north of a planning area in the far south — and means the whole area lies south of the
    line, i.e. outside the oval. Rather than draw nothing (which reads as "no line known"), the line
    is clamped to `y = 2` and the label reads `Kp {N} · line ↑`. When no Kp is known anywhere the
    three labels lose their figure: `Viewline`, `Viewline · all ↓`, `Viewline · line ↑`. Decided
    at B3.

16. **D16 — the small labels use the brighter secondary ink (owner decision, 2026-10-13).** The spec's
    `.42` muted bone is 3.5:1 on the surface, under AA for 11–12px text; the when-line, the strip's
    second line and the pending label take `--color-plex-text-secondary` (6.7:1) instead — the same
    call as stop 3 (`#1F7F78`). Built at B1 as a deviation "for the owner to confirm"; the owner
    confirmed and keeps it. `auroraBannerCss.test.js` pins that no `--color-plex-text-muted` text
    appears in the banner's block.
17. **D17 — the card breathes on STRONG only (owner decision, 2026-10-13).** Breathing is the one
    motion the banner has, so it is reserved for the state that earns it: the alert is live (not a
    forecast, not simulated), the level is STRONG and Bz is southward (< −1 nT), and never under
    `prefers-reduced-motion`. MODERATE never moves, as the spec's severity table has it (plan §1 #10).
    Pinned by `AuroraBanner.test.jsx` ("breathe": live, forecast, simulated, MODERATE, Bz at −1 / north
    / unknown, −1.1) and by `auroraBannerCss.test.js` (the keyframes and the reduced-motion override
    after them).

---

## §5 Risks

- **The provider lift (B2) touches `App.jsx`'s root.** Mitigation: both wrappers are DOM-free;
  `App.test.jsx` and `AppSettingsRoutes.test.jsx` run; a new assertion pins the root's direct
  children. If a route into settings (CLAUDE.md's five) regresses, the test counts the modals.
- **Two extra requests per poll while an alert is active** (four from B3, once a field is on
  screen: the viewline's live and forecast reads, on the hook's own 5-minute poll), PRO/ADMIN only,
  cached nowhere. The Map tab already makes the same. Acceptable; a shared hook for both surfaces
  is §6.
- **`role="alert"` on a card whose content changes** (pending → ready) re-announces once. The
  canvas is `aria-hidden`; the announced text is the best line. Reduced motion disables
  `breathe`.
- **The viewline's contrast (B3).** `#E0A542` is the spec's, chosen for hue separation from the green
  field, not luminance: over the ramp's 3★–5★ stops its contrast is about 1:1 to 2.2:1 (8.7:1 over
  the sea, ~4.5:1 over 1★), so the dashed line and its 8.5px label meet WCAG 1.4.11/1.4.3 only over
  dark ground, with the label's `0 1px 3px #000` shadow as the sole aid (WCAG ignores shadows). Both are
  `aria-hidden` decoration, redundant with the card's text, so this is recorded as accepted; if a
  browser check shows the label lost over a bright top-left, the lever is a darker label plate, not a
  different hue. The label opts out of forced-colors adjustment (like the dot and the lit bars).
- **Phone**: the strip replaces the card entirely below 640px; `useIsMobile` is the one gate. The
  phone shell's banner slot is the same `max-w-4xl` block, so the 56px strip sits above the tabs.
  Check at 390px in the browser recipe (§8). *(Amended 2026-12-23: the block is now capped at
  `calc(1080px + 2rem)`, the shell's `WRAP_MAX_WIDTH` plus its `px-4`, and also holds the
  backend-down notice above the aurora banner.)*
- **The `#1F7F78` stop.** The spec's gradient literal has `#22867E`; the module's has `#1F7F78`.
  Any literal copied from the spec into CSS re-introduces the AA failure — B1's CSS test pins the
  strip gradient to `auroraRampGradientCss()`.
- **`drawGeo` declines silently** (no land yet, null context). The thumb must stay on the ground
  colour, not throw, and the pending slot must not flash back in — `ready` is the hook's answer,
  not the draw's.
- **A failed lazy chunk (B2).** `React.lazy` rejects when a hashed chunk 404s — a page kept open
  across a deploy keeps the JS it loaded (CLAUDE.md, Ask) — and after B2's provider lift the
  nearest error boundary is `PlanErrorBoundary`, so an unguarded `AuroraFieldThumb` would take the
  whole shell to its fallback for a decorative thumbnail. B2 wraps the lazy thumb in its own
  boundary whose fallback is the pending slot. B1 leaves the 96×118 wrapper
  (`data-testid="aurora-banner-thumb"`) as the mount point.

---

## §6 Follow-ups named here, not built here

- A shared `useAuroraScores` for `MapView` as well — the spec suggests it; `MapView`'s per-night
  cancellation and retry semantics (#803, #814) make that a refactor with its own review, so the
  banner's hook is banner-only.
- `nextScoringAt` on `AuroraStatusResponse`, if the owner wants the "Location scores due" line.
- ~~**Owner question (B3):** the viewline's facts — which Kp the line is drawn for, and whether the
  reader's whole area is inside (`all ↓`) or outside (`line ↑`) the oval — are `aria-hidden` on the
  thumbnail, and B1 deliberately deleted the old `aurora-banner-viewline` sentence, so a screen-reader
  reader of the alert does not get them. Adding a visually-hidden sentence to the card is cheap
  (the placement is known only inside the thumbnail's draw callback, so it would need lifting) but
  would reverse two written decisions; left for the owner.~~ **Resolved at B4 (owner decision,
  2026-10-13), in part:** the line and its label stay `aria-hidden` decoration, and the card gains ONE
  `sr-only` sentence (`data-testid="aurora-banner-viewline-sr"`) carrying the viewline response's
  `summary` ("Visible as far south as the Midlands."), spoken only while the line is ON THE CANVAS: the
  thumbnail reports it (`AuroraFieldThumb`'s `onViewlineDrawn(boolean)`, true exactly when its label
  shows, false on every decline path and on unmount) and the banner also requires the request's own
  gate, `viewline.active === true` and a non-blank summary. A line merely requested and in hand, with
  the lazy chunk still loading or failed, a declined draw or an unplaceable latitude, is not spoken. The
  server's summaries end without a full stop, so one is added (a small deliberate departure from
  "verbatim"; a stop followed by a closing quote or bracket counts as present). What the sentence does
  NOT carry is the thumbnail's placement (`all ↓` / `line ↑`) or the Kp the line is drawn for; the
  server's sentence states the reach in words. The old `aurora-banner-viewline` testid is not
  restored. **Accepted cost, owner's call:** because the sentence lives inside the `role="alert"` card,
  its arrival (after the async viewline answer) and any later change of its text on the 5-minute poll
  can make a screen reader announce the whole card again; the text changes only when the line crosses
  into another of the server's latitude bands, so a steady line is silent.
- The simulated CTA's `#manage` hash is a documented no-op (v1 retirement D1 §8.11) — unchanged.

---

## §7 Vendoring log

`docs/design/aurora-banner/README.md` and `Aurora Alert Banner.html` copied verbatim from
`PhotoCast Aurora Alert Banner.zip` on 2026-10-12. The bundle's `heat-field.js` is byte-identical to
`docs/design/aurora-heat/heat-field.js` and its `plan-data.js` to
`docs/design/map-tab-v2/plan-data.js` (both verified with `diff`), so neither is copied again. See
`docs/design/aurora-banner/VENDORING.md`.

---

## §8 Browser verification recipe (owner)

A session cannot sign in, so every phase states "tested, not seen". For the owner: backend
`./mvnw -Plocal-dev spring-boot:run -Dspring-boot.run.profiles=local` (port 8083; `--server.port=8093`
if held), `npm run dev`, sign in. **Operations → Aurora → Simulate** (STRONG) puts the alert ACTIVE:
expect the card with the 🧪 slot, the dashed hatched border and `Generate scores →` (a simulated
alert never shows the field). For the real shape there is no local substitute for NOAA — on a
production night with an alert, expect: the card at ≥640px with the pending Kp meter until the
per-location run lands, then the green field framed to your planning area and `Best: … N★ · N
sites clear`; the strip at 390px with the ramp edge filled to 62% (Moderate) or 92% (Strong); the
Strong card breathing only while live with Bz south; Escape does nothing (not a dialog), ✕
dismisses, the whole card opens the Map tab on the aurora night.

B4 adds one check: on a Kp 4–5 night, look at the label in the 96px thumbnail at your home area (the
owner asked for the `line ↑` wording) — is it legible, and does it keep clear of the field? Note which
of the three labels you actually get: the forecast rule puts the line near 50–52°N at Kp 4–5, so
`line ↑` (the line north of the frame, D15) needs a planning area in the far south, and most areas
will show `Kp N line` or `Kp N · all ↓`. Also: the strip's lit edge should now have a glow above it
(B4 removed the `clip-path` that hid it), and with a screen reader on the card, the alert should read
"Visible as far south as …" between the best line and the call to action, only once the line is drawn.
