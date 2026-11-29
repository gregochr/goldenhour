# Copt Hill case study, and a paired "right and wrong" home page presentation

**Status: follow-up, not started.** Owner decision, 2026-11-29: the home page keeps its text-led "Checking
the forecast against the sky" section (added with Behind the forecast's Copt Hill example). The paired card
design below waits until a substantive, standalone Copt Hill case study exists, supported by genuine
investigation evidence. The case study is an editorial feature in its own right, not a visual enhancement
of the home page. Follow `website-editorial-guide.md` ("Forecast verification is part of the identity"):
no invented evidence, uncertainty stated, images owned or cleared.

Source: `docs/engineering/far-shut-canvas-plan.md` (opened 19 Nov 2026 in #1886, closed 28 Nov 2026 in #1988),
with `SkyRatingEvalFixtures` (`steel-rigg-24oct-worth-going`) and `overhead-low-deck-plan.md` for context.
Every figure below is from those files; nothing is inferred beyond what they record.


## Date and location
Sunset, Thursday 19 November 2026. Copt Hill. Penshaw Monument, a
neighbouring location, carried the same rating but nobody watched it.

## Original forecast and rating
- 4★ at both Copt Hill and Penshaw, with high "fiery" scores (66 to 68), and the window's **best bet**.
- The forecast it came from (13:33 UTC, the last run before sunset) showed little low cloud overhead (5 to 9%)
  and on the horizon (8%), a thick mid-level deck overhead (88 to 93%) to catch the colour, and a low-cloud
  band that was clearing through the afternoon (69% falling to 8%).

## What actually happened, and how that is known
- The owner was beside Copt Hill and saw a flat grey lid, and rated it 1★ with "How was it?".
- That is one observer at one place (n = 1). Penshaw was not observed.

## Proposed change
- A candidate rule for how the AI reads the forecast ("far-shut canvas"): when the near horizon is clear and
  there is a deck to catch the colour, but low cloud is heavy far along the sun's direction (about 226 km away),
  treat the evening as over-rated. It was drafted on 19 Nov and withdrawn the same day after review. It was
  never built, replayed or released.
- It was withdrawn for three reasons: the mechanism was overstated (low cloud that far away cuts only the late
  afterglow; it doesn't produce a grey lid), the Copt Hill evening didn't actually fit the mechanism, and it
  would have failed the pinned Steel Rigg case.

## Effect on the Hadrian's Wall case
- Steel Rigg, sunrise 24 Oct 2026, is the home page example: forecast 4★, and the owner saw it at 4★. It is pinned at
  exactly 4 in the weekly sky check and the regression set.
- It is the suite's only clear-horizon case with heavy low cloud far along the sun's line (80%), under a high
  canvas. A rule aimed at that pattern would have marked it down, so the review judged that the rule "would
  have failed the pinned Steel Rigg fixture".
- **Caveat for the copy:** this is the review's reasoning about a rule that was never run, not a measured
  replay. "Would also have marked down" is a fair summary; no star figure for Steel Rigg under the rule exists.

## Findings from the historical weather reconstruction (ERA5, checked 28 Nov)
| 19 Nov sunset | Forecast | Reconstruction |
|---|---|---|
| Copt Hill, low cloud overhead | 5% | **100%** |
| Copt Hill, low cloud on the horizon | 8% | **82%** (60–95% across the horizon) |
| Penshaw, low cloud on the horizon | 8% | 77% |
| Far along the sun's line (226 km), low cloud | 93% | 100% |

- The clearing in the forecast didn't happen: a low deck covered the observer, the horizon and the far point.
- The plan's conclusion: the disappointment came from a low-cloud miss in the weather forecast PhotoCast
  received, "which no prompt rule could correct". The far-shut idea was neither confirmed nor refuted by it.

## Remaining uncertainties
- One evening, one observer.
- The reconstruction is a reanalysis (observations plus a weather model) on a grid of roughly 31 km; it can
  share a weather model's biases and blur small features. Here the signal is large (100% against 5%).
- The Steel Rigg effect is reasoned, not replayed (above).
- Separately, the question of whether PhotoCast gives enough weight to low cloud overhead when the horizon
  looks clear is still being measured (`overhead-low-deck-plan.md`, opened 20 Nov after 16 and 20 Nov at Copt
  Hill), so a public article should not imply that question is settled.

## Final engineering decision
- No change to how PhotoCast reads the forecast. The candidate rule stays withdrawn; the far-shut plan was closed
  on 28 Nov 2026 without drafting a rule.
- Nothing about the weather forecast itself can be changed by PhotoCast; the miss is the provider's.

## Available genuine materials
- **Photographs:** none of the 19 Nov evening in the repository. Ask the owner whether one exists; it would be the
  strongest single image.
- **Screenshots:** none of the 19 Nov forecast in the repository. The app's past-window view reaches back only a
  few days, so it can no longer be captured; one would need a stored-forecast replay in Operations (anything the owner
  saved that evening would be genuine).
- **Hadrian's Wall:** `landing/field-map.webp`, `field-decide.webp` and the owner's photograph `field-steel-rigg.webp`
  are genuine and already published.
- **Charts:** no chart exists, but the figures above are real stored data (`cloud_verification`), so a simple
  forecast-against-reconstruction bar chart could be drawn from them without inventing anything.

## Phase 1: the case study (suggested shape)
A short article on Behind the forecast or a page of its own: the forecast and what the owner saw, the tempting fix,
why it was checked against Hadrian's Wall, what the reconstruction showed, and what is still open. About 500
words, the table above as the one chart, the owner's Steel Rigg photograph as the counterpoint.

## Phase 2: the paired home page presentation (only after Phase 1 is published)

The owner's sketch (2026-11-29) replaces the text of the home page's section 03 with one card, in the
existing palette and type:

- Label "03 · Behind the forecast", heading "Checking the forecast against the sky.", one intro line ("Not
  every promising forecast results in a beautiful sunrise. Understanding why is an important part of
  developing PhotoCast."), then a rule.
- Two columns (stacked on phones):
  - **From the field: When the forecast gets it right.** "A colourful October sunrise on Hadrian's Wall."
    "Read the story →" (the home page's `#field` section).
  - **Behind the forecast: When the forecast gets it wrong.** "Investigating a disappointing November sunset
    at Copt Hill." "Read the investigation →" (the Phase 1 case study).
- A rule, then "How I check and improve the forecasts →" (`how-its-built.html`).

Notes for whoever builds it:
- It needs a small `home.css` block (card, two-column pair, rules); CSS is code, so it goes to Sonnet.
- The current section's sentence "I also check proposed improvements against previous forecasts, including
  successful ones like the Hadrian's Wall sunrise above" has no place in the card; keep the idea in the case
  study or the investigation column's line.
- `frontend/src/test/landingVerification.test.js` asserts that #checking's text contains "Hadrian's Wall
  sunrise above" (why #checking must follow #field); update that assertion with the card.
- No stock imagery, invented charts or fabricated outcomes.
