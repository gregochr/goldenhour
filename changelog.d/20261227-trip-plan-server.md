### Added — the server for planning between places

`/api/user/plans` (Pro and Admin) holds up to four places for one sunrise or sunset, and
`GET /api/user/plans/{date}/{type}/update` says what each shows now, how it stood at the baseline, why
it changed and which looks best. It reads the latest forecast and stores nothing about it: no new
forecast run, no scheduled job, no Claude or weather call. Migration V246 adds `trip_plan` and
`trip_plan_place`. No screen yet (P2 of `docs/engineering/plan-a-shoot-plan.md`).
