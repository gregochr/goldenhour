# Words instead of stars (plan)

> **Superseded in part 2026-12-29** by `stood-down-is-poor-plan.md`: R1's "Stood down" exemption is gone. A place the weather ruled out reads **Poor**; a `STAND_DOWN` known only from the briefing slot reads **Not rated**.

Status: **APPROVED by the owner 2026-12-28, all phases, each merged once CI, SonarCloud and Codex are clean.** The owner
waived the trial's wait: phase 3 stays one PR, so it can still be reverted. The requirements had an adversarial functional
review (§5) and the plan two technical ones (§6). Where §6 and an earlier section differ, **§6 wins**.

Phase 3's marks (diamond, circle, half circle, bar) are superseded by the "Lit end" labels of `lit-end-labels-plan.md`.

## 1. Why

The owner reads 1-2★ as "don't go", 3★ as "maybe, a punt if you're keen" and 4-5★ as "go". The screen should say that,
instead of leaving him to translate a score. The app already has the three words; the stars are printed on top of them.

**What must survive:** the blended heat map, being able to find the best place on a good night, and knowing how strong a
"Worth it" is.

## 2. Requirements

### The verdict
- **R1.** 4-5★ reads **Worth it**, 3★ **Maybe**, 1-2★ **Poor**. "Not rated", "Too few rated", "Stood down", travel days and
  places outside the reader's sub-regions keep today's wording.
- **R2. Standout.** A 5★ place reads **Worth it** with a small **Standout** mark. The mark is a shape as well as a colour, and
  is not a star: ★ already means "best" elsewhere on the map. The place card prints the word; a map label may carry the
  mark alone, with the word in its spoken name. On the coast a 5★ can be a 4★ sky lifted by a big tide. That still counts.
- **R3. Region strength.** The count replaces the average: "Worth it · 23 of 38 places". Under any other word it must say
  what it counts, or it misleads: "Maybe · 8 of 38 worth it". It is the count the map already shows as "k of m at 4★+",
  with the same rules on which places are in it. The word itself is still the served one.

### The place card
- **R4.** Red Sky and Golden Hour read **Strong**, **Moderate** or **Weak**. No bar, no number. The cut-offs come from the map's
  own colour scale (`starFromScore` at 4 and at 3), so a word and a colour cannot disagree. That is 72 and 55 for Red Sky,
  about 74 and 55 for Golden Hour.
- **R5.** Tide match reads **Good** or **Off**, from the served `tideGood`. Nothing is shown when the tide is unknown. The served
  tide line stays whole, times included.
- **R6.** The tide is given as a reason only where it changed the word: "Maybe · Worth it sky, tide badly timed". No line for
  a lift, which can only turn 4★ into 5★.
- **R7.** Where the ingredients seem to disagree with the verdict (Poor with a Strong Golden Hour, Worth it with both Weak),
  the written reason shows in the card's first view.
  *Amended 2027-01-01 (owner):* Worth it also counts with one Weak and one Moderate (neither Strong, at least one Weak);
  and the lifted reason is drawn **above** the Red Sky and Golden Hour line, not under it, and below any weather
  warning: verdict, warning, reason, words.

### Changes in the forecast
- **R8.** Only a change of word is reported. A one-star move across a line is worded gently: "Maybe, slipped slightly since
  last night". Stronger wording is for two stars or more.
- **R9.** The last change of word is worked out from the whole served history, not the last change of star. Otherwise
  3★ to 5★ to 4★ would hide the move from Maybe to Worth it.
  A slide one star at a time of two stars or more names where it began ("Poor, down from Worth it since last night").

### Order and filters
- **R10.** Lists and map labels keep today's order: hidden rating first, then drive time. Nearest first was rejected (§5).
- **R11.** All three star filters (the map, the bar on This week, one window's full list) offer **Any**, **Maybe and up** and
  **Worth it**. The map's default stays Maybe and up. A saved 1 or 2 becomes Any, 3 becomes Maybe and up, 4 or 5 Worth it.

### What keeps its stars
- **R12.** Aurora and astro nights, which have their own scales.
- **R13.** "How was it?", past windows, and the history graph, so a forecast and the reader's rating can be compared.

**Revisited (owner, 2026-12-28, after this round):** nights move to words too, so R12 is replaced by `night-words-plan.md`.
R13 stands: "How was it?", past windows and the history graph keep their stars.

**This week (owner, 2026-12-31):** a place is named there with no rating at all, neither stars nor a word
(`this-week-answer-first-plan.md` §8, amended).

### Throughout
- **R14.** Every word lives in one frontend file, with the sentences built from it beside it (`utils/verdictSentences.js`,
  apart so that the first load does not carry them), so "Worth it" can become "Go" in one edit.
  Not a runtime setting. Tests read the words from that file, and one test fails if the guide's words differ from it.
  The words of R2, R4 and R5 (Standout; Strong, Moderate, Weak; Good, Off) belong in the same file,
  `utils/verdictWords.js`.
- **R15.** The heat map stays blended, slate to gold. No red to green.
- **R16.** No verdict is told by colour alone.
- **R17.** Backend ratings, scores, averages, history and the rating prompts do not change.

## 3. Phases

One PR each, on the usual process: Sonnet builds, adversarial review of the diff, CI, Codex.

| Phase | What changes | What the owner sees |
|---|---|---|
| 1 | The words file; the existing labels read from it (R14) | Nothing |
| 2 | Red Sky, Golden Hour and Tide as words (R4, R5, R7), with their guide section | Words in place of three bars |
| 3 | The whole map view together: card, labels, region and window panels, region jump, filter, key (R1-R3, R6, R8-R13) | No forecast stars on the map for sunrise and sunset |
| 4 | This week, its bar and full list, and Plan a shoot (R1-R3, R8, R11) | Words everywhere but Ask |
| 5 | Ask PhotoCast (backend answers and prompt wording), guide (`landing/guide/`: reading-the-forecast, getting-started, map, this-week, planning, night-sky, finding-places; text and image alt text), FAQs, landing page. Delete star code nothing uses | Finished |

**Before phase 2:** count, on stored forecasts, how often R7's clashes happen. If they are common, revisit R4's words.

**During the trial** the public guide still describes stars on the map. Accepted: the owner is the only user, and phase 3 may be
reverted.

## 4. Risks to settle in the build

- **Width on This week (phase 4).** The value column is about 70px on a 320px phone. "Worth it" with "23 of 38" will probably
  not fit, so narrow cards may need "23/38", with the full words spoken. Measure first.
- **Two counts that differ.** This week and the map must share one counting function. The map counts in the browser today, so
  This week needs either that same function or a served figure.
- **Plan a shoot (phase 4).** 5★ to 4★ overnight must read "still Worth it", never "No change in rating".
- **New browser-side rules** (R4 cut-offs, R9) need an entry in `architecture-decisions.md`, "Backend-heavy".
- **Ask (phase 5)** is not display only. It writes stars into its answers, so its prompt regression needs a run.

## 5. What the review changed

| First draft | Now | Why |
|---|---|---|
| Nearest first within a word | Rating first, as today | The region panel names four places, so four near 4★s would hide a 5★ |
| Region average removed | A count (R3) | The average was added after a 3.53 region read as "EPIC" (`plan-card-verdict-honesty-plan.md`) |
| "Worth it until last night" | Gentle wording (R8) | A one-star change is usually wobble and must not look alarming |
| Tide Good / Close / Off | Good / Off | "Close" is never sent to the browser |
| "Spring tide on the light" | Dropped | It never changes the word, and is untrue when only the water level is good |
| Trial on card and labels only | Whole map view | A half-changed map would test the muddle, not the idea |
| Nothing on nights or past windows | R12, R13 | They would have mixed two scales |

## 6. Decisions after the technical review (2026-12-28)

**Shared code**
1. `utils/verdictWords.js` holds the words and pure sentence builders and imports nothing. `utils/verdictWord.js` keeps the
   thresholds and imports it. No new import of `windowFirstCards.js` for one of the three words, and nothing imports
   `mapLabels.js` for a word (it pulls d3-geo). The unrated words ("Too few rated", "Not scored") stay in
   `VERDICT_LABEL`, because the served states own them.
2. Nights share `spot.rating`, the chips, cells, tooltip, region jump, window menu and peek sheet with sunrise and sunset. One
   formatter takes the rating **and the window's kind**: words for solar, stars for aurora and astro.
3. `RatingPill` keeps its star form for past windows and, until phase 4, for Plan a shoot. Phase 3 adds a word form beside it.
   `bestReachLine` and `planSearch.starFigure` also serve This week: phase 3 formats at the map's edge, not inside them.

**The map (phase 3)**
4. A label's mark differs by **shape and colour**: Standout, Worth it, Maybe and Poor each have their own, listed in the key.
   The label's text stays the place name, so no label gets wider. The word is in its spoken name straight after the place name.
   A `data-rating` attribute carries the number for tests.
5. The place card's window row uses the same marks, with the word spoken.
6. The count goes wherever "k of m at 4★+" is today: window panel, region panel and region jump. The averages there go. "N★ best"
   beside a word becomes the best place's own word, and only where it differs from the row's word or is a Standout.
7. R6 shows only when the sky's word differs from the place's word. R7 uses the place's own summary, never the region's, and
   does nothing for a Lite reader, who has no scores to clash.
8. R5 is gated on the tide verdict being known, not on `tideMatch`, and `statesTide` changes with it.
9. The change's `reason` is shown only when the last change of word is also the last change of star. `acrossGap` is worked out
   again for the change of word.
10. One `normaliseFloor` (1-2 to Any, 3 to Maybe and up, 4-5 to Worth it) runs on every read, set and door of the stored floor.
    On a night the same control shows star labels (R12).
11. Coastal places pass the rating filter today whatever their rating. That stays for Any and Maybe and up. Under Worth it they
    must earn it, or the filter would show Poor places.
12. The map's List opens the same sheet as This week's full list, so that sheet changes in phase 3. Find changes in phase 4 and
    Ask's picks on the map in phase 5.

**This week (phase 4)**
13. The count is **served**: a worth-it count and a place count, over the same region and the same slots as the word, for the
    window, each region and each reach tier, and over a Lite reader's own places only. The browser adds nothing up. This is a
    backend change that nothing reads yet, so it lands as its own PR (4a) alongside phase 1.
14. Shown only where the average shows today. `plan-matrix-plan.md` §3 rule 5 gets a dated exception.
15. Also in this phase: the week-best heading, Your places, watched-date lanes, the quiet-day fold, Find, the area sheet and the
    filter bar's messages. The movers line loses its number: "improving" or "slipping".
16. Plan a shoot compares **state and word**. Gaining or losing Standout is a change; 1★ to 2★ is not. Choosing the best place
    still compares ratings.

**Ask (phase 5)**
17. Backend words live in one class under `service/ask/`, with a test that they match the frontend file. The model keeps
    reasoning over ratings; one output rule says to write words. `AskCompanionLine`'s sentence and its already-named check
    change together. Night answers keep stars. The reader may still type ★.
18. Stored Ready answers keep their old wording until the precompute next replaces them.

**Every phase** amends `screen-spec.md`, the reference docs and the E2E smoke for what it changes.
