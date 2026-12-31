# Nights speak words too

**Owner decision, 2026-12-28.** This answers the "to revisit" note in `verdict-words-plan.md` and replaces its R12. Aurora and
dark-sky (astro) nights move from stars to Worth it, Maybe and Poor. **Past sunrises and sunsets, "How was it?" and the history
graph keep their stars** (R13 stands), because there a forecast is compared with what was seen.

Display only: the 1 to 5 night ratings, the aurora and astro scoring, their prompts and every threshold are unchanged.
Reviewed once before any code (2026-12-28); this is the corrected version.

**Nights since (2026-12-31, `night-nav-plan.md`).** The map has a Sun and a Night sequence; a night is one map per night with the
same header, verdict, best place and List as a sunset (N3 below is reversed accordingly). Words, marks and scales are
unchanged.

## What the night scales mean
- **Aurora:** the bands agree with the words. On the owner's scale 3 stars is "only if close to home", the lowest rating worth
  a trip (`AuroraForecastRunService.MIN_OFFERED_NIGHT_STARS`), which is Maybe. A stored night whose best is 1 or 2 gets no row,
  but a live alert's night can. Nights beyond tonight are rated on an assumed 50% cloud, not a cloud forecast.
- **Astro:** starts at 3 and adds for clear sky, good visibility and a dark moon, so any clear, moonless night reaches 5 across
  whole regions. There is no row threshold. **An astro night is never a Standout** (owner, 2026-12-28): any clear, moonless night scores 5, so
  whole regions would turn Standout at once. A 5 there reads "Worth it" with the Worth it mark. Aurora, sunrise and
  sunset keep Standout for a 5. Order is unchanged: a 5 still sorts above a 4.

## Requirements
- **N1.** A night speaks the words wherever it shows a rating. `speaksWords` becomes "a sunrise or sunset that has not passed, or
  any night". An ended night is only ever the one still on screen, and it cannot be rated afterwards, so it keeps its words
  rather than changing under the reader. No `past` or `ended` flag is added to night rows.
- **N2.** *(Amended 2026-12-29, joined with `lit-end-labels-plan.md`.)* A night wears the same marks as a sunset, drawn
  by the same labels and the same small mark, with the ordinary amber and orange. An **aurora** night's are green: an
  element carrying `data-night="aurora"` swaps three tokens (`rate-mark-maybe`, `rate-mark-worth`, the Worth it edge
  with it, and `rate-flip-mark`) by one rule in `index.css`; delete that rule and they are orange. Every green mark holds
  3:1 on its plate and page (`nightMarkContrast.test.jsx`). *(Amended 2026-12-29, `verdict-green-plan.md`, and 2026-12-30, `golden-labels-plan.md`, whose colours now apply: the ordinary marks are amber and green,
  the third swapped token is `rate-flip-fill` and the place card's pill takes the aurora's greens too.)* An Ask pick follows its own kind, not the window the map
  shows. The place card's pill on an aurora night keeps the fill it has today.
- **N3.** *(Reversed by the owner, 31 Dec 2026: nights get the same header as sunrise and sunset, verdict, best place and
  List.)* The best place is served, not composed on the client: `GET /api/nights` (`night-nav-plan.md`). Tie-break among
  the top rating: the darkest sky first (`skyBrightnessSqm` descending, missing last), then `bortleClass` ascending
  (missing last), then the reader's drive minutes ascending (missing last; from the away origin when away; not read for
  LITE), then name, then id. The Regions menu gives each region's best place as mark and word.
- **N4.** The place card's pill reads the word, exactly as at sunset, without repeating it beside the pill.
- **N5.** The filter and the legend read the words on a night. Stored values do not change.
- **N6.** The aurora strip and card name the best place with mark and word. Where the strip is too narrow for a readable place
  name beside the word (measured at 320 and 390), it prints the mark alone and speaks the word, unless the word is Poor, which is always printed; the card always prints it.
  A live alert whose best place is a 1 or 2 reads "Best: <place>, Poor": pinned by a test. No other aurora fact changes.
- **N7.** Ask writes a night rating in words in the summary, every "why", its cards and its map picks. Follow-up questions are
  sunrise and sunset only and do not change. An aurora pick's mark is green whatever window the map shows.
  The model still reads the numbers. The prompt gains one sentence: a rating says how good a place would be, never that aurora
  will be seen. N10 is also enforced on the server, because the model did not keep to it (below).
- **N8.** Every accessible name says the word that is printed. The night's kind is named where the window is not already named
  (the pill, window rows, the place card's cells, Ask's cards), not on every map label.
- **N9.** The guide, FAQ, screenshot list and `aurora.md`, `map-tab.md`, `ask-photocast.md`, `screen-spec.md` and
  `architecture-decisions.md` are corrected in the same PR.
- **N10.** A dark-sky (astro) night has no Standout: a 5 reads "Worth it" with the Worth it mark, printed and spoken, on
  every surface, and its key and legend list no Standout. The rule is `usesStandout` in `ratingFace.js`.
  In Ask's prose the prompt asks for it in the night bullet and the server enforces it: the first full paid run wrote
  "rated Worth it (Standout)" for astro picks rated 5, and "standout conditions" in a summary, with every test green.
  `AskVerdictWords.withoutAstroStandout` rewrites each astro pick's "why" in `AskAnswerValidator`, and the summary only
  when there is at least one pick and every pick is astro, since a mixed answer may rightly call a sunrise or an aurora a
  Standout.

## Where the prompt changes (Ask)
`AskPromptBuilder.RATING_WORDS_RULE` and `THREAD_RULES` (the exception for night figures goes), the night bullet (N7's sentence and
N10's),
`AskThreadContext.nightPickLine` (says "rated 4", as the solar line does), `StubNightScript`, and the `AskVerdictWords` Javadoc.
Left alone: `AskToolSchemas`, `ReadyIntentRules` (there "stars" is the sky), the sanitiser and `AskCompanionLine`.
Stored Ready night answers keep stars until the next precompute, as in the first round.

## Not in scope
Admin lists and run results keep the numbers. *(Amended 2026-12-31, owner: "tidy up the leftover stars too". Two aurora
strings no longer draw stars: a manual run's night summary names its best place and its word ("Embleton Bay, Worth it", a 5
being "Worth it (Standout)", from `AskVerdictWords`), and a live cycle's overcast stand-down reads "Completely overcast: aurora
obscured by cloud". Admin number figures are unchanged, and rows stored before this keep their old text.)* No scoring, notification or prompt band changes. Star branches still needed by past
windows stay: only code proven to have no reader is removed.

## One PR
Everything lands together, so `main` can be released at any moment without the app and Ask disagreeing. It is built in two steps on
one branch: the app first, then Ask and the public pages.

## Tests
Each surface pinned for an aurora night, an astro night, a past sunset and a sunset to come, with words read from
`verdictWords.js`. Look at 320, 390 and 1280 in both themes. The CI smoke runs only `AskPromptRegressionTest`, which asks nothing
about nights, so `AskNightRegressionTest` needs a full manual run (paid).
