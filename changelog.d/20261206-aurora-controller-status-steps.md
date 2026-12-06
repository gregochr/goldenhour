### Refactor — AuroraController's status endpoint becomes named steps

`GET /api/aurora/status` is now assembled from small named steps (the up-front state read, the simulated or live NOAA signal, the trigger name, the G-scale and the response), with the read order and the answers unchanged. The code-metrics budget falls from 272 to 269 on main as of this change.
