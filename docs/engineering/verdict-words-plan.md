# Words instead of stars (plan)

Status: **DRAFT 2026-12-28, waiting for the owner's approval. Nothing is built.** The requirements have had one
adversarial functional review (§5). The technical review that `CLAUDE.md` asks for comes after approval, before any build.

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

### Changes in the forecast
- **R8.** Only a change of word is reported. A one-star move across a line is worded gently: "Maybe, slipped slightly since
  last night". Stronger wording is for two stars or more.
- **R9.** The last change of word is worked out from the whole served history, not the last change of star. Otherwise
  3★ to 5★ to 4★ would hide the move from Maybe to Worth it.

### Order and filters
- **R10.** Lists and map labels keep today's order: hidden rating first, then drive time. Nearest first was rejected (§5).
- **R11.** All three star filters (the map, the bar on This week, one window's full list) offer **Any**, **Maybe and up** and
  **Worth it**. The map's default stays Maybe and up. A saved 1 or 2 becomes Any, 3 becomes Maybe and up, 4 or 5 Worth it.

### What keeps its stars
- **R12.** Aurora and astro nights, which have their own scales.
- **R13.** "How was it?", past windows, and the history graph, so a forecast and the reader's rating can be compared.

### Throughout
- **R14.** Every word lives in one frontend file, with any sentence built from it, so "Worth it" can become "Go" in one edit.
  Not a runtime setting. Tests read the words from that file, and one test fails if the guide's words differ from it.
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
| Trial | One to two weeks of real use. Keep, adjust or revert the phase 3 PR | |
| 4 | This week, its bar and full list, and Plan a shoot (R1-R3, R8, R11) | Words everywhere but Ask |
| 5 | Ask PhotoCast (backend answers and prompt wording), guide, FAQs, landing page. Delete star code nothing uses | Finished |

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
