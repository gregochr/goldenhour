### Added — an endpoint for how a forecast has moved (Pro and Admin)

`GET /api/forecast/history` answers, for one place's sunrise or sunset, what the forecast showed at each earlier point, the
last change of star and, when low cloud on the horizon moved the same way, why. It reads stored ratings only and never
causes a forecast. Nothing on screen uses it yet.
