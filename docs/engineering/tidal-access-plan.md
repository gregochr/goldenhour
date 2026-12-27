# Tidal causeways: tell readers to check the crossing times (plan)

Status: **planned, not started** (2026-12-26; brought up to date 2026-12-27 for Plan, the parking work and the maps app
choice, and with the owner's answers to Q1 and Q2). The design brief is `docs/design/tidal-causeway/BRIEF.md`; the design has not come back yet. Written against `9b3aa74` and reviewed once against the code (§10).
Stage 1 is four PRs (§5), and **the design is settled first** (§4a, a precondition). Stage 2 (§6) is not scheduled: it waits on permission to reuse the official times.

## 1. The problem

PhotoCast can recommend a place on Holy Island, with a confident "Leave by" time, while the causeway is under water.
Nothing on any screen says that the place is reached by a road the sea covers.

- The place card's button reads "Leave by 06:13" over "1h 10min drive, arrive 08:01, 20 min before sunrise"
  (`frontend/src/utils/mapPlaceGo.js:63-88`). The sum is event time, less the drive, less 20 minutes to set up
  (`utils/leaveBy.js:102,121`). It knows nothing about the tide.
- A reader can also cross for sunset without trouble and be **stranded afterwards**.
- Ask refuses crossing and safety questions (`ask-place-tide-plan.md` T-5; `AskPromptBuilder.java:136-137`, and the
  general rule at `:210`). It can still give Lindisfarne Castle as a pick with no caution beside it.
- The terms page already says to "be aware of tidal cut-off risks" (`landing/terms.html:61`). Nobody reads that at 5am.

Since this was written, three more surfaces carry the same promise: the plan page and its cards ("Leave by 06:10"), the
Leave by that now includes the walk, and "Other places to park", whose links start directions of their own.

## 2. What was checked

### 2.1 The roster

Source: the production roster snapshot in `sub-regions-plan.md` Appendix A, `V138` and `V191`. **The live roster was not
read.** Places added since that snapshot are not covered; the owner checks them (Q1).

| Place (stored name, id in the snapshot) | Finding | Stage 1 |
|---|---|---|
| Lindisfarne Castle (4), Holy Island Harbour (5), Lindisfarne Priory (6), Emmanuel Head (7) | On the island; the road is a tidal causeway | Flag, **beyond** the crossing |
| Holy Island Causeway (8) | The causeway itself. The owner's brief says it is reachable from the mainland side at any tide | Flag, **beside** the crossing |
| St. Mary's Lighthouse (28) | Tidal causeway to the island. It is also photographed from the mainland | Flag, **beside** the crossing |
| St Cuthbert's Cross, Alnmouth (211) | The cross stands on Church Hill. No place is stored as "Church Hill". The brief says the approach can flood. Web sources say the direct route from the village fords the estuary, and that a track leads in from the south. None confirmed whether that track floods | Flag, **beside**, no official link (Q1) |

**Uncertain, for the owner (Q1). None is flagged by this plan.** They fall into two groups.

*Possibly a crossing:*

- **Guile Point (208)**: the mainland side, reached over Ross Sands. One source puts its two beacons on "a small tidal
  island". `V60`'s comment says "S side of island", which looks wrong. Where the pin stands decides it.

*Beaches and rocks where a person can be cut off, which is a different hazard from a crossing:*

- **Filey Brigg (81)**: strong evidence. A 2022 report has the lifeboat called to people cut off there, and RNLI advice
  to leave at least two hours before high water.
- **Ross Sands (207)**: one RNLI rescue report from 2017.
- **Boggle Hole (78), Robin Hood's Bay (77), Saltwick Bay (63)**: general guides say the shore route depends on the tide.
- **Nothing found either way**, listed only because they are beaches or platforms under cliffs: Hawthorn Hive (247),
  Nose's Point & Blast Beach (246), Shippersea Bay (248), Blackhall Rocks (250), Thornwick Bay (83), Selwicks Bay &
  High Stacks (85), Breil Nook (84), Marsden Rock (68), Rumbling Kern (18), Howick Scar (17), Cullernose Point (16).

### 2.2 The official times

⚠️ **Neither council's site could be opened from this session** (the network refuses both hosts). Everything below came
from web search extracts, not from reading the pages. Treat it as leads to check, not as fact.

| | Holy Island | St Mary's |
|---|---|---|
| Publisher | Northumberland County Council | North Tyneside Council |
| Page | `holyislandcrossingtimes.northumberland.gov.uk` (a month by `?dt=MMYY`) | `www.northtyneside.gov.uk/safe-crossing-times` |
| Format, per extracts | A web table a month, of safe windows; 1 June 2027 reads 02:40 to 10:50 and 15:05 to 23:25 | A web table: "safe to cross from", "safe to cross until", often a second window past midnight. Another page points to a PDF |
| How far ahead | Months to at least October 2027 appear in search | December 2026 to March 2027 |
| Cautions, per extracts | For road users; wind can shift the times; a 30-minute margin is advised; the council accepts no responsibility for inaccuracies | None seen |
| Reuse | **The page says its calculations use predictions for Leith from the Proudman Oceanographic Laboratory, "Copyright reserved"** | The council's reuse page says content it owns may be reused under the Open Government Licence unless stated otherwise |

**Not verified:**

- whether Northumberland licenses the crossing table at all. Its general policy covers published open datasets under the
  Open Government Licence; no crossing dataset was found, and the notice above points the other way;
- whether North Tyneside owns the copyright in its tide-based times, without which its general licence does not reach them;
- any API, download or notice of corrections, for either;
- clock basis (GMT or local time), and whether either table covers people on foot;
- the exact page addresses, which the builder opens before shipping the links.

**Sources** (search extracts, 2026-12-26): [Holy Island crossing times](https://holyislandcrossingtimes.northumberland.gov.uk/) ·
[St Mary's crossing times](https://www.northtyneside.gov.uk/safe-crossing-times) ·
[North Tyneside reuse page](https://my.northtyneside.gov.uk/category/1044/re-use-public-sector-information-rpsi) ·
[Northumberland reuse policy](https://www.northumberland.gov.uk/NorthumberlandCountyCouncil/media/About-the-Council/information%20governance/NCC-IG07-Re-use-of-Information-Policy-docx.pdf) ·
[Filey cut-offs](https://www.thisisthecoast.co.uk/news/local-news/filey-lifeboat-issue-warning-after-cut-offs-increase/) ·
[Ross Sands rescue](https://rnli.org/news-and-media/2017/august/12/person-cut-off-by-tide-at-ross-links-sands-near-holy-island) ·
[Guile Point beacons](https://en.wikipedia.org/wiki/Lindisfarne) ·
[shore routes near Whitby](https://yorkshiremoors.com/plan/whitby-tide-times).

## 3. Decisions

| # | Decision | Why |
|---|---|---|
| **D1** | Stage 1 is a **standing line**: the same words at every tide, for every role. | It cannot be wrong about a window, because it makes no claim about one. |
| **D2** | **Never derive a crossing time, or "open", "closed" or "safe", from PhotoCast's tide data.** No code path may join `tideState`, high or low water, or `tide_extreme` to the flag. | Causeway times depend on road height, wind and margin. A wrong "open" can kill. |
| **D3** | The fact is one nullable column, **`locations.tidal_access`**, holding a code. The words and link live in one server class, `TidalAccess`. | A place fact, like `coastal_structure` (V188), not a forecast. The server owns the words, so every surface says the same thing (backend-heavy). A name match in the client would break on a rename. |
| **D4** | Two kinds. **Beyond**: you must cross to stand there. **Beside**: the place can be photographed without crossing. Served as `crossingRequired`. | St Mary's from the headland at high water is a normal, good plan. Treating it like the Castle would be wrong and would teach readers to ignore the line. |
| **D5** | It is served on **`GET /api/locations`** only, as `tidalAccess: {note, shortLabel, linkLabel, url, crossingRequired}`, null elsewhere. | Every map surface already has the roster. It is a role-free shared fact, so it is safe on an ETag-shared body (`HttpCachingConfig.java:72`). The briefing, its cache and `LitePickShaper` are untouched. |
| **D6** | On the place card the line sits **directly above the go button, inside `MapPlaceActions`**, not with the notes under the verdict. | The panel and the phone sheet share that component. On a phone the notes are in a part that scrolls and may shrink to 44px (`index.css:8388`), so a line there can be off screen. The button is in the foot, which stays put. |
| **D7** | A **beyond** place gives **no leave-by and no arrival time, on any surface**. The button reads "Directions" with the drive under it. A **beside** place keeps "Leave by". | "Leave by 06:13, arrive 08:01" is a promise that the road is passable. For the island the crossing sets when you go, which may be hours earlier. (Q2) |
| **D8** | Ratings, verdicts, Best bet, the best place on a card, order and counts **do not change**. | The two-question rule and the screen spec's honesty rule: what is happening never changes what is worth going to. Removing the place would also hide the caution. |
| **D9** | A This week card whose named best place is **beyond** gets one short line under the name: **Tidal causeway**. | The card is where the recommendation is made. On a phone the card opens the map with no place selected (`screen-spec.md` §6.4), so a reader could otherwise plan from the card and never see the line. |
| **D10** | Ask: **no prompt change**. The caution goes on the pick card, joined by location id. Ask keeps refusing crossing questions. | It covers typed, night and Ready answers alike, cannot be dropped or reworded by the model, and spends nothing. `/api/ask/ready` stays as it is. |
| **D11** | No email or alert changes. | `UserEmailService` sends account mail only (welcome, verification, password, deletion, invite). None recommends a place. |
| **D12** | No icon, no Met Office level chip, no colour that ranks danger. Plain ink text with a bold first sentence. | The chip and its colours belong to official warnings (`screen-spec.md` §3 Warnings). This is a standing fact. |
| **D13** | Shown on live windows, nights included. Not on past windows. | A past window has no trip to make; its button is "Zoom to it" (`MapPlaceActions.jsx`). |
| **D14** | **The plan page** (`plan-a-shoot-plan.md`): a **beyond** place's card says "Sunrise 08:21" where "Leave by" would be, and its go button reads "Directions" with the drive. Every flagged place's card carries the short label. The full line and link sit directly above the directions buttons, once per crossing, however many of the plan's places need it. | The page is read half asleep and its button starts the drive, so it needs the line as much as the place card does. |
| **D15** | **When the plan page opens by itself does not change.** `departureMs` keeps the drive sum for a beyond place; only the printed time goes. The strip and the best place do not change either. | Without the sum it would open two hours before the event, later than today for a long drive. It is a reminder time and is never printed as a departure. ⚠️ A crossing may need an earlier start than the page's opening; that is why the line is on the place card the evening before. |
| **D16** | The walk (`drivePointWalkMinutes`) is not named on a beyond place's button. Its parking links stay. | The walk is only worded as part of an arrival time, and there is none. The parking links are on the same side of the crossing and sit below the line. |

### What each surface says

| Surface | Beyond | Beside |
|---|---|---|
| Place panel and phone sheet (first and full view) | Full line and link; "Directions" | Full line and link; "Leave by" as today |
| Plan page | "Tidal causeway" and the event time on the card; the full line and link above the directions | "Tidal causeway" on the card; "Leave by" as today; the full line above the directions |
| Plan strip, and "How was it?" afterwards | Unchanged | Unchanged |
| "Other places to park" | Unchanged, below the line | Unchanged |
| This week card, best place | "Tidal causeway"; no leave time in the tooltip or spoken sentence | Unchanged |
| This week heading (the week's best) and Your places | Unchanged: both open the map on that place, where the line is | Unchanged |
| Find | Unchanged: a place pick opens the same card | Unchanged |
| Spot list, map region panel | "Tidal causeway" where "leave 06:13" would be | Unchanged |
| Ask pick card and "Plan this" | Short caution; "Leave home" reads "Check crossing times first" | Short caution; "Leave home" as today |
| Ask, asked about crossing | Refuses, as today, then links to the official pages | The same |

### Lite, Pro and Admin

All three see the same line. Lite has no drive time and so no "Leave by" already. A Lite place outside the reader's
sub-regions keeps its line: `LitePickShaper` removes ratings, not place facts, and the card draws its button either way.

## 4. The words

Plain British English, no jargon, no claim about now. Each was written to fit the rules above: no "safe", no "open",
both directions, and an honest statement that PhotoCast has not looked.

| Code | Full line | Link |
|---|---|---|
| `HOLY_ISLAND` (beyond) | **The tide covers the road to Holy Island.** Before you set off, check the official crossing times for getting there and for getting back. PhotoCast does not check them. | Holy Island crossing times ↗ |
| `HOLY_ISLAND_ROAD` (beside) | **The tide covers this road.** Before you go out onto it, check the official crossing times for both directions. PhotoCast does not check them. | Holy Island crossing times ↗ |
| `ST_MARYS` (beside) | **The tide covers the causeway to the lighthouse.** If you plan to walk across, check the official crossing times for getting there and for getting back. PhotoCast does not check them. | St Mary's crossing times ↗ |
| `CHURCH_HILL` (beside, if Q1 confirms) | **The way to Church Hill can flood.** Before you set off, check the tide times and the route, for getting there and for getting back. | none |

- Short label (cards and lists): **Tidal causeway**. Spoken in full: "tidal causeway, check the crossing times".
- Ask pick card: **Tidal causeway: check the crossing times, there and back.** For Church Hill: **The way there can
  flood: check the tide times, there and back.**
- Ask refusal, under "PhotoCast doesn't have: …": **Official crossing times:** followed by the two links.

Never write: "safe to cross", "the causeway is open", "you have until", "should be clear", or any time.

## 4a. Design inputs

**Precondition (owner, 2026-12-26): a design pass over the reader-facing pieces is settled before any Stage 1 PR is
built.** Its outcome is written back into §4 and this section, and replaces them where they differ.

Fixed for the design: D1, D2 and D7 (a standing line, nothing worked out from tide data, no leave time beyond a
crossing), both directions stated, all roles, and the phone line on screen without scrolling at 390 × 844. Open: the look,
the exact words within §4's "never write" list, and the placing, if the line stays as hard to miss.

Heights marked *est.* are worked out from the stylesheet, not measured in a browser.

### Where it appears

| Surface | Wording (from §4) | Space on a 390px phone | Must not push out |
|---|---|---|---|
| **Place sheet, first view** (TA1) | The full line for the place, and its link | Full width less 26px of sheet padding: 364px. About four or five lines at 13px, ~100px high (*est.*) | The name, the window row, the verdict, any weather warning, and the whole go button |
| **Place sheet, full view** (TA1) | The same element, in the same place | As above; this view scrolls | Nothing: it is not repeated lower down |
| **Place panel**, tablet and desktop (TA1) | The same | Not on a phone. 384px wide, at most half the map; fixed at the foot | The scrolling write-up's usable height on a short laptop |
| **This week card**, best place beyond a crossing (TA2) | Tidal causeway | A half-width card, 161px (126px at 320). One line, about 20px (*est.*) | The best place's name and the hot topics; it must stay one line at 320 |
| **Map region panel and spot list** (TA2) | Tidal causeway | Takes the space "leave 06:13" had; no added height | The drive time and the stars |
| **Ask pick card** (TA3) | Tidal causeway: check the crossing times, there and back. | One or two lines at 13px, ~20 to 40px a card (*est.*) | The "why", and the next pick |
| **Ask "Plan this"** (TA3) | "Leave home" reads: Check crossing times first | One cell of a two-by-two grid; wraps to two or three lines | The other three figures |
| **Ask refusal** (TA3) | Official crossing times: Holy Island crossing times ↗ · St Mary's crossing times ↗ | Full width, one or two lines | The "Try asking" suggestions |

**Added 2026-12-27** (all on `main` by the time this is built):

| Surface | Wording | Space on a 390px phone | Must not push out |
|---|---|---|---|
| **The go row** (TA1) | The line sits above the row that holds the go button **and "＋ Plan"** | Full width | Either button |
| **Plan page card** (TA4) | Tidal causeway | One line beside or under the event time | The name, the stars, Remove |
| **Plan page, above the directions** (TA4) | The full line and its link, once per crossing | Full width | The amber button for the best place, without scrolling, on a one-place plan |

### The place sheet's first view

This is the tight one. The sheet is capped at 55% of the map's height and never under 300px (`index.css:8301-8311`). On an
844px screen that is **at most 464px**, and less in practice, because the map's own header comes off first.

| Part | Height, *est.* |
|---|---|
| Grabber, name and bookmark row (fixed) | ~75px |
| "More about this place" | 44px |
| **The causeway line** | **~100px** |
| Go button, with ＋ Plan beside it | 82px with two lines under "Leave by"; a beyond place's "Directions" has one, ~64px |
| Gaps and padding in the foot | ~30px |
| **Left for the window row, verdict, warnings, breakdown and topics (scrolls)** | **~150px at best** |

Without the line that last figure is about 250px. So the window row and verdict should fit, but a weather warning or the
hot topics may need a scroll. At 320 × 568 the cap is 300px and the
foot itself scrolls. A browser check on 2026-12-27 found that at 320 the stars are already on the edge of the first view
with no line there at all, so at that size something has to give: this is the design's hardest case. Questions this leaves for the design:

- Can the line be shorter, about two lines, and still say both directions and that PhotoCast does not check?
- If something must give way, is it "More about this place" (which the grabber duplicates) or the topics?
- Holy Island, a weather warning and hot topics together is the worst case. Draw that one, not the tidy one.

### Order

| Neighbour | Order | Why |
|---|---|---|
| **Weather warnings** | Above the causeway line: warnings stay under the verdict, the line stays in the foot | A warning is official and about this window. The line is standing. They must not look like one another (D12) |
| **Leave by / Directions** | Directly **under** the line, still last in the first view | The line has to be read before the button is pressed. The amber button stays the one primary action |
| **Best bet** | On a This week card: the place's name, then the line, then the topics. On the phone sheet "Why it's the best bet" is in the full view, below the line; on the panel it is in the scroller, above it | The line qualifies the recommendation. It never removes or reorders it (D8) |
| **"Getting there"** (admin only, coming) | Below the line. That plan puts the block first in the sheet's **full** view, under the foot, and in the panel's scroller | It must not replace or repeat the line, or sit between the line and the button. Readers never see it, so the line cannot depend on it |

"Getting there" shipped for admins and now sits **last** in the full view and the panel, directly above the pinned go
button, with a signpost to it above the button. So on a flagged place an admin has, in order: the block, the signpost, the
line, the go row. Its notes may also tell the reader to check the crossing times. For an admin both can show on one place:
design the full view and the panel with both.

### What the design pass should return

The sheet at 390 and 320, plain and worst case, with the go button and ＋ Plan; the panel with "Getting there"; the plan
page with one flagged place and with three, two of them flagged; a This week card with and without the label, side by side;
an Ask pick; both themes; and the final wording for each code in §4.

## 5. Stage 1: four PRs

**Do not start until the design in §4a is settled.**

Each is built by a Sonnet subagent, reviewed and merged as `CLAUDE.md` sets out, and branched from the updated `main`.
TA1 alone fixes the worst case. TA4 (the plan page) and then TA2 should follow at once: until TA2 ships, lists still print a
leave time for the island.

### TA1: the fact, the line and the button

**Backend**

- `V<next>__location_tidal_access.sql` (take the next free number from the tree): add `tidal_access VARCHAR(30)`, nullable,
  and set the codes by name. Compare names folded as `V191` does (case, apostrophes, full stops), because the lighthouse is
  stored as "St. Mary's Lighthouse" and written both ways. End with a count and `RAISE WARNING` if it is not the expected
  number, as `V188` does: an exception would block a production restart.
- `entity/TidalAccess.java`: the enum, each value holding note, short label, link label, url and `crossingRequired`.
- `LocationEntity`: `@Enumerated(STRING)` field with `updatable = false` (a stale whole-entity save must not clear a
  safety fact) and `@JsonIgnore`: the admin writes return the entity itself (`LocationController.java`), which would
  otherwise serve `tidalAccess` as a bare code where the roster serves an object.
- `model/TidalAccessDto.java`; one field on `LocationDto` and one line in `LocationDtoMapper`.
- `E2eLocalFixtureSeeder`: one beyond place and one beside place.
- A later new enum value needs a `LocalH2EnumWidener` `TARGETS` line. The first version does not: the column is new.

**Frontend**

- `hooks/useForecasts.js` `buildLocations` (:33-54): copy `tidalAccess`. ⚠️ This function lists its fields by hand, so
  without this line the server sends the fact and no screen shows it.
- `components/map/TidalAccessNote.jsx`: with a url, the whole box is one link (at least 44px high on a phone, new tab,
  `rel="noopener noreferrer"`, "opens in a new tab" for screen readers); without one, a paragraph.
- `MapPlaceActions.jsx`: draw it immediately before `PlanButton` (which wraps the go button and draws the row) on a live
  window, after the Lite viewline offer and the admin's signpost. Outside `PlanButton`, so it shows with or without ＋ Plan.
- `utils/mapPlaceGo.js` `placeGo`: when `location.tidalAccess?.crossingRequired`, drop the leave fact, so the label is
  "Directions" and the line under it is the drive alone, to the drive point as named today, with no walk (D16).
- `index.css`: text at `--fs-ctl` (13px) in `ink`, not the 11px secondary `.wf-callout-note`. Prop types in
  `placeCardPropTypes.js` and `MapPlaceActions`.

**Tests**

- Backend: the mapper serves the object for each code and null without one. The words contain no digit and none of "safe",
  "open" or "closed". Every value with `crossingRequired` has an https url. Migration test (Testcontainers, CI only):
  both spellings of the lighthouse are set, an unrelated place is not, an empty roster passes.
- Frontend: `buildLocations` carries the field. The line shows on the panel and the sheet, for solar, aurora and astro
  windows and for a Lite reader, and not on a past window. It comes before the button in reading order. A beyond place
  never prints "Leave by" or "arrive"; a beside place does. A place with no flag renders exactly as before.
- E2E smoke at 390 × 844 and 320 × 568: open the beyond place, and the line and the button are both in the viewport
  **without scrolling** at 390. At 320 the foot may scroll; the line must come before the button.

**Browser checks:** panel at 1440 and 768; sheet at 390 and 320, first and full view; both themes; 200% text; a window
that also has a weather warning and hot topics, the tightest case. Measure the sheet's first view before and after.

**Docs:** `screen-spec.md` §4 (a budget row, with the measured height) and §6.4 (sheet and panel contents);
`reference/map-tab.md`; `reference/api-endpoints.md`; `reference/database-migrations.md`; one sentence in
`landing/guide/getting-started.html` §4 after "On the coast, check the tide too"; changelog.

### TA2: This week and the lists

- **Attach the fact once, to the spot.** `buildWindowSpots` (`utils/windowFirstSpots.js:290`) builds the descriptors from
  briefing slots, which do not carry it. Join it there by `locationId` from the roster that `useWindowCards` already
  receives (`WindowFirstBriefingContext.jsx:214`). The card's `bestReach` is one of these spots (`windowFirstCards.js:197`),
  so the card, the spot list and the map header all get it from one place.
- `utils/bestReachLine.js` `servedBestLine` (:270-322). Beyond: no leave part in the title or spoken sentence; add the
  short label to the line and its spoken words to the sentence (the visible card is `aria-hidden`, so that sentence is the
  only route to a screen reader).
- `heatstrip/HeatCardBody.jsx`: draw the label directly under `HeatBestRow`, in the manner of the clear line. Not when the
  row names no place or says "stood down".
- `utils/mapHeader.js` (:63) reads `bestReachLine` too, so the spoken form of its best fact changes with it. The visible
  header gains no line.
- `WindowSpotCard.jsx` (:120,186) and `utils/mapDrilldown.js` `locationRow` (:461) with `MapRegionPanel.jsx` (:245-257):
  the label in place of the leave time.
- **Leave by now takes the walk** and is built by `departureWithDay` and `leaveByParts` (`leaveBy()` is gone). `leaveByWalk.
  contract.test.jsx` reads the time from every surface: extend it with a beyond place, which must print none.
- One helper, `utils/tidalAccess.js`, answers "may a leave time be shown for this place?". Every caller uses it, so the
  rule has one home. **A guard test** lists the files that import from `leaveBy.js` or call `calloutLeaveBy` or
  `departureWithDay` (`tripPlanPlaces.js` is one, for the opening time only), and fails when a new one appears without being added.
- Tests: each surface, beyond and beside; the best place, its order and its stars are identical with and without the flag.
- Browser checks: the strip at 390, 320 and four columns, with a flagged card beside an unflagged one; the label stays on
  one line at 320 (it is 14 characters; the rest line's limit there is 16).
- Docs: `screen-spec.md` §4 row with the measured height; `reference/plan-tab.md`; `architecture-decisions.md`, one line
  under the leave-by licence; changelog.

### TA3: Ask

- `hooks/useAskPicks.js`, `utils/askModel.js` `buildPickCards` (:384): join `tidalAccess` by `locationId` to solar and
  night cards. The hook has no roster today: the briefing context takes `locations` as a prop but does not expose it, so expose it.
  `MapPeekAsk.jsx` names the current pick on the phone's map in one line; it stays as it is, since pressing on leads to
  the pick card or the place card.
- `AskPickCard.jsx`: the caution line inside the card, after the "why". `utils/askPlan.js` `planFigures` and
  `AskPlanThis.jsx`: no leave time for a beyond place, night picks included, and the "set your postcode" nudge must not
  appear because of it (it fires on a null leave time, `AskPlanThis.jsx:21`).
- `AskCantAnswer.jsx`: when `missing` contains "crossing", show the official links, read from the roster's distinct
  `tidalAccess` urls. The phrase is the model's, so a different phrase shows today's refusal: safe, only less helpful.
- **Not touched:** `AskPromptBuilder`, tool schemas, `AskSnapshot`, the validator, the Ready payload, the pre-filter. A
  free refusal on the word "causeway" is rejected: "How is Holy Island Causeway tonight?" is a forecast question.
- Tests: typed, night and Ready picks each carry the caution; a flagged pick keeps its rank; the refusal links appear for
  "tidal crossing times" and not for "car park information". The Ready and tool golden files do not change.
- Docs: `reference/ask-photocast.md`; the T-5 row of `ask-place-tide-plan.md` gains a pointer here; changelog.

### TA4: the plan page

Build it straight after TA1, before TA2 and TA3: it prints a leave time too.

- `placeGo` already stops printing "Leave by" for a beyond place after TA1, so the plan's button and the card's
  `atLabel` (`utils/tripPlanPlaces.js` `atLabelOf` reads the button's label) follow without a second rule. Pin that with
  a test rather than adding one.
- `departureMs` in the same file is **not** changed (D15). Test: the opening time of a plan is the same with and without
  the flag.
- `TripPlanCard.jsx`: the short label. `TripPlanPage.jsx`: the full line above `Directions`, once per distinct crossing,
  using the same `TidalAccessNote` component. Not on the "How was it?" version of the page.
- The page is a lazy chunk; the note component must not join the first download twice or pull the page in.
- Tests: one beyond place; one beside place; two places on Holy Island (one line); Holy Island and St Mary's (two lines);
  the best place, order and words of the update are identical with and without the flag.
- Docs: `plan-a-shoot-plan.md` §4, `screen-spec.md`, changelog.

## 6. Stage 2: a warning for a window (not scheduled)

**Starts only when** the owner has written permission, or a licence that plainly covers the times, for each crossing. The
two are separate: St Mary's may be possible while Holy Island is not. No scraping in the meantime.

- **Data:** a `tidal_crossing_window` table holding the **published** windows, with source, page address, date retrieved
  and the period covered. Entered by the owner from the official table, or from a feed if one is offered.
- **Only the published times are shown, and only as the council's.** For example: "Northumberland County Council lists
  crossing times of 02:40 to 10:50 and 15:05 to 23:25 on Tue 1 June. Check with the council before you set off."
- **Both directions.** The window is compared with the published gaps from the time a reader would arrive to well after the
  light has gone. If any part falls in a gap, the line says so. How long "well after" is, and the margin, are the owner's.
- **Silence is never an all-clear.** With no overlap, no data, data past its end or a failed read, the Stage 1 line stands
  unchanged. There is no "you're fine" state, no green, no tick.
- Leave by stays withheld for beyond places.
- Traps to test: windows that cross midnight; the clock changes in March and October; a corrected table; Rewind.
- Stage 2 gets its own plan and review.

## 7. What must not change

- Any rating, verdict, Best bet, early promise, card best place, order, count, heat field or Claude prompt.
- The tide axes, `tideAligned`, `tideFitPhrase`, tide alignment scoring and the map's Tide panel.
- `/api/briefing`, its cache, `LitePickShaper`, `/api/ask/ready` and the ETag list.
- Ask's refusal of crossing and safety questions (T-5).
- Leave by for every place that is not **beyond**.
- Prompt-regression assertions.

## 8. Risks

| Risk | Answer |
|---|---|
| **A flagged place is missed**, by a renamed row or a new place on the island | The migration warns on a wrong count. After release the owner opens each flagged place once. Adding any coastal place includes the question "is there a tidal crossing?" (write it in `reference/map-tab.md`). An Operations control is the follow-up if places are added often (Q4). |
| Readers take **no line** as "no tidal risk" | The line names one hazard at named places. The terms and guide keep the general advice. Q1 decides whether cut-off beaches get their own. |
| The line becomes wallpaper | It is on six or seven places only, and never on a beside place's cards or lists. |
| The council moves its page | The urls live in one class. Check them at each release that touches it. |
| The foot of the phone sheet grows | Expect about 100px (§4a). The middle gives way first. The design pass settles what yields, and TA1 measures it at both sizes before merge. |
| Someone uses the Tide panel to work out a crossing | The line says PhotoCast does not check crossing times. D2 keeps the two apart in code. |
| King tide text says "causeways & foreshore submerged — shoot reflections" (`CoastalTideFactsBuilder.java:42`, `TideRunBuilder.java:104`) | It is a general remark, drawn from the tide and not from any crossing. It makes no claim that a causeway is passable, but it does invite people towards one. Q3. |

## 9. Questions for the owner

**Answered 2026-12-27.** Q2: yes, the island's four places lose "Leave by". Q1: go ahead with the six certain places.
Church Hill is left out until the owner confirms which approach floods; no other place was named. Q3, Q4 and Q5 are open;
none of them holds up Stage 1.

1. **Which places?** Confirm the seven in §2.1, and say which approach to Church Hill floods. Is Guile Point's pin on a
   tidal island? Are there places added since the snapshot? *Recommendation: ship the six certain ones; add Church
   Hill's line only if you confirm it from your own knowledge; treat cut-off beaches, starting with Filey Brigg, as a separate piece
   of work with its own wording.*
2. **May Holy Island places lose "Leave by"?** *Recommendation: yes. It is the one figure that is wrong there, and
   "Directions" with the drive time still works.*
3. **Should the king tide note stop mentioning causeways?** *Recommendation: yes, "foreshore submerged — shoot
   reflections", as a small separate PR.*
4. **Do you want to set the flag yourself in Operations?** *Recommendation: not yet. A migration line is enough for a
   roster that rarely gains a causeway.*
5. **Will you ask the councils about reuse?** Ask Northumberland whether PhotoCast may show its Holy Island times, given
   the "Copyright reserved" notice for the Leith predictions, and in what form it can supply them. Ask North Tyneside to
   confirm that its open licence covers the St Mary's times. *Recommendation: yes, both; Stage 1 does not wait for them.*

## 10. Review record

One adversarial pass by the author against the code, not an independent review. What it settled:

- **The line's place on a phone.** The obvious home, with the weather warnings under the verdict, is in the part of the
  sheet that scrolls and shrinks. The line goes in the foot, beside the button (D6).
- **`buildLocations` lists its fields by hand**, so the served fact would be dropped without an error (TA1).
- **St Mary's is not like the island.** Withholding its "Leave by" would break a good high-water plan from the
  headland. Hence two kinds (D4).
- **The entity and the roster would use one name for two shapes** (TA1, `@JsonIgnore`).
- **Briefing spots carry no place facts**, and the best place, spot list and header are all built from them. One join
  there covers all three (TA2).
- **Leave time is spoken as well as shown**: `bestReachLine` puts it in the card's sentence and the map header's (TA2).
- **"Plan this" could ask for a postcode on an island pick**, because its nudge fires on a missing leave time (TA3).
- **A free Ask refusal on "causeway" would refuse a real place name** (TA3).
- **"King tide" text already mentions causeways** (§8, Q3).
- **No line says "around high tide"**: that invites a reader to work the crossing out from the Tide
  panel.

Not checked: anything in a browser or against the live roster or the councils' pages. Heights in this plan are estimates.
