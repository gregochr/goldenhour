# Stood-down places: say why, and check the 60% cloud line

**Status:** plan, 2026-12-29, revised the same day after an adversarial review. Two independent parts. **A** explains a
stand-down in plain words: built 2026-12-29. **B** is a free production query that decides whether the 60% line is wrong:
first run 2026-12-29, too few dates to close, line kept meanwhile (§3, Results). Moving the line back to 80% on its own is **not** recommended (§1).

## 1. Why the line should not simply move back

The owner asked (2026-12-29) what it would cost to rate every place now that both batches run on Haiku 5.5 (thinking).
Going back to 80% for today and tomorrow (T+0/T+1) would cost about **$1 a month**: 5,380 stood-down requests per 45 days
(`triage-cost-cut-plan.md` P1, blanket and no-directional rows) at about $0.0003 each. The line was introduced on
2026-11-16 to save about $9 a month on Sonnet 5.5, so **cost is no longer a reason to keep it**.

But moving it would buy almost nothing, because the prompt has the same line:

- The system prompt says solar horizon low cloud over 60% is "BLOCKED ... rating 1-2 ... non-negotiable", unless it is a
  thin strip (`PromptBuilder`, directional cloud rules).
- Since 2026-11-27 (`haiku-local-caps-plan.md` part B) the place's own message also carries
  `[BLOCKED ... rating 1-2 ... this overrides any rate-4 label]`. It uses the same threshold (over 60%) and the same
  exemption (`isThinStrip`) as triage.

So every sky slot the 60% line stands down on directional cloud (all but 33 of the 5,380) would be sent with an
instruction to rate it 1 or 2. The 87 "Maybe" and 8 good ratings P1 was measured to hide came from Sonnet
5.5, before that label existed. They are not evidence of what Haiku would say today.

The triage line and the prompt's ceiling are one claim: *over 60% sun-side low cloud, no light gets through*. If that
fails, both must move together, and that is a prompt change with the owner's Sky Eval gate (`CLAUDE.md`, step 6).

There is some evidence that the forecast over-reads low cloud. ERA5 reanalysis mostly sided with whichever run
read less low cloud (`late-downgrade-plan.md` §11), although in November and December it was near a coin toss. Part B measures it for
exactly these slots.

## 2. Part A: give a stand-down a proper explanation (one PR, frontend only, no Claude spend)

**Owner's question, 2026-12-29:** should a stood-down place get a rating and an explanation anyway?

**Explanation: yes.** The reason is already known and served (`triageReason`, to every role). On the place card it shows
only in small print, in our language: "Not evaluated by Claude in the 29 Dec 2026 05:12 forecast run, due to heavy low
cloud at the solar horizon".

**Rating: no.** Stood-down places already count where they should: they colour the heat field at the 1★ level
(`STOOD_FIELD_SCORE`), they are in the "of m places" total, and the forecast history shows them as stood down. A stored star
would add only a number nobody worked out, which would then move region averages and, later, the comparison with what
people saw. "Stood down" stays the verdict word, as `verdict-words-plan.md` R1 decided.

### What the reader sees

One sentence directly under the "Stood down" verdict, in the card's first view on phone and desktop, chosen from the
served reason:

| `triageReason` | Sentence |
|---|---|
| `HIGH_CLOUD` | Low cloud is forecast where the sun meets the horizon, so its light is unlikely to get through. |
| `PRECIPITATION` | Rain is forecast around this time. |
| `LOW_VISIBILITY` | Fog or thick haze is forecast, so there may be little to see. |
| `GENERIC`, `TIDE_MISALIGNED`, missing or unknown | No sentence. |

The wording is a draft for the owner. `TIDE_MISALIGNED` looks legacy-only (no code found that still writes it), and leaving
it out also keeps the tide fact from Lite readers. The small print becomes "Forecast checked 29 Dec 2026 05:12", with no
mention of Claude.

### Rules

- **The sentence and the word come from the same row.** Show it only when the score row's own `displayVerdict` is
  `STAND_DOWN` and the card's verdict is that word. Do not read the raw forecast row: a later stability skip can retract a
  stand-down (`EvaluationViewService.isSlotRetracted`) while that row keeps its reason, and the sentence would then sit under
  "Not rated".
- **A stand-down known only from the briefing slot has no `triageReason`**, so it gets no sentence.
- **No sentence for woodland or bluebell places.** Overcast suits them, and triage's row can show until their own result lands.
- **None on a past window.** The sentences are in the present tense.
- **The region's written reason still shows where it does today.** The sentence has its own prop; passing it as `ownReason`
  would hide the region's reason.
- **No numbers in this version.** `triageMessage` ("Solar horizon low cloud 72%") is not on the slim forecast row, and showing
  it when the detail lands would make the card jump.
- **A licensed client derivation:** a word map over a served reason, like `stoodPlaceCauseWord`. Add it to that entry in
  `architecture-decisions.md`.
- **Not covered:** places never checked (T+2 and T+3 in unsettled weather). They are "Not rated", not stood down.

### Code

- `utils/locationSheet.js`: `buildScoreIndex` drops `triageReason` today; carry it.
- `utils/standDown.js`: `standDownSentence(reason)` beside the existing word maps.
- `components/map/place/usePlaceView.js` works out the sentence under the rules above; `MapPlaceBody.jsx` draws it.
- `utils/forecastDetailFacts.js`: new small print. `PlaceConditions.jsx` is `generatedFooter`'s only production caller, so its
  other wordings are used by tests alone and can go.

### Tests

- Each of the three reasons gives its sentence; generic, tide, missing and unknown give none.
- `buildScoreIndex` carries the reason.
- No sentence when: the place is rated; the verdict is "Not rated" but the forecast row still has a reason; the window is
  past; the place is a wood or bluebell site; the day is a travel day; the place is outside a Lite reader's picks.
- The region's reason still shows beside the sentence.
- Old small print is pinned in `PlaceConditions.test.jsx`, `forecastDetailFacts.test.js`, `forecastDetailBadgeSets.test.js` and
  `forecastDetailFactsEdges.test.js`.

### Delivery

Sonnet builds it under the `CLAUDE.md` workflow, with the UI review cadence, a browser check on phone and desktop, a
changelog entry, and `reference/map-tab.md` updated (line 572 quotes the old small print).

## 3. Part B: is the cloud really there at 61-80%? (owner runs one query, no spend, no build)

`cost-queries/near-term-60-line-check.sql`, read-only, on production. Checked on 2026-12-29 against the migrated schema
with seeded rows, then run on production the same day (Results, below).

| Section | Question |
|---|---|
| 1 | What did the model give T+2/T+3 skies at 61-80%, which are still rated, with the `[BLOCKED]` label? By model. |
| 2 | At T+0/T+1, how often did the reanalysis show 60% or less low cloud at the horizon? Stood-down 61-80% slots, against rated 41-60% and stood-down over 80%. |
| 3 | What did people see, on slots whose last look was a 61-80% stand-down? |

**How to read it. Fixed now, before any number is seen:**

Call the "not blocked" shares **a** (41-60%, rated), **b** (61-80% blanket, stood down) and **c** (over 80% blanket, stood down).
Slots just over a line always verify under it more often than slots far over it, so b is compared with both neighbours.

| Section 2 | Decision |
|---|---|
| Fewer than 30 dates in band b | Too few dates. Run it again later. |
| b is at least 50%, at least 15 points above c, **and** closer to a than to c | The forecast over-reads cloud here. Write a separate plan to move the triage line **and** the prompt ceiling together, through the Sky Eval. |
| Anything else | Keep the line and the ceiling. Record it in the ledger and stop. |

This tests the **forecast reading**, not the physics: it shows whether the cloud was there, not whether light gets
through when it is.

- **Section 1 does not decide.** It checks §1's claim that these slots come back as 1 or 2 stars. If 5% or more of at
  least 100 Haiku 5.5 (thinking) ratings are 3 stars or higher, §1 is wrong and moving the line alone is worth looking at again.
  The model has rated T+2/T+3 only since 2026-12-23, so this may need a few weeks.
- **Section 3 does not decide either.** There are few ratings, and people choose which evenings to go out. Any 3 stars or more
  is worth reading by hand.
- ERA5 is a model too, and neighbouring places on one date share one sky. Read the dates count, not the slot count.

### Results, first run (production, 2026-12-29)

| Band | Slots | Dates | Mean forecast | Mean observed | Not blocked | Open (under 40%) |
|---|---|---|---|---|---|---|
| a. 41-60%, rated | 1,371 | 25 | 50 | 39 | 70.4% | 54.6% |
| b. 61-80% blanket, stood down | 1,113 | 26 | 71 | 61 | 43.0% | 27.6% |
| c. over 80% blanket, stood down | 3,281 | 24 | 94 | 84 | 14.4% | 8.6% |

- **Section 2: too few dates** (26 of the 30 needed), so run it again. As it stands b also misses the 50% test. It passes
  the other two: 28.6 points above c, and closer to a (27.4) than to c (28.6), narrowly.
- **Section 1 confirms §1.** Haiku 5.5 (thinking) rated 183 such skies: 95 at 1 star, 88 at 2, none at 3 or more. Moving
  the triage line alone would gain nothing.
- **Section 3: no ratings.** Nobody has rated one of these slots.

**No paid replay.** A stood-down slot never gets as far as a stored prompt, so there is nothing to replay for T+0/T+1.
The stored T+2/T+3 answers in section 1 are the same test, already paid for.

## 4. Not in this plan

- Rating every place for today and tomorrow (about $12 a month) or out to T+3 (about $20-25). Part A gives the useful
  half, the explanation, for nothing.
- Rain and visibility stand-downs, and the T+2/T+3 stability gate.
