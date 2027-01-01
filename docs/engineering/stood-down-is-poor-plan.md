# A stood-down place reads "Poor" (plan)

**Status:** plan, 2026-12-29; C1 and C2 built. **Follows** `near-term-cloud-line-plan.md` Part A (the reason sentence), which merged
first (#2784). Revised the same day after two adversarial reviews.

## 1. What the owner decided (2026-12-29)

- A place the weather check ruled out, so that Claude was never asked, reads **Poor** wherever a reader sees it. This
  **replaces** the "Stood down" exemption in `verdict-words-plan.md` R1.
- The stand-down hatching is **removed** (it replaces `big-seas-plan.md` F3/F4 and Q9 on that point).

The aim is one scale and a simpler screen: **Worth it**, **Maybe**, **Poor**, and **Not rated** only where nobody has looked.

## 2. Rules

- **P1. A word, never a star.** No rating is stored or served for these places. Averages, Best picks, "k of m worth it", the
  verdict sample gate, the calibration data and every API payload stay as they are, with two exceptions, both in C1:
  Ask's status text for a place, and one new field on the forecast history answer. No Claude call is added.
- **P2. Only a weather stand-down becomes Poor:** a **score row** whose `displayVerdict` is `STAND_DOWN`, with no rating and a
  reason other than `TIDE_MISALIGNED`. On a sunrise or sunset only, never an astro or aurora night.
  - A `STAND_DOWN` known only from the briefing slot reads **Not rated**, not Poor. The slot is the briefing's own pre-screen, and it
    stands a coastal place down for the tide alone (`BriefingSlotBuilder`), under a clear sky and with nothing sent to Claude.
    "Poor" there would be false, and would show a Lite reader a Pro tide fact. Today it reads "Stood down", so this also
    closes that leak.
  - `UNRATED` stays "Not rated", `AWAITING` stays "Not scored yet", and "Too few rated" stays.
- **P3. The reason goes with it.** Where there is room for a sentence (the place card), the Part A sentence explains the Poor.
- **P4. Same word, same treatment.** A stood-down Poor and a rated Poor look alike and follow the same filters. No separate
  label style, count, key or toggle.
- **P5. The "not rated yet" hatch stays.** It becomes the only hatch, with one meaning: nobody has looked here yet.
- **P6. Nights, past-window stars and "How was it?" do not change**, except for the words in §3 C1. Nights already speak words
  (`night-words-plan.md`), but nothing is ever stood down on one.
- **P7. Poor is the verdict; "ruled out by the weather" is the reason.** Do not join them where one will do. "Stood down" and
  "stand-down" leave all reader copy, spoken names included. They stay in code, in Operations and in the API.

## 3. Phases (one PR each)

### C1. The words and the hatch

| Where | Today | After |
|---|---|---|
| Place card, Ask pick card, every caller of `unratedSlotWord` | Stood down | Poor (P2), drawn as a rated Poor is (the pill, the window row's mark; P4); a past window with no score row reads the forecast row's reason |
| Your places row, every window ruled out and none unrated | not rated yet | Poor (quiet) |
| Area sheet spot row, the same | Not rated | Poor |
| Map place label, seen and spoken | stood down · cloud | Poor · cloud |
| Map place label's glyph | the hatch swatch | the Poor mark other Poor labels wear |
| Map region label | stood down · cloud | Poor · cloud |
| History graph key and spoken points | stood down | ruled out by the weather |
| Trip plan pill and lines | stood down. The weather looked poor. | Poor. Ruled out by the weather. |
| Home card Best row, all ruled out | stood down by the weather | ruled out by the weather |
| Home card Best row, some ruled out (and its spoken twin) | some places stood down | some ruled out, none rated yet |
| Rest line tooltip | Stood down by the weather / for fog | Ruled out by the weather / by fog |
| Map, unscored window lines (both) | Stood down by the weather … | Ruled out by the weather … |
| Thumbnail's spoken clause | N locations stood down by the weather | N locations ruled out by the weather |
| Map legend, the unscored "Ruled out by the weather" line's empty swatch box | box | none |
| Map legend note | Colour appears only near rated locations | Colour appears only near places we've checked |
| Map legend, footer count, phone Layers entry | "Stood down" group; "· N stood down" | Removed |
| Admin toggle | stand-down, with the hatch swatch | ruled out, no swatch (goes in C2) |
| Ask's status text to the model (`PlaceMatching`) | Not rated for this window | Poor: ruled out by the weather, so not rated |

**History (`movedWords`).** A stand-down is no longer a gap; only `NOT_RATED` is. When the **last** point is a stand-down, one
sentence covers every case, whatever came before:

> Poor since 02:00 today: ruled out by the weather. Previously Worth it.

- "Since" is the start of the unbroken run of Poor, rated or ruled out. "Previously" is left out when there is no earlier word.
- When the last point is a **rating**, an earlier stand-down reads as Poor in the ordinary sentences ("Maybe, improved slightly
  since last night"). Where they need a size of move it counts as 2, the nearest Poor. This number is never shown.
- The first view's short line stays absent when the last point is a stand-down: the Part A sentence is already there.
- A past window speaks stars (R13): "Ruled out by the weather at 02:00 today. 4★ before that."
- The graph keeps the dash in its lane below 1★. A dot on a star row would show a rating nobody gave.

**Trip plans.**

- Rated Poor to ruled out is not a change. The line for a ruled-out place always gives the reason.
- Ruled out to Maybe or better says what it was: "Worth it, up from Poor".
- No place rated, at least one ruled out: "Neither place looks promising so far."
- The "A is highest rated, Poor" line goes when any place is ruled out.

**Why a place is not rated (owner, 2026-12-29).** When changeable weather is the reason, the place card says so under
"Not rated", in the same spot as the Part A sentence:

> The weather is too changeable to call this far ahead. We'll look again nearer the time.

- **"Nearer the time", not "once the weather settles":** today and tomorrow are rated even in unsettled weather, unless ruled
  out, so the weather does not have to settle first.
- **Source.** The card's existing `GET /api/forecast/history` read, with no new request. Its points cannot carry the reason:
  the builder drops not-rated points that come before any rating, so a place never rated has an empty history. Add one
  boolean, `tooChangeable`, to `ForecastHistory` itself. `ForecastHistoryBuilder.latestSkipTooChangeable` already works it
  out, and trip plans already serve it.
- **When it is true.** The place is not rated now, the event is still two or more days off, the newest skip was for
  changeable weather two or three days ahead, and nothing has been sent to Claude or failed (`SKIPPED_ERROR`) since. Without the last test, a place waiting for its result would wrongly blame the weather.
- **When it shows.** Only beside the word "Not rated", on a sunrise or sunset still ahead. Not while loading, after a failed
  read, on wildlife hides, or outside a Lite reader's picks.
- **Pro and Admin only**, because that endpoint is. Lite readers see "Not rated" alone.
- Every other cause (still on its way, failed, tide off and not yet looked at) stays plain "Not rated". We do not guess.

**The hatch:**

- Delete the stand-down paint (`paintStandDown`, `paintStandDownLayer`, `standRule`, the kernel's `stood` option and its faded
  beyond-the-tier twin), its tokens, swatch, legend keys and phone Layers entry.
- **Keep** `stoodField`: these places still colour the field at the 1★ level. The dark veil goes, so the cool colour is what shows.
- **Ramp.** Show the colour ramp, on phone and desktop, whenever ruled-out colour is painted. Today an unscored window hides it.
- **Keep** the evidence rule: a window where every place was ruled out must not fall back to the whole-plate "not rated" hatch.
- **New:** the "not rated" hatch must also give way to ruled-out places, as it does to rated ones, in all
  three mask calls (tiles, within the tier, beyond it). Until now the veil hid it.

### C2. The map treats them as Poor

**Design.** One flag on the place, `ruledOut` (P2's test, in one helper), one helper for filter and sort rank, and one for the
face. Never a stand-in `rating: 1`: it would leak into "N rated", bests and medallions.

- **Filter.** Under **Any** they show like other Poor places. Under **Maybe and up** and **Worth it** they are hidden, with the
  same exemption rated Poor places have (a coastal place with a served tide fact stays). The Admin toggle goes, and its
  saved key is cleared.
- **Labels.** They use the ordinary Poor label in the ordinary pass; the separate pass and style go. **This reverses
  `stood-down-place-labels-plan.md`:** today these places are named from zoom 11.2 whatever the filter says, while places
  Claude rated Poor are hidden by default. On a past window the label reads Poor with no star.
- **Hidden count.** The legend footer says "19 Poor hidden by filter", counting rated and ruled-out Poor together. So the cool
  ground is still explained in words (R16) when the default filter hides its names.
- **Region labels.** A wholly ruled-out region **must keep its name label**, under every filter, because the label also carries
  its Met Office warning. Region labels are therefore built with the ruled-out points, not from the filtered pool alone.
  The "Poor · cloud" second line goes.
- **List and region panel.** They sort with the Poor places, by drive time, and carry the word Poor. The rating filter still
  applies when nothing is rated.
- **Selection and Find.** A ruled-out place opened from Find, a plan or a link relaxes the filter as a rated Poor one does, and
  stays labelled while selected.
- **Warnings.** The warning view counts them among the places the filter hides.
- **Astro nights** ignore the sunset's stand-down altogether. Today it hides a place rated for stargazing
  (`isStandDownLocation` leaves out aurora but not astro).

### Docs and the guide (with the phase that changes them)

`screen-spec.md`, `reference/map-tab.md`, `reference/plan-tab.md`, `reference/architecture-decisions.md` (licensed members g, h, i
and j go; the word rule joins), a superseded note at the top of the plans named above, and the guide pages: `reading-the-forecast`,
`map`, `this-week` and `weather-warnings` (its "hatching is not a warning" note goes). Guide edits follow
`website-editorial-guide.md`: change the facts, leave the voice.

## 4. Tests

- One test scans rendered reader copy for "stood down" and "stand-down" and fails on any, Operations excepted.
- A ruled-out place reads Poor on each surface in the table. `UNRATED`, `AWAITING`, a slot-only stand-down (tide off under a clear
  sky, a wood, a retracted row) and every night do not. The tide case is tested for a Lite reader.
- Averages, Best picks, "k of m" and the served payloads are the same with and without the change.
- History, by last point: Worth it, Maybe or Poor then ruled out; ruled out then each word; only ruled out; a `NOT_RATED` gap
  between; a past window.
- Trip plan: one ruled out with one not rated; one rated Poor with one ruled out; ruled out to Worth it; one place alone.
- Field: a wholly ruled-out window has cool colour and no hatch; an unrated place beside a ruled-out one hatches only its own
  ground.
- Too changeable: never rated and skipped (the empty-history case); rated then withdrawn; skipped then sent and still waiting
  (no line); a slot-only tide stand-down; rated; past; Lite; a failed read.
- C2: each filter step; the coastal exemption; a selected ruled-out place; a wholly ruled-out region with a warning under Maybe
  and up; a stargazing 4★ after a ruled-out sunset; and each pool reader with a null rating (label, tooltip, region panel,
  list, Find, warning view, counts).

## 5. Not in this plan

- Counting ruled-out places towards a region's verdict. A region with 6 rated and 19 ruled out still says "Too few rated",
  though we know 19 are Poor. That changes served verdicts and picks, so it needs its own decision.
- Any change to when a place is ruled out (`near-term-cloud-line-plan.md` Part B).
