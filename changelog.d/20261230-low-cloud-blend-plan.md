### Docs — a plan to test blending weather models, and the morning run closed

`docs/engineering/low-cloud-blend-plan.md` sets out a test, on past dates and against airport cloud reports, of whether averaging
several weather models forecasts low cloud better than the Met Office model alone. The pass mark is fixed before any result is seen,
and nothing in the app changes. `morning-sunset-refresh-plan.md` §10 records that a later look at the day's sunset did not
improve the low-cloud forecast in production, so the extra morning run is not being built.
