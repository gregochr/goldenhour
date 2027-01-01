# This week: the answer first, each thing said once (plan)

> **Amended 2026-12-31** (`yellow-warnings-below-cards-plan.md`): only Amber and Red warning lanes stay first in the day;
> a Yellow warning leads the day block under the cards.

Owner's brief of 2026-12-30 (`this-week-handoff`). A first-time reader could not find tomorrow's forecast: it was the
eighth thing down, and snow was said six times. **No fact is removed.** Each day is reordered, what repeats is merged,
what is left is capped, and the warning is said once. No feature flag, no role gating, for every reader.

## 1. The order of a day (phone and desktop)

1. the day header; 2. the day's **warning lanes**; 3. the **sunrise and sunset cards**; 4. **"Also tomorrow"**: watched
lanes, then the day's topic lanes; 5. **"Tomorrow night"**: the night's topic lanes.

- `WindowGlanceLanes` splits in two: `WindowWarningLanes` (warnings, credit, stale line) before the cards, and
  `WindowGlanceLanes` (watched and topic lanes, their labels and "+N more") after them. On the phone both stay **inside** the day's
  `.wf-day-body`, whose wrapper and quiet fold are unchanged: cards never remount.
- Desktop: warnings stay between `.wf-dhrow` and the AM row; the rest follows the PM row. Each block (day, night) is
  three grids on the matrix's `--dc` tracks: a label row, the `<ul>` of lanes, a row of "+N more" buttons. Lanes keep
  their grid placement (`--ls`, `--le`, `--lr`), and rows restart at 1 in each block. The night block follows the day
  block. New rows join the selector that grants the `--dc` tracks, and buttons take the lanes' `scroll-margin-top`. On a phone, labels and buttons sit
  inside `.wf-lanecell` (`.wf-day-body` is `display: contents`). Neither may break the sticky `.wf-dhrow` or the rails, each pinned over its own row.
  (The desktop's three grids and the night band after the day block are superseded: one grid, each night under its own
  day. See `days-ahead-lanes-plan.md`, "Nights under their own day".)
- **Labels** (12/700 ink-2) come from one helper beside `dayNames.js`: "Also today", "Also tomorrow", "Also on Friday";
  "Tonight", "Tomorrow night", "Friday night". A label is drawn on a day **only when a lane of that block sits under
  that day** (a desktop column a multi-day lane covers counts). A day with neither draws nothing after its cards.

## 2. Families and nights (the server's table)

One table, `TopicFamilies`, next to `TopicRarity`; a test requires an entry for every emitted type (as `TopicRarityTest` does).

| Type | Family (label) | Night | | Type | Family | Night |
|---|---|---|---|---|---|---|
| SNOW_FRESH | SNOW ("Snow") | no | | AURORA | own | **yes** |
| SNOW_POSSIBLE | SNOW | no | | NLC | own | **yes** |
| SNOW_TOPS | SNOW | no | | METEOR | own | **yes** |
| SNOW_MIST | SNOW | no | | LUNAR_ECLIPSE | own | **yes**, unless stamped `SUNRISE` |
| MIST | MIST ("Mist") | no | | SUPERMOON | own | **yes** |
| FROST_MIST | MIST | no | | all others | own | no |
| SEA_MIST | MIST | no | | | | |

- There is no `SNOW` type; the brief's fourth is `SNOW_MIST`, which says snow on the same day, so it joins the family.
- SUPERMOON is anchored `NIGHT` by `HotTopicEventEnricher`: the app already treats it as the night's. A lunar
  eclipse dated D and stamped `SUNRISE` peaks in D's own small hours or morning, so "D night" would name the wrong night: it stays in D's day block.
- Served on each `hotTopics[]` entry: `family` and `familyLabel` (omitted when null) and `night` (always present). They are
  computed from the type (and `eventType`), so an old cached briefing gains them too (a stored copy is ignored on read).
- Served on `glance`: `inFamily`, omitted when null: the topic's part of its family's line, **composed by the server**.

| Type | `glance.inFamily` |
|---|---|
| SNOW_FRESH | "lying", "lying, fresh ~5 cm" (today), "lying, ~11 cm more forecast" (a later day) |
| SNOW_POSSIBLE | "possible", "possible, ~8 cm" |
| SNOW_TOPS | "tops: Helvellyn" |
| SNOW_MIST | "lying with mist" or "lying with mist and frost", then the snowfall clause as SNOW_FRESH |
| MIST | "dawn likely, 1 site" / "dusk likely, 5 sites" |
| FROST_MIST | "frost at dawn, -2 °C, 1 site" |
| SEA_MIST | "sea mist at dawn, 2 sites" |

⚠️ The brief's "~11 cm lying" is not what the data says: the figure is snow **still to fall** where some already lies. The
strings above keep the served meaning. A snow type's sunrise and sunset topics on one date would say one thing twice, so
only the first of each snow type and date in the list carries `inFamily`; the others are null. The decorator sees the whole sorted list, so it
also drops what an earlier snow topic of that date already said: after `SNOW_MIST` (or `SNOW_FRESH`) says "lying", the other gives only a
snowfall figure not yet said, else null. Mist names its light, so each keeps its own. A simulated or fact-less topic may have none:
the lane is then its name alone.
`value` is unchanged (the map's notice and older clients read it).

## 3. One chip per family per day (`fourDayTiles.js`)

- Grouping key: `topic.family ?? topic.type`. Name: `familyLabel` when there is one (also with one member), else as today.
- Detail for a family: the distinct non-null `inFamily` strings in served order, joined " · ". The client composes nothing.
  Without a family: `glance.value` as today.
- Events: the union. Icon and colour: the first member's. **Tap:** one member gives type, event and door together: the first whose
  window can still be opened, else the first. (Otherwise this afternoon's "Snow" would open this morning's sunrise.)
- The lane's `sr-only` tail lists the members' names when there is more than one.
- Event id: `family:date`. No family member is a tide or a NIGHT topic, so family lanes are one day long.
- **§1.9 stands, and now fully:** the lanes' order is the served list's own (a family or run sits at its first member's index).
  The old "non-weather first, then weather" regrouping was the client's, and with a cap it would hide a storm surge behind an equinox, so
  the lanes drop it.
- **Which block:** the night's only when the topic is `night` **and** the chip covers that day. An aurora that began last night, or before
  an away day, and lives on only as this morning's tail is not "Tonight": it goes in the day block.

**The map's topic pills are not changed here.** Merging them would change which pill is pressed after a lane's tap ("Snow
lying" would become "Snow"), which the brief reserves for the owner. A Snow lane opens the map on its first member.

## 4. At most three, then "+N more"

- A day's day block shows at most **three** topic lanes and its night block at most **two**, each with its own "+N more ⌄"
  (44px, ink-2, `aria-expanded`, `aria-controls`), which opens the rest in place and then reads "Show fewer ⌃".
- **Never counted, never hidden:** warnings, watched lanes, and a topic lane that wears the reader's watched mark (`lane.watched`,
  on every day it covers, so phone and desktop agree).
- **The pipeline:** build runs (no rows) → place watched → decorate → split day and night → cap → assign rows. Today rows are assigned
  first, longest span first, which is not the served order. Quiet days, `topicLaneCount` and `laneEntryKey` keep reading the
  **uncapped** list, or a capped topic would reappear in Further ahead.
- **Each day caps itself, desktop and phone alike** (amended 2026-12-31 after review: the first rule showed a run only while
  *every* day it covered had room, so a full Monday also took it off an empty Tuesday, under a bare label). A pure function,
  `cappedLanes(lanes, columns, openDays)`, takes each day's lanes in served order and shows the first three (two at night);
  "+N more" counts what that day hides, and opening a day shows all of that day's lanes and changes no other day, so its button
  never leaves. A run is drawn on the days that show it, one lane per stretch of consecutive days (two where a full day breaks
  it), each keeping the dotted or faded edge where the run goes on; the PEAK tag only on a stretch holding the peak day, and the
  spoken name says the detail's day when the stretch does not hold it.
- **Row order:** multi-day lanes first, then watched, then single-day lanes, first fit, after the cap, so a watched date never
  pushes a run down leaving a hole under another day's label.
- State: a `Set` of `date:block` keys in the shell beside `quietOpen`: per day, per session, survives a remount.
- A folded quiet day's "N topics" chip still counts every lane.

## 5. The warning, once

- **Lane:** `[Yellow]` "Warning: snow and ice", then on the same line the credit, then `?`. The licence requires "Met Office
  Weather Warnings © Crown Copyright 2026" (weather-warnings-plan.md §12), so it is **printed in full**, 11px ink-3, as the
  link, not shortened to "Met Office ↗". The line wraps where it must. The credit is a sibling of the lane's
  button, never inside it, printed once: on a phone day's last warning, on the desktop's last warning lane. The stale line keeps
  its own row and still shows with no warning; with one, there is still one credit. `?` opens the freshness section as now.
- **Card marker** (`cardMarker`): "Warning: snow" ("Warning" with no type); level by fill, full name spoken as now, "+N" kept.
- **The map's chips** say "Warning: rain" too *(amended 2026-12-31, owner; until then the phone chip kept "Yellow rain")*: the
  phone chip through the same `shortWarningText`, the region label chips with every type. The spoken names keep the level.

## 6. The phone's filters

`useIsMobile` only: one 44px button "{drive} · {rating} ⌄" and the `?`. Drive: "Any drive", "45 min drive", "1h 30min drive",
"2h 30min drive". Rating: "Any rating", "Maybe and up", "Worth it only" (in `verdictWords.js`). " · today only" while overridden.

- It opens a `BottomSheet` holding the segmented groups, "today only" and "Back to Any". A change applies at once and the
  sheet stays open. "Back to Any" goes when pressed, so focus moves to the selected tier.
- **Modal by the shell's rules:** `back="close"` and `closeOnEscape`; in `shellLayers.js` `shellLayersUp` (Find is refused over
  it); state in the shell, cleared by `closeShellLayers`, released when the window leaves the phone layout; while it is open the
  lens is held drawn (`useLensPastWeek`'s `held`), so a choice cannot hide the bar under it.
- **Mounted beside `.wf-lens`, never inside it:** React focus and key events bubble through portals to the lens's `focusProps`
  and would fight `useLensPastWeek`'s own `focusin` listener.
- **Name:** the visible words first, then, away, "Drive from Keswick" (the sheet's group says it too).
- **Lite:** the button carries the `Pro` pill (`screen-spec.md`: the pill sits on the control). The sheet's drive group is the pill and
  the worded upsell as inline text, with no second dialog.
- **Heights:** the row grows with the 44px button. Trim the padding, measure, then update the spec's budget row, `--wf-lens-reserve`,
  `--wf-bar-h`, `LENS_GUESS_PHONE` and `lensReserveLiterals.test.js` together. The first day must not start lower than it does now.
- `WindowFirstLensDisclosure` and its CSS are deleted (`DRIVE_UPSELL_BODY` moves). The verdict readout is unchanged.

## 7. Your places

Consecutive rows with the same line text (label and printed word, "Standout" included, or the same quiet sentence) form a group:
"Tomorrow sunrise · (mark) Maybe:" then the names, visibly separated. A row alone is unchanged, and so is the order.
The DOM stays **one flat `<ul>` with one keyed `<li>` per place** (a poll's re-rank must never remount a focused button): the lead is an
`aria-hidden` prefix in the group's first item, and each button's spoken name ends with its own line. Your places keeps its **words**:
the brief's own wording for this section.

## 8. Stars for places, words for areas; one best place

**Amended 2026-12-31 (owner): no stars on This week.** No rating is printed beside a place, so a place's word can never
contradict its card's verdict. The card reads `Best: Hasty Bank` or `Standout: Bamburgh` (behind its mark), the line
`Best: tomorrow sunset · Hasty Bank ›` (phone: `Hasty Bank · tomorrow sunset ›`), a watched lane `best Craster Rocks`;
spoken "best place Hasty Bank". Your places keeps its words. Read the stars below as history; the rest of this section and
§9 stand.

- The card's place line: "Best: Hasty Bank 4★"; a Standout: "Standout: Bamburgh 5★"; spoken "best place Hasty Bank, 4 stars". The
  muted, ruled-out, "Nearest:" and withheld lines are unchanged. A watched lane's plan also names its place in stars (P2).
  It is a card-only option of `bestReachLine`, passed by `heatStripModel`: the map keeps its words, spoken and shown (`mapHeader.js`).
- This week's line: "Best: tomorrow sunset · Hasty Bank 4★ ›". Which window is best stays the served BEST pick. Its place is the
  card's `bestReach`. **With none, never a place:** "Best: tomorrow sunset · Northumberland & Tyneside, Maybe ›", the pick's region and the
  word the card itself prints (`card.verdict`), never `regionVerdict`, which may be another region's. The brief's fallback to
  the pick's place is not built: with ratings read from the slots themselves, a card with no `bestReach` shows no place, and the
  brief's own rule 3 then forbids naming one.
- Mid-line, only "Today", "Tomorrow" and "Tonight" are lowered ("Best: tomorrow sunset"), never "Thu 31". `screen-spec.md` is amended.
- Its accessible name starts with its visible words, the star read as "stars".
- On the phone the subject comes first and "Best: " is not drawn: "Craster Rocks 5★ · tonight sunset ›", or
  "Northumb., Worth it · tomorrow sunset ›" (the area's short name); the name then adds ", the week's best". Only the window
  shrinks ("sunset" whole, ellipsised to at least three letters, or gone); where its day no longer fits it goes, separator and all, and only then the place. The stars and word are never
  cut; a subject that does not fit beside the heading takes its own line. Desktop and tablet are as above.
- A tap focuses the place named; with a region, it opens the window with none.

## 9. Amber means worth going

`Best this week` stays on the best window's card and leads its accessible name. The amber ring and tab
(`.wf-hc-bestweek`) are drawn only when that card's verdict is `WORTH_IT`; otherwise the same notch reads "Best this week" quietly (11/700
ink-2). Two flags, not one: "is best" and "has the ring". *Amended 2027-01-01 (owner):* "no ring" meant no amber ring; any
other best-week card wears a grey one (`.wf-hc-bestquiet`: the same 2px geometry in `--color-edge`, no glow), so the
notch is not a tab on a borderless card.

## 10. Phases (built in parallel, merged one at a time)

| PR | Holds | Needs |
|---|---|---|
| P1 | §2: the table, the served fields, `api-endpoints.md`, this plan | nothing |
| P2 | §1, §3, §4, §5: the day's order, families, cap, night, labels, warning | P1's fields (without them a topic is its own family and not the night's) |
| P3 | §8, §9 | nothing |
| P4 | §6, §7 | nothing |
| P5 | the e2e smoke for the whole screen, guide text and pictures, landing pictures, `DECISIONS.md`, last doc pass | P1 to P4 |

Each PR updates `screen-spec.md` and the reference docs for what it changes, deletes what it replaces, and has its changelog entry.

The brief's `DECISIONS.md` line ("each day leads with its answer; one lane per kind; at most three; stars for places,
words for areas; amber only on Worth it") is recorded in `reference/architecture-decisions.md` and `screen-spec.md` §5,
as `DECISIONS.md` is a design-tool file that is not in this repository.

## 11. Status, and the owner's questions (none blocks)

All five phases are done: P1 (the served fields, PR 2818), P2 (the day's order, families, cap, night and warning, PR 2820),
P4 (the phone's filters and Your places, PR 2821), P3 (stars, amber and the week's line, PR 2822), then P5 (the whole-screen
smoke, guide text, pictures and this status). The new guide pictures are local captures with illustrative ratings; the production
captures still wanted are listed in `landing-screenshots-to-replace.md`.


1. The map's topic pills: one per family too? It changes the pressed pill. *Answered yes (2026-12-31): one Snow pill and one Mist
   pill, grouped by the served family.*
2. Answered (2026-12-31): no stars on This week, so Your places keeps its words and the card names a place with no rating.
3. *Answered (owner, 2026-12-31): a card tap opens the map with nothing selected.* (Before, on a computer or tablet, it selected the
   forecast's own pick, which could differ from the place the card and the top line name.)
4. The map's phone warning chip keeps its level word ("Yellow rain"), as the style guide asks; only the card marker changes.
   *Answered (2026-12-31): no. It says "Warning: rain", as do the region label chips.*
