# Ask Ready: "Sunrise or sunset?" must carry picks — plan (2026-12-13)

One PR. Backend only. No migration, no prompt-regression assertion touched. It changes the Ask prompt, not
the sky prompt, so the Haiku Sky-Rating Eval gate does not apply.

## Evidence

Production, 11–13 Dec 2026 (v2.44.3, `ASK_READY` on Haiku 5.5): every Ready discard in the log is one line,

```
[ASK] Ready <scope>/AM_OR_PM discarded: a pick question with no pick
```

16 discards over 7 runs: ALL and regions 3, 4 and 5 on most runs, region 2 once. No other question was
discarded and no Anthropic call failed. Runs show "Partial · N requests errored".

The cause is already recorded in `ask-ready-cost-plan.md` (§M, the 2026-11-03 model comparison): on every
`AM_OR_PM` task, **Haiku 5.5 answers in prose only, with no picks**, where Haiku 4.5 added 2–3 cards. The
owner question it left open ("are `AM_OR_PM` answers without spot cards acceptable?") is now answered
(owner, 2026-12-13): **no; ask for the cards.** The `ASK_READY` row has since moved to Haiku 5.5.

`ReadyRelevance.violation` refuses a pick question with no pick unless `mayHaveNoPick` (no game-on, i.e.
4★+, candidate on the covered windows). `AM_OR_PM` is offered only when both of the day's windows have
pick-eligible candidates, so on most days a 4★ place exists and the prose-only answer is thrown away.

## Changes

### A. A prompt line for `AM_OR_PM` when it must carry picks

Follow the `allStayHome` / `STAY_HOME_LINE` pattern exactly:

- `AskPromptBuilder`: a new constant `COMPARISON_PICKS_LINE`, appended in the per-question tail (never the
  cached static part) right after the stay-home line, when `SystemPromptRequest.comparisonPicks()` is true.
  Text:

  > This question compares a sunrise with a sunset. Call rank_spots on both windows, say in the summary
  > which is the better bet, then give as picks the places rated 4★ or better that rank_spots returned,
  > on either window, highest rated first: an answer with no picks is not shown.

  4★, not "the best places": `isPickEligible` admits 3★, and `mayHaveNoPick` false only promises one 4★
  place across the two windows, so "the best places" would push 3★ fill against `USER_LESS`'s 3★ rule and
  RULES' "never fill the list with marginal places" (`validPicks` does not check ratings, so they would be
  stored).

- `SystemPromptRequest`: a new trailing `boolean comparisonPicks` component and a `withComparisonPicks`
  wither; every existing factory/wither passes the field through (default false), so a request that leaves
  it false yields a prompt byte-identical to today's (the existing "two parts joined are the single prompt"
  contract and every existing prompt test must still pass unchanged).
- `ClaudeAskEngine.converse`: `.withComparisonPicks(comparisonPicks(conversation, snapshot))`, where
  `comparisonPicks` is true only when the conversation's `readyBasis` is non-null, its question is
  `ReadyQuestion.AM_OR_PM`, and `!ReadyRelevance.mayHaveNoPick(question, offer, snapshot, scope)` — the
  same predicate the store-time `violation` uses, so the line is said exactly when a no-pick answer would be
  discarded. Typed questions and every other Ready question are untouched.
- `StubAskEngine` needs nothing (it builds no prompt).

### B. Name the discards honestly in Operations

`RunClassifier.classifyJob`: for `RunType.ASK_READY` the note is `"{n} answers not stored"`; every other
run type keeps `"{n} requests errored"`. Not "discarded": `counts.failed` also counts an engine throw, a
FAILED run (model or call errors), lost cost accounting and a failed write (`AskReadyPrecompute`), so
the wording must cover those too. Status thresholds unchanged. Update
`docs/engineering/reference/pipeline.md` ("Runs list status rules", rule 4) to say so; leave the historical
`runs-redesign-plan.md` quotes alone.

## Tests

- `AskSystemPromptRequestTest` calls the full `SystemPromptRequest` constructor about 8 times (:54-80):
  each gains the new `false`.
- `AskSystemPromptRequestTest` / `AskPromptBuilderTest` (style of :712-729): the line appears when `comparisonPicks` is true, sits
  in the tail (not `staticPart`), and is absent by default; the joined prompt with the flag false equals
  today's.
- `ClaudeAskEngineTest` (next to the `STAY_HOME_LINE` cases around line 1848): `readyPrompt(AM_OR_PM, …)`
  contains the line when a covered window holds a 4★ candidate in scope; does not when none does
  (`mayHaveNoPick` true); does not when the only 4★ place is held back; never together with the stay-home
  line; `BEST_WEEKEND`, `COASTAL_HIGH`, `NIGHT_SKY` and a typed question never contain it.
  ⚠️ The existing `readyPrompt` helper (ClaudeAskEngineTest :1870-1872) builds an Offer with
  `windowIds` [WINDOW] but covered [WINDOW, sunset], which no real `AM_OR_PM` offer has: the new cases build
  a real two-window `AM_OR_PM` offer (same date, sunrise + sunset, 3-argument `Offer`).
- `RunClassifierTest`: an `ASK_READY` partial reads "2 answers not stored", and an `ASK_READY` FAILED run
  likewise; a non-Ask run still reads "2 requests errored".
- Pin every Mockito stub argument (no bare `any()`; Codex flags it).

## Check against the model (real API, pennies)

After the gates are green, on a throwaway local branch (never pushed, never in the PR), cherry-pick the
comparison harness `13105c7b8` (`AskReadyModelComparisonTest`), restrict it to `AM_OR_PM` tasks on
Haiku 5.5, run it with `-Pprompt-regression`, and record per task: picks returned, and whether
`ReadyRelevance.violation` passes. Expected: 3 of 3 fixtures carry picks. Record the result in this plan
(§Result) in the PR. If the harness no longer compiles against `main` and a fix is more than small, report
instead of forcing it.

## Changelog

`changelog.d/20261213-ask-ready-am-or-pm-picks.md`, `### Fixed — …`.

## Result

Run 2026-12-13 on Haiku 5.5 (real API, about 0.1p in all), harness `13105c7b8` restricted to `AM_OR_PM`.
The harness has four fixtures with an `AM_OR_PM` offer, not three. All four carry picks, and
`ReadyRelevance.violation` passes for each (the validator outcome is "passed" on two turns).

| Fixture | Picks (rating) | `violation` | Summary opens |
|---|---|---|---|
| ask-fixture-snapshot | Bamburgh 5, Whitby 4, Cheviot Edge 4 (sunrise) | passes | Sunrise is the better bet: 4 of 6 worth going to against 3 of 6 at sunset |
| ask-stay-home-weekend | Bamburgh 4, Saltwick Bay 4, Seahouses 4 (sunset) | passes | Sunset is the better bet: 4 places 4★ or better against 2 for sunrise |
| ask-game-on-weekend | Bamburgh 4, Seahouses 4, Saltwick Bay 4 (sunset) | passes | Sunset is the better bet: 5 places 4★ or better against 2 |
| ask-mixed-weekend | Bamburgh 5, Lake District fell 54 5, Lake District fell 55 5 (sunset) | passes | Sunset is the better bet: 154 of 246 are 4★ or better against 96 of 228 |

The harness needed a small fix to compile (the engine constructor now takes a `ModelSelectionService`, and the
pinned-model override is gone); that fix stayed on the throwaway branch.
