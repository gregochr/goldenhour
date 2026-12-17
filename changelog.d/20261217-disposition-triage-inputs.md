### Added — disposition rows keep the low-cloud readings triage used

`forecast_run_disposition` now records, for every candidate that was triaged, the three low-cloud
readings triage read: the solar-horizon cone, the far solar point and the observer point (V236, nullable
integers). Until now a skipped slot's fresh readings were thrown away, so it could not be told afterwards
whether a place stood down at 59% or at 40%. This is capture only, for the skipped-slot drift measurement:
nothing reads the columns yet and no API or screen shows them.
