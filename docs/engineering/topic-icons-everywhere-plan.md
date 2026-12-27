# Fell F5k: the topic line icons everywhere (plan)

Follows Fell F5j (`map-topics-back-plan.md`), which drew one line icon per hot topic (`frontend/src/components/map/TopicIcon.jsx`,
reviewed by Claude Design in T1b, `docs/design/topic-icons-v2/`) and used it on the map. The T1b handoff left "This week's and
Further ahead's emoji move to these icons in a later pass". This is that pass.

## Owner decisions (2026-12-18)

- **A. This week's lanes get the icons.** Today a lane shows an 8px colour square per topic; it becomes the topic's line icon in
  the topic colour.
- **B. Solstice uses the equinox icon** (the sun on the horizon); they are the same kind of date.
- **C. Further ahead's four filter chips use a representative topic's icon** (no Claude Design family set): Coastal → SPRING_TIDE,
  Night sky → METEOR, Sun & moon → SUPERMOON, Air & dust → DUST.
- **D. The map location sheet's condition badges move too** (`utils/forecastDetailFacts.js` `detailBadges`), so no hot-topic emoji
  is left on the map.

Presentation only: every key below is a served field (`entry.type`, `line.type`, `entry.family`, `line.family`, a detail field)
or a client filter-chip id. Mapping a served key to a picture is the same class as `topicPalette.js` ("presentation only, not a
derivation"), so no Backend-heavy licence is needed. No backend change.

## The mapping (one module)

Replace `utils/comingUpGlyphs.js` with `utils/almanacIcons.js` (pure, unit-tested; Stryker shard 1 or 2 by name, so its tests must kill mutants), exporting `almanacIconType({type, family})` and `chipIconType(chipId)`, each returning a `TopicIcon` type or null. Never name an export `topicIconKey`: `TopicIcon.jsx` already exports that for uppercase HotTopic types. Where it helps, reuse `fourDayTiles.js` `ALMANAC_TYPES_BY_TOPIC` (HotTopic type → wire types) by inverting it, so the two cannot drift:

| Key | Icon |
|---|---|
| wire type `spring-tide`, `king-tide`, `meteor`, `supermoon`, `equinox`, `nlc-season`, `eclipse`, `lunar-eclipse` | SPRING_TIDE, KING_TIDE, METEOR, SUPERMOON, EQUINOX, NLC, ECLIPSE, LUNAR_ECLIPSE |
| wire type `solstice` | EQUINOX (decision B) |
| wire type `weather-warning` | null (keeps FamilyTile's warning tile) |
| family `coastal`, `night-sky`, `sun-moon`, `eclipse` (fallback when no type maps; the backend serves only these and `warning`, `ComingUpAssembler`) | SPRING_TIDE, METEOR, SUPERMOON, ECLIPSE |
| family `warning` | null, checked before the type (FamilyTile's warning tile) |
| chip `coastal`, `night-sky`, `sun-moon`, `air-dust` (`all` has none) | SPRING_TIDE, METEOR, SUPERMOON, DUST (decision C) |

Every value is in `TOPIC_ICON_TYPES` (a completeness test enumerates the wire types from the backend `comingup` `TYPE_*`
constants as a literal list, as `TopicIcon.test.jsx` does). The coincidence line's name-regex fallback is deleted (it reads
copy, and no served line reaches it).

## F5k1: Further ahead and the map badges (one PR)

- **Filter chips** (`FurtherAheadParts.jsx` ~90): `<TopicIcon type=… className="wf-topic-ico-inline"/>` inside the existing
  aria-hidden `.wf-cu-gi` span, so the font-size rules keep the size; drop its `filter: saturate`. The icon inherits
  `currentColor` (chip ink, `--color-on-ink` when pressed); the dot `.wf-cu-chip-dot` stays the colour carrier.
- **Coincidence lines** (`WindowComingUpEntryParts.jsx` ~426): the line's type icon, else its family's. `.wf-cu-gi` is shared by the chip and the line, so dropping its `filter` affects both (intended).
- **Row tiles** (`shared/FamilyTile.jsx`, callers `WindowComingUpEntryParts.jsx` ~289, `FurtherAheadSplit.jsx` ~106/183; `entry`
  is in scope at each): FamilyTile takes `type`; the warning family is checked first and keeps its tile; otherwise a type that maps
  draws `TopicIcon` in the tinted tile (`color: var(--wf-cu-accent)`, sized by `.wf-cu-tile svg` 18px / 26px lg); otherwise its
  family path; otherwise the calendar. `data-family` stays the family (the tint key, and the E2E smoke
  `further-ahead-layout.spec.js` ~222 asserts it); add `data-icon`. TopicIcon's stroke (1.7 on 16) is heavier than the family
  paths (1.8 on 24): look at it in the review render.
- **Location sheet badges** (`forecastDetailFacts.js` `detailBadges`, rendered by `LocationSheetFacts.jsx` ~76, mounted by
  `LocationSheetRow.jsx`): the badge shape becomes `{icon?, glyph?}`. dust (Pro and LITE) → DUST, inversion → INVERSION,
  mist → MIST, bluebell → BLUEBELL, sea state → BIG_SEAS, surge → STORM_SURGE carry `icon`; the rising-tide badge keeps
  `glyph: '⚠️'` (a hazard, not a topic). The renderer draws `TopicIcon` aria-hidden with `wf-topic-ico-inline` plus a margin
  class (today the glyph relies on a trailing space), and keeps the glyph path for rising-tide. Update the Javadoc
  (`forecastDetailFacts.js` ~118). Check whether a guide shot shows the sheet (`your-places-row`, `map-place-panel`).
- **Dead data**: remove `glyph` from `topicPalette.js` and the `glyph` `mapTopics.js` passes on (nothing renders it since F5j T3),
  and their tests.
- **Accessible names**: every glyph site is aria-hidden today and no aria-label contains an emoji; keep the icon an aria-hidden
  element, never CSS `::before`. Tests that read `textContent` ("🌊Coastal") change to the label alone plus `[data-icon]`.
- **Guard** `src/test/noTopicEmojiGuard.test.js`, built like `noBoltGuard.test.js` (banned strings assembled from code points),
  scanning **non-test files only** (exclude `src/test/**`): bans `comingUpGlyphs`, `CHIP_GLYPHS`, `FAMILY_GLYPHS` anywhere in
  `src`, and the retired emoji (🌊 🌌 ☀️ 🏜️ ☁️ ◐ 🌙 🌘 🌫️ 🌸) in `components/FurtherAhead*`, `components/WindowComingUp*`,
  `components/shared/FamilyTile.jsx`, `components/WindowGlanceLanes*`, `utils/topicPalette.js`, `utils/forecastDetailFacts.js`,
  `components/LocationSheetFacts.jsx`. Reword the comments it would catch (`topicPalette.js` ~7 names `comingUpGlyphs.js`, ~34
  "Not 🌫️").
- **Size rules**: `WindowComingUpEntryParts.jsx` is near the 500-line limit; the mapping lives in the util. Never add a suppression.
- **Docs**: `screen-spec.md` §6 ("one icon per served `family`" becomes per type, family fallback); `reference/plan-tab.md`
  Further ahead; the guide, per `website-editorial-guide.md` (no development language), using the guide's own convention: inline
  `<svg class="sky-ico" viewBox="0 0 16 16" aria-hidden="true" focusable="false">` inside the `<dt>` (as
  `reading-the-forecast.html` ~54–66, styled by `guide.css` ~49; guide search indexes `dt.textContent`, which SVG leaves
  empty), copying TopicIcon's paths. Places: `further-ahead.html` ~50–71 (the glossary, including the weather-driven group) and
  ~79 (the Filters paragraph's chip emoji), `reading-the-forecast.html` ~106–109, `night-sky.html` ~75 ("The 🌌 Night sky
  family"). Weather-driven glossary entries with no TopicIcon keep their emoji only if no icon exists; list them; retake `further-ahead-filters`, `further-ahead-list`, `further-ahead-tide`
  and `shot-ahead` with `frontend/scripts/guide-shots`. Changelog.

## F5k2: This week's lanes (one PR, after F5k1)

- `WindowGlanceLanesParts.jsx` `TopicLaneContent`: the `.wf-lane-sw` square becomes `TopicIcon` at 1em with `color: var(--c)`.
  Lanes are keyed by backend topic type already (the chip's `type`), so the icon is `topicIconKey(type)`.
- Lanes carry uppercase `lane.type` (`WindowGlanceLanesParts.jsx` ~273): render `<TopicIcon type={lane.type}>` directly (never
  the almanac util).
- Rewrite the forced-colors rule (`index.css` ~2082, a CanvasText border on the square) for the icon (`color: CanvasText`).
- **Controls standard**: `.wf-lane-sw` is one of the `css-radius-off-token` entries (`test/controlsStandard.allowlist.js` ~42, count
  14). Deleting it must drop it from that entry and set the count to 13 (the allowlist only shrinks), with the matching amendment
  to `screen-spec.md` C8 (~51, "is 14"). Rewrite `glanceLanesCss.test.js` ~153–156/175 and `WindowGlanceLanes.test.jsx` ~113.
- The heat-card text chips (`HeatTopicChips.jsx`) are unchanged: they hold eclipse clocks only and the card is ~137px wide.
- Check the colour contrast of each topic colour as a 1.7-stroke line on the card background (the square was a fill); report
  any topic colour below 3:1 rather than changing the palette.
- Docs: `screen-spec.md` This week, `reference/plan-tab.md` lanes (~233–246); retake `this-week-top`, `this-week-days`,
  `this-week-phone`, `quiet-days`, `this-week-warning`. Changelog.

## Review

Each PR: the builder renders the changed surfaces at 1280 and 390 from the E2E fixture and looks at them; one or two read-only
reviewers (correctness and a11y; visual and docs) before the PR.

## Plan review (2026-12-18, one read-only reviewer)

Folded in: the controls-standard allowlist count for `.wf-lane-sw` (HIGH, would fail CI); a distinct util name so lanes never go
through the lowercase almanac mapping (HIGH); the guard scans non-test files only and two comments are reworded; the badge
renderer's two branches; `data-family` kept for the tint and the E2E smoke; the guide's `sky-ico` convention and three more
emoji places; the backend serves families `coastal`, `night-sky`, `sun-moon`, `eclipse`, `warning` only.
