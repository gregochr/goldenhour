### Refactor — the forecast pipeline's long parameter lists become records

`ForecastResultHandler`'s three result builders, `ForecastDataAugmentor`'s tide and cloud-approach augmentations and `ForecastScoreWriter`'s component upsert now take small records (`ScoredSlot`, `TideSlot`, `SolarPoint`, `ComponentKey`) instead of long positional lists. Behaviour is unchanged, including the submission instant that orders writes; the code-metrics budget falls by 6.
