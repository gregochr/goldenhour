# Fell F5h: hot topics back on the map, several at once, a symbol per topic

**Owner decisions (2026-12-18):**
1. **Hot-topic chips come back onto the map.** F5e moved them into the window menu's pull-down, where the owner couldn't find them. Worse, a topic selected from This week showed only a faint ring, with no name and no way to switch it off.
2. **Topics switch on independently.** Today it's one topic or none, and pressing a second switches the first off. From now on, Fresh snow and Mist can both be on. Snow up on the fells and mist down in the dales answer the same question ("where's the good stuff?"), usually in different places.
3. **Each topic marks its places with its own symbol.** This replaces the shared ring. The symbols are ink line icons in a small round badge, with no colour, so warmth keeps meaning "worth going".
4. **Compact chips.** Desktop and tablet: on the toolbar row, name only. Phone: a slim column of icon buttons at the right edge, so no strip of map is lost across the top.

Prototype (open it in a browser and click): `prototype.html`. Screens: `screens/1`–`5`. The prototype's places and forecast are illustrative; match its look and behaviour, not its data.

Repo state checked: main @ 4e66d6c.

---

## 1. Selection model: one topic becomes a set (`MapView.jsx`)

`selectedTopic` (string or null) becomes `selectedTopics`: an ordered array of types, in the order the reader switched them on, with no duplicates. Rewrite every reader of it; don't keep a "primary" or a compatibility shim. Today there are 16 references. Rework each one:

- **`activeTopicChip`** becomes `activeTopicChips` (the chips whose type is in the set and on this window).
- **Reconciliation effect** (~3904): drop any type no longer on the window, not the whole selection.
  - If one or more types drop, announce "Mist is not on this window." (or "Fresh snow and Mist are not on this window.").
  - If the set becomes empty and the High-water row is arriving, keep today's one-sentence Big seas replacement.
- **Topic door from This week** (~3913, `topicDoorStep` / `pickTopicFromStrip` / `pickTopic`): arriving from a This week chip sets the selection to **exactly that one topic**, replacing any earlier selection. That's how the map opens on what you came to see. The nonce rules (a)–(e) don't change.
- **Big seas auto-selection on the High-water row** (~3941): *adds* `BIG_SEAS` to the set on arrival instead of replacing everything, and records that it was added automatically. On leaving, remove `BIG_SEAS` only if it was added automatically. Other topics the reader switched on are untouched. Rewrite the "replaced" announcement as "Big seas on." (nothing was replaced).
- **`toggleTopic`** (~4089) toggles one type's membership. The announcement says what changed and what's showing, e.g. "Mist on. Showing Fresh snow and Mist." or "Fresh snow off. Showing Mist." or "Mist off. No topics showing." The LITE tide-locked path is unchanged: a locked type never enters the set and opens the upsell.
- **Escape ladder** (~5825): one press clears **all** topics (one level, as now), announcing "Topics cleared."
- **Dimming** (`mapTopicDimCascade`): ordinary place markers dim when they're outside the **union** of the selected topics' places. No topics, no dimming, as now.
- **`topicRingColour` / `topicRingColourFor`**: delete them. The symbols are ink, see §3.

Map state that's saved or put in the URL (if `selectedTopic` is persisted anywhere): store the array. An old saved single value must load as a one-item array.

## 2. Where the chips live

### Desktop and tablet (`MapTopLeftChrome.jsx`, the toolbar row)
- The chips go **on the toolbar row**, after Regions / List / Tide / Filters, separated by a 1px divider in `--color-edge`. See screen 2.
- Each chip is **icon + name only**, with no count or detail. The detail ("~13 cm", "16 places", "Kp 5") goes in the chip's `title` and in its accessible name. Keep today's state-independent name pattern, e.g. "Mist, 16 places"; `aria-pressed` carries the state.
- Exception: a tide topic with high water on the light keeps its short `HW on the light` mark, because that is the reason to go.
- Off: `--color-surface` glass with an `--color-edge` border. On: the Fell "on" button style (`--color-on` fill, on-ink text). No amber.
- The row wraps to a second line rather than overflowing if a window has many topics.
- **No topics on the window, no divider and no chips.**

### Phone
- A **slim column of round icon buttons at the map's top-right edge**, 8px from the edge, 8px apart. See screens 4 and 5.
- Each button is 36px, with its touch area extended to 44px (`::after { inset: -4px }`).
- `aria-label` is the chip's accessible name. A long-press or hover shows the name (`title`).
- Same off and on styles as desktop.
- Check it can't collide with anything else at the top-right of the phone map: if something lives there, the column goes under it.

### Whole-sky topics (`WHOLE_SKY_TOPIC_TYPES`: aurora, NLC, meteors, supermoon, equinox, eclipses)
They mark no places, as now. When one is on, it shows one line as a single-line pill:
- Desktop: under the toolbar row, e.g. `✦ Aurora tonight · Kp 5 · glow across the UK, any dark north view` (built from today's `skyWideNotice`).
- Phone: just above the legend at the bottom-left, shortened, e.g. `✦ Aurora · Kp 5 · glow across the UK`.
- Several whole-sky topics on together: one line each, newest at the bottom.

### The pull-down (`MapPulldownBlock.jsx`)
- **Remove the topic chips from it.**
- It keeps the window's light (blue and golden hour), the Big seas line with its high-water jump buttons, the Pro tide-at-the-light line (`MapTideDetail`) and, on the phone, the origin.
- Rename the "Also this window" heading if the big-seas line is all that's left under it, e.g. "Tide this window". If nothing is left under it, drop the heading.
- Update `pulldownHasContent`.
- `MapTopicChips.jsx` keeps its focus-parking logic (it moves with the chips) but takes a `layout: 'row' | 'column'` prop. Delete the "Fell F5e: sits in the pull-down" comment.

## 3. Symbols instead of rings (`MapTopicRings.jsx` → `MapTopicSymbols.jsx`)

- **Delete the ring layer:** the 22px ring, halo, glow and their constants. Keep the lesson in its comment about owning and removing the per-pane renderer, if the new layer uses a Leaflet pane.
- **A symbol is a 22px round badge** with a `--color-surface` fill, a 1.5px `--color-ink` border, a 2px `--glass` outer ring that lifts it off the heat field, and a 14px ink line icon (stroke 1.7, round caps and joins).
- **A place under several selected topics** shows all their badges side by side, in selection order. Castlerigg in the prototype shows ❄ and ≋.
- **A rated place's badges sit in front of its chip**, inside the same marker. A topic place without a chip at this zoom shows its badges alone.
- **Pressing a badge does what pressing its place does:** it opens the place callout. The callout should name the topics on at that place, e.g. "Fresh snow · ~13 cm on the tops". If it doesn't already, add one line.
- **Label priority:** in the label-obstacle pass, places under a selected topic win label space over places with none. Then rating decides, as now. When a topic place's chip can't fit, show its badges alone at the place (nudged up to ~24px to clear neighbours). Never drop the symbol. A place with no topic and no room becomes the usual dot.
- **No marker clustering** (CLAUDE.md). If density bites, nudge; don't cluster.

### The icon set (new `TopicIcon.jsx`, one SVG per type)
The badges and chips need a line icon per topic type. Today's `TOPIC_META` glyphs are colour emoji, which render differently on each platform and can't take the ink colour. Two topics that can be on together on one window must never share an icon. Draw them on a 16-unit grid, all with the same stroke:

| Types | Icon |
|---|---|
| SNOW_FRESH | snowflake (three crossed strokes with chevron tips; as in the prototype) |
| SNOW_TOPS | mountain outline with a snow-cap line |
| SNOW_MIST | snowflake over one mist line |
| MIST | three lines, top and bottom gently waved (prototype) |
| SEA_MIST | mist lines over a small wave |
| FROST_MIST | mist lines with a small frost star |
| INVERSION | cloud-sea line with a peak poking through |
| CLEARANCE | sun half out from a cloud edge |
| DUST | sun disc with three dots |
| BLUEBELL | bell flower on a stem |
| KING_TIDE, SPRING_TIDE, STORM_SURGE | wave (STORM_SURGE adds an up-arrow; KING and SPRING are day-scoped and never both on one window) |
| BIG_SEAS | the existing `BoltIcon` |
| AURORA | four-point sparkle (prototype) |
| NLC | sparkle with a thin arc |
| METEOR | short streak with a head |
| SUPERMOON | full disc, a larger ring |
| EQUINOX | sun on a horizon line |
| ECLIPSE, LUNAR_ECLIPSE | half-filled disc / crescent |
| unknown type | a plain dot (as `topicFallback` today) |

- **Test:** add a mirror test, in the same style as `windowFirstTopics.test.js` (its own literal list of the backend's 20 types plus `BIG_SEAS`). It checks that every type has an icon and that no two region-scoped types that can share a window share an icon.
- **This week's chips keep their emoji and swatches for now.** Using these icons there too is a separate pass; flag it in the PR.

## 4. Tests

**Update:**
- `MapTopicChips.test.jsx`, `MapViewTopics.test.jsx` (selection now a set; the second press adds rather than replaces);
- `MapTopicRings.test.jsx` → `MapTopicSymbols.test.jsx`;
- `mapTopicDimCascade.test.jsx` (union);
- `MapTideLocked.test.jsx`, `AskPeekStateTable.test.jsx`, `MapCanvasLayers.test.jsx`, `highWaterUtils.test.js`, `test/topicHost.js`;
- any test that opens the pull-down to reach a chip.

**Add:**
1. Two topics on at once; both chips `aria-pressed="true"`; both sets of badges drawn; a shared place shows both badges.
2. Arriving from This week with Mist while Fresh snow was on: only Mist is on.
3. The High-water row adds Big seas and removes it on leaving only if it added it; a reader-chosen Mist survives both.
4. Escape clears all topics in one press, with one announcement.
5. A type dropping off the window removes only that type.
6. The desktop chips render in the toolbar row, and the phone chips render as a column at the right edge (class or test id plus computed `flex-direction: column` at 390px).
7. No topics on the window: no divider, no chips, no phone column.
8. The pull-down no longer contains topic chips.
9. Label priority: under crowding, a topic place keeps its badge when its chip is dropped.

e2e smoke: at 390 and 1280, switch on two topics and check both chips stay pressed and the page doesn't scroll sideways.

## 5. User guide (`landing/guide/map.html`)

- **§ "Hot topics in the window menu"** (`#hot-topics`, lines 109–112): retitle it **"Hot topics on the map"** and rewrite the paragraph:
  > When the sunrise or sunset you're on has hot topics (notable conditions such as fresh snow, mist or a king tide), they appear as buttons on the map: after the toolbar on a computer or tablet, and down the right edge on a phone. Switch on as many as you like. Each marks its places with its own symbol, so you can see the snow on the fells and the mist in the dales together, and a place with two topics shows both. Topics like an aurora that cover the whole sky mark no places; they add a line instead. Press a symbol to open its place. Opening the map from a topic in This week switches that topic on.
- Keep the Pro tide line sentence but move it to describe the pull-down, which still holds the light, Big seas and the tide at the light.
- **Line 52** (the window control): remove "then Also this window: a chip for each hot topic…" from the description of the window menu. Line 62 (numbered item 7) only mentions the light, so leave it.
- **Screenshots:** retake `shots/map-hot-topics.webp` as the map's top-left with two topics on, and its alt text and caption. Also retake `map-sunset.webp` and `map-phone.webp` if their windows have topics. Use the existing capture script (`frontend/scripts/guide-shots/shots.mjs`; F5e changed its hot-topics shot, so change it back to the map).
- Check `further-ahead.html` for any "window menu" wording about topics.

## 6. Landing page
Grep `landing/*.html` for the window menu or topic chips. The home page's map images (`map-phone.webp`, `field-map.webp`, `field-decide.webp`) need retaking only if they show a window with topics.

## 7. Docs
- `docs/engineering/reference/map-tab.md` and `docs/engineering/screen-spec.md`: chips on the toolbar row / phone column, a multi-select set, symbols not rings, the pull-down's new contents.
- `docs/design/fell-restyle/DECISIONS.md`: record "F5h reverses F5e's move of the topic chips into the pull-down; reason: discoverability, and a selected topic must always be visible and switchable on the map."

## 8. Changelog
Add `changelog.d/<date>-fell-f5h-map-topics.md`:
> "Hot topics are back on the map: after the toolbar on a computer, down the right edge on a phone. Switch on several at once, and each marks its places with its own symbol, so fresh snow on the fells and mist in the dales show together. The faint topic rings are gone."

## Delete, don't hide
- The ring layer, its constants and its colour helper.
- The chips' place in the pull-down and its CSS.
- The F5e comments that describe chips in the pull-down.
- Any `selectedTopic` singular naming.
- CSS left unused by the move (grep `wf-topic`, `wf-win-pull` topic rules).
