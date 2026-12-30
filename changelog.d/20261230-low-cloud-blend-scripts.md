### Added — the low-cloud blending test, and its result: pass

`scripts/low-cloud-blend/` compares past forecasts from five weather models with airport cloud reports. An equal average of the Met
Office, ICON-EU, ARPEGE and ECMWF made 19% fewer wrong low-cloud calls than the Met Office model alone over 43 days (21.5% wrong
against 26.6%), clearing the 15% mark set in advance. Measurement only: nothing in the app changes. The result and its limits are in
`docs/engineering/low-cloud-blend-plan.md` §9.
