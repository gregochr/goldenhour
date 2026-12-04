### Engineering — Ask's spot-ranking tools broken into named steps, pinned by golden JSON

`rank_spots` and `rank_night_spots` are now short orchestrators over named steps (validate the arguments, resolve the windows, filter, rank, pair companions, assemble the notes), and `nightSpotInfo` no longer repeats one condition per field. Every tool's result, as the model reads it, and what the conversation records, is pinned by golden files under `src/test/resources/ask/golden/` (`AskToolsGoldenJsonTest`). No behaviour change; the code-metrics budget drops from 448 to 441.
