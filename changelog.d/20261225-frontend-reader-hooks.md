### Changed — the reader settings and slot ratings hooks are smaller

Batch R8 of the frontend debt plan. The map's tide mode moved into its own hook inside
`useReaderSettings.js`, the reducer's recalculation branch and the ratings' row mapping into
module functions. No behaviour change. Three rows left `eslint-suppressions.json`.
