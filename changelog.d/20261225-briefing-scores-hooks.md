### Changed — the briefing provider's scores and heat join have their own hooks (no behaviour change)

`WindowFirstBriefingProvider` now only joins hooks and builds the context value. The served rating rows and the
name-keyed score map moved to `useServedScores`, the heat field's spots and point sets to `useHeatJoin`, the
role's locks to `useReaderAccess` and the base's light to `useBaseLight`. Last part of batch R14 of the frontend
debt plan; the file's two lint suppressions are gone.
