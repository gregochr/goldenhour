### Refactored — Ask rules split into named steps

Six Ask classes (`AskCompanionLine`, `AskReadyFreshness`, `CaffeineAskAnswerCache`, `KeywordAskIntentMatcher`,
`ReadyIntentRules`, `PlaceMatching`) had long methods moved into named private methods, with no behaviour change.
New tests pin the order of the stale reasons, that a personal answer is only ever kept under its asker's key,
and place matching. The code-metrics budget falls from 112 findings to 102.
