### Fixed — a Find test that failed in some shuffled orders

The "Plan from" test ended before the focus move it causes, which happens one animation frame later. Run just before
"a pick opens the area sheet", that frame moved the next test's focus to a heat card, so Escape returned it there
instead of to the Find button. The test now waits for the move. Tests only; no app change.
