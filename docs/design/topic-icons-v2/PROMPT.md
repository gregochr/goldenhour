# Fell F5j T1b: redraw the hot-topic icons after the badge-size review

**Owner decision (2026-12-18):** adopt the icon review in `review.html` (screenshot: `review-1280.png`). In summary, six icons say the wrong thing at badge size and five more read as something else. The changes:

| Change | Types | Why |
|---|---|---|
| **Must** | MIST | Wavy ≈ is the app's own tide sign (Further ahead) and the general sign for water. Now straight fog lines, like a weather map's fog symbol. |
| | AURORA | The ✦ sparkle is the Ask button. Now curtains rising off the horizon. |
| | BIG_SEAS | The lightning bolt says thunderstorm. Now the **breaking wave** (the owner's "tidal wave" idea goes here; see below). |
| | SPRING_TIDE, KING_TIDE | Identical sine waves today. Now a wave plus the moon that causes the tide: open moon for spring, full filled moon for king. |
| | STORM_SURGE | The arrow standing on a wave has Snow and mist's silhouette: 0.80 alike at badge size, the worst pair on the map. Now two waves with the arrow beside them: "the water is up". |
| **Should** | INVERSION | Read as a warning triangle or a sail. Now a peak rising out of a cloud sea. |
| | CLEARANCE | Read as a sunrise. Now the sun breaking from cloud. |
| | SUPERMOON | The dashed ring read as a cog or spinner. Now a big moon with craters. |
| | ECLIPSE | The half disc read as the contrast/dark-mode toggle. Now a dark disc sliding across the sun. |
| | FROST_MIST | "+" read as "add". Now an ice crystal at top-left, kept away from King tide's top-right moon. |
| **Follow** | SNOW_MIST, SEA_MIST, DUST, NLC | Match the new fog lines, a denser haze and no sparkle. |
| **Keep** | SNOW_FRESH, SNOW_TOPS, BLUEBELL, METEOR, EQUINOX, LUNAR_ECLIPSE | |

**Storm surge vs big seas.** The breaking wave goes to **Big seas**, which is about waves. Storm surge is about the water level, so it keeps the arrow. They often turn up at the same harbour on the same stormy day, so only one can be the curl. **If any T2 work redraws STORM_SURGE as a breaking wave, drop that.**

Measured: for pairs of place-marking topics that can share a map, the worst look-alike score drops from **0.80 to 0.66** (Fresh snow vs Snow and mist, which should look related). Method and numbers are in `reference/` (`sim.html` / `sim.js` render each icon at 14px at 2× and take the mean-centred correlation, best over ±2px shifts). They're for reference only; don't commit them.

Repo state checked: main @ cc4267d. **`TopicIcon.jsx` and `TopicIcon.test.jsx` in this bundle are drop-in replacements.** I ran them against cc4267d: 113 tests pass, and eslint is clean.

---

## 1. Icons
1. Replace `frontend/src/components/map/TopicIcon.jsx` with the bundled file. It:
   - redraws the 15 icons;
   - removes the shared `wave` key (every type now has its own drawing, and `topicIconKey` returns the type or `dot`);
   - drops the `BOLT_PATH` import;
   - moves the licensed fills from BIG_SEAS and ECLIPSE to **KING_TIDE and ECLIPSE**.
2. Replace `frontend/src/test/TopicIcon.test.jsx` with the bundled file. Its changes:
   - `LICENSED_FILLS` updated;
   - "same wave" becomes "spring and king differ by their moon";
   - "no two share except the tides" becomes "every type has its own drawing";
   - three new clash tests: mist has no curves; aurora and NLC are not the Ask sparkle; big seas has no fill.

## 2. One Big seas picture everywhere: delete the bolt
Big seas shows a bolt in seven other places. Swap each for `<TopicIcon type="BIG_SEAS" className="…" />`, keeping each site's existing sizing class, then **delete `BoltIcon.jsx`**:
- `BigSeasChip.jsx:58`
- `BigSeasLine.jsx:60`
- `MapLegendPanel.jsx:281`
- `MapPeekSheetParts.jsx:329`
- `MapPhonePeekLayers.jsx:247`
- `MapTopicChips.jsx:117` (`chip.bigSeas ? <BoltIcon /> : chip.glyph`: Big seas now goes through `TopicIcon` like every other chip)
- `WindowControlParts.jsx:289`

Then:
- **CSS:** `.wf-bolt` (`index.css` ~6184) sized the bolt in `em` beside text (0.72em × 1em). Give the topic icon the same job with a small rule, e.g. `.wf-topic-ico-inline { width: 1em; height: 1em; vertical-align: -0.15em }`. Check each site at its real size, then delete `.wf-bolt` and its comments (~6179, ~6989). Re-check the colour each site applied (`--color-tide`, the badge ink): `TopicIcon` uses `currentColor`, as the bolt did.
- **Comments:** `utils/mapTopics.js:48` names `BoltIcon` as Big seas' glyph; update it.
- **Tests that find the bolt by `data-testid="wf-bolt"` or `.wf-bolt`:** switch to `[data-icon="BIG_SEAS"]`. That's `BigSeasLine.test.jsx:128`, `MapLabelsBigSeas.test.jsx:169`, `MapViewBigSeas.test.jsx:219`, `WindowControl.test.jsx:907`, `MapTopicChips.test.jsx:55` and `MapLegendPanel.test.jsx:383`. Keep their `aria-hidden` checks.
- **Guard:** add a grep test, or extend an existing one, so `BoltIcon`, `wf-bolt` and `U+26A1` never come back in `frontend/src`.

## 3. User guide
- `landing/guide/map.html:145`: "…get a lightning-bolt chip." becomes "…get a big-seas chip, marked with a breaking wave."
- Retake any guide screenshot that shows a bolt, a topic badge or a topic chip (grep the capture script for Big seas and topic states): at least `map-hot-topics.webp` and the legend shot if the legend shows the Big seas key. Use the existing capture script.
- `reading-the-forecast.html:106` uses an emoji per family (🌊 Coastal). Leave it: This week's and Further ahead's emoji move to these icons in a separate pass (see below).

## 4. Landing page
Grep `landing/*.html` and the landing images for the bolt or topic badges. Retake only images that show them.

## 5. Docs and changelog
- `docs/engineering/map-topics-back-plan.md` T1 table (~line 60–75): update the icon descriptions, and add a line under T2 saying STORM_SURGE keeps its rising-water arrow and the breaking wave belongs to BIG_SEAS.
- `docs/design/fell-restyle/DECISIONS.md`: record the review (link `docs/design/topic-icons-v2/`).
- Copy this bundle's `review.html` and `review-1280.png` to `docs/design/topic-icons-v2/`.
- `changelog.d/<date>-f5j-topic-icons-v2.md`: "Clearer hot-topic icons on the map: mist is drawn as fog, not water; aurora as curtains; big seas as a breaking wave instead of a lightning bolt; spring and king tides show their moon; storm surge shows the sea rising."

## Not in this change (flag in the PR)
This week's and Further ahead's topic chips still use emoji and their own glyphs (Further ahead's tide row is ≋ and its meteor row is a sparkle). Moving them to `TopicIcon`, so each topic has one picture everywhere, is the next pass.
