### Changed — snow heights survive a restart

The snow job now stores each surface height it looks up, with the coordinates it was read for, so a restart no
longer buys them all from Open-Meteo again (about 200 weighted calls). A place that has moved is looked up again,
and a recorded elevation still wins. The job's description in Operations no longer says how many times a day it
runs.
