### Docs — low-cloud disagreement plan (measurement only)

`docs/engineering/low-cloud-disagreement-plan.md` asks whether other weather models' low cloud, replayed
lead-fair through Open-Meteo's Single Runs API, would have flagged false "clear low" forecasts such as
19 Nov at Copt Hill. Phase 0 checks that the replay reproduces production; Phase 1 is a pre-registered sizing
study against ERA5 with free stored-field baselines. Nothing in production changes.
