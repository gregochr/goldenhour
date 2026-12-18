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

Replace `utils/comingUpGlyphs.js` with `utils/topicIconKeys.js` (pure, exported, unit-tested), returning a `TopicIcon` type or null:

| Key | Icon |
|---|---|
| wire type `spring-tide`, `king-tide`, `meteor`, `supermoon`, `equinox`, `nlc-season`, `eclipse`, `lunar-eclipse` | SPRING_TIDE, KING_TIDE, METEOR, SUPERMOON, EQUINOX, NLC, ECLIPSE, LUNAR_ECLIPSE |
| wire type `solstice` | EQUINOX (decision B) |
| wire type `weather-warning` | null (keeps FamilyTile's warning tile) |
| family `coastal`, `night-sky`, `aurora`, `sun-moon`, `dust`, `air`, `eclipse` (fallback when no type maps) | SPRING_TIDE, METEOR, AURORA, SUPERMOON, DUST, INVERSION, ECLIPSE |
| chip `coastal`, `night-sky`, `sun-moon`, `air-dust` (`all` has none) | SPRING_TIDE, METEOR, SUPERMOON, DUST (decision C) |

Every value is in `TOPIC_ICON_TYPES` (a completeness test enumerates the wire types from the backend `comingup` `TYPE_*`
constants as a literal list, as `TopicIcon.test.jsx` does). The coincidence line's name-regex fallback is deleted (it reads
copy, and no served line reaches it).

## F5k1: Further ahead and the map badges (one PR)

- **Filter chips** (`FurtherAheadParts.jsx` ~90): `<TopicIcon type=… className="wf-topic-ico-inline"/>` inside the existing
  aria-hidden `.wf-cu-gi` span, so the font-size rules keep the size; drop its `filter: saturate`. The icon inherits
  `currentColor` (chip ink, `--color-on-ink` when pressed); the dot `.wf-cu-chip-dot` stays the colour carrier.
- **Coincidence lines** (`WindowComingUpEntryParts.jsx` ~426): the line's type icon, else its family's.
- **Row tiles** (`shared/FamilyTile.jsx`, callers `WindowComingUpEntryParts.jsx` ~289, `FurtherAheadSplit.jsx` ~106/183): FamilyTile
  takes `type`; a type that maps draws `TopicIcon` in the tinted tile (`color: var(--wf-cu-accent)`); otherwise its family path;
  otherwise the calendar. The warning tile is unchanged.
- **Map location sheet badges** (`forecastDetailFacts.js` `detailBadges`): the `glyph` string becomes an `icon` type: dust (Pro
  and LITE) → DUST, inversion → INVERSION, mist → MIST, bluebell → BLUEBELL, sea state → BIG_SEAS, surge → STORM_SURGE. The
  rising-tide badge keeps ⚠️ (a hazard, not a topic). The renderer draws `TopicIcon` aria-hidden where it drew the glyph.
- **Dead data**: remove `glyph` from `topicPalette.js` and the `glyph` `mapTopics.js` passes on (nothing renders it since F5j T3),
  and their tests.
- **Accessible names**: every glyph site is aria-hidden today and no aria-label contains an emoji; keep the icon an aria-hidden
  element, never CSS `::before`. Tests that read `textContent` ("🌊Coastal") change to the label alone plus `[data-icon]`.
- **Guard** `src/test/noTopicEmojiGuard.test.js`, built like `noBoltGuard.test.js` (banned strings assembled from code points):
  bans `comingUpGlyphs`, `CHIP_GLYPHS`, `FAMILY_GLYPHS` anywhere in `src`, and the retired emoji (🌊 🌌 ☀️ 🏜️ ☁️ ◐ 🌙 🌘 🌫️ 🌸) in
  `FurtherAhead*`, `WindowComingUp*`, `shared/FamilyTile.jsx`, `WindowGlanceLanes*`, `topicPalette.js`, `forecastDetailFacts.js`.
- **Size rules**: `WindowComingUpEntryParts.jsx` is near the 500-line limit; the mapping lives in the util. Never add a suppression.
- **Docs**: `screen-spec.md` §6 ("one icon per served `family`" becomes per type, family fallback); `reference/plan-tab.md`
  Further ahead; the guide `landing/guide/further-ahead.html` glossary (its `<dt>` emoji, ~50–71) and
  `reading-the-forecast.html` ~106 per `website-editorial-guide.md` (inline SVG or the guide's own icon convention, whichever
  the guide already uses; no development language); retake `further-ahead-filters`, `further-ahead-list`, `further-ahead-tide`
  and `shot-ahead` with `frontend/scripts/guide-shots`. Changelog.

## F5k2: This week's lanes (one PR, after F5k1)

- `WindowGlanceLanesParts.jsx` `TopicLaneContent`: the `.wf-lane-sw` square becomes `TopicIcon` at 1em with `color: var(--c)`.
  Lanes are keyed by backend topic type already (the chip's `type`), so the icon is `topicIconKey(type)`.
- Rewrite the forced-colors rule (`index.css` ~2082, a CanvasText border on the square) for the icon (`color: CanvasText`).
- The heat-card text chips (`HeatTopicChips.jsx`) are unchanged: they hold eclipse clocks only and the card is ~137px wide.
- Check the colour contrast of each topic colour as a 1.7-stroke line on the card background (the square was a fill); report
  any topic colour below 3:1 rather than changing the palette.
- Docs: `screen-spec.md` This week, `reference/plan-tab.md` lanes (~233–246); retake `this-week-top`, `this-week-days`,
  `this-week-phone`, `quiet-days`, `this-week-warning`. Changelog.

## Review

Each PR: the builder renders the changed surfaces at 1280 and 390 from the E2E fixture and looks at them; one or two read-only
reviewers (correctness and a11y; visual and docs) before the PR.
