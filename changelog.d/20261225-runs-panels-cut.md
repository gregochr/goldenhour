### Changed — the Runs cycle, job-run and progress panels are in smaller pieces

Batch O4 of `docs/engineering/frontend-debt-plan.md`, with no behaviour change. `RunProgressPanel` follows its
stream through `useRunProgress` and takes its figures from `utils/runProgressFigures.js`; `subscribeToRunProgress`
now takes the run id and one object of handlers; `CyclePanel` and `JobRunPanel` share the loading and error line
(`PanelStateText`). Eight entries leave `eslint-suppressions.json`.
