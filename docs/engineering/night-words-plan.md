# Nights speak words too

**Owner decision, 2026-12-28.** This answers the "to revisit" note in `verdict-words-plan.md`. Aurora and dark-sky (astro)
nights move from stars to Worth it, Maybe and Poor, with Standout for a 5. **Windows that have passed, "How was it?" and the
history graph keep their stars** (R13 stands), because there a forecast is compared with what was seen. This replaces R12.

Display only: the 1 to 5 night ratings, the aurora and astro scoring, their prompts and every threshold are unchanged.

## Why the same words are true of a night
The bands already agree. On the owner's aurora scale 3 stars is "only if close to home", the lowest rating worth a trip
(`AuroraForecastRunService.MIN_OFFERED_NIGHT_STARS`), which is Maybe; 4 and 5 are worth going out for; 1 and 2 are not, and
a night whose best place is a 1 or 2 gets no row. The place card already prints "Worth it" beside a night's stars.

## Requirements
- **N1.** Any night still to come, or running now, speaks the words wherever a sunrise or sunset does: labels, place card
  and its row of days, header, window list, regions, List, filter, Find and Ask. One rule decides it: a window speaks words
  unless it has passed. A night that has passed keeps its stars.
- **N2.** Marks keep their four shapes. A night's mark takes its colour from that night's own ramp (aurora green), and must
  be told apart from the unrated ring and from the other marks in both themes without relying on colour.
- **N3.** A night has no regional verdict, and gains none. So a region's count always says what it counts ("3 of 12 worth
  it"), and the header always gives the best place's word ("best: Cheviot Edge (Worth it)").
- **N4.** The place card's pill reads the word, with "◆ Standout" beside it for a 5, exactly as at sunset.
- **N5.** The filter reads Any, Maybe and up, and Worth it on every window still to come. Stored values do not change.
- **N6.** The aurora strip and card name the best place with its word and mark, not stars. No other aurora fact changes:
  alert level, Kp, Bz, clear sites and the overcast sentence stay as they are.
- **N7.** Ask writes a night rating in words, in the summary, every "why", its cards, map picks and follow-up questions.
  The model still reads the numbers. An answer never says aurora will be visible on the strength of a word.
- **N8.** Every accessible name says the same word that is printed, and always names the night's kind (Aurora or Astro)
  beside it, so "Worth it" on a night is never heard as the sunset's.
- **N9.** The guide, FAQ and any page that says nights are rated in stars are corrected in the same release.

## Not in scope
Admin lists and run results keep the numbers. No scoring, prompt band, notification rule or prompt-regression assertion
changes. The aurora prompt's own "stars" field is internal.

## Phases (one PR each)
| | Work |
|---|---|
| A | Nights in words on the map, window lists, place card, filter, Find and the aurora strip; `speaksWords` reduced to "has it passed"; dead star branches removed; `screen-spec.md`, `map-tab.md`, `aurora.md` and `architecture-decisions.md` amended |
| B | Ask, backend and frontend, with the paid smoke run; the guide, FAQ and screenshot list |

## Tests
Each surface pinned for an aurora night, an astro night, a past night and a sunset. Words come from `verdictWords.js`.
Look at 320, 390 and 1280 in both themes. The browser smoke's night specs are read before the push.
