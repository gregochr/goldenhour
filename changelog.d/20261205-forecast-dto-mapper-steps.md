### Changed — the forecast DTO mapper is split into named steps

`ForecastDtoMapper`'s long `toDto` and `toSparseListDto` are now short methods that call named steps, and the coastal sea-state and bluebell lookups and the DTO assembly moved into package-private collaborators (`ForecastWaveLookup`, `ForecastBluebellLookup`, `ForecastEvaluationDtoAssembler`). The mapped DTOs and the JSON are unchanged, field for field, and the public signatures and bean wiring are as before. The code-metrics budget falls by 6 (354 to 348): all five of the mapper's findings are cleared.
