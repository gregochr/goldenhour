### Removed — the last of the bluebell-only code and data

Bluebells are an ordinary season now, so nothing in the app knows them by name, and a new flower needs no code.

- Gone: the bluebell location type, the `bluebell_exposure` column, the season settings under `photocast.season`,
  `seasonalFeatures` on the briefing, the bluebell forecast type, the bluebell gloss run type and the `bb-` batch id (V257).
- The migration stops, changing nothing, if a bluebell place has no other scenic or woodland type, or if a saved score
  or job run still uses a retired value.
- Open hillsides that were typed as bluebell places now behave like any landscape: they have the Plan button, the
  forecast history and the plain sentence. Woods are unchanged.
- A coastal place that was also typed as a bluebell place now gets the tide reason like any other.
- An old `bb-` batch id in the logs is skipped as unknown.
- Local development databases are cleaned up at startup.
