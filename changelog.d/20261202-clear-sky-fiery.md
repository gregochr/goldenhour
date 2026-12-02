### Changed — a cloudless sky scores red-sky potential 5-15 and rates 2★

The sky prompt told the model a clear sky scores fiery_sky_potential 20-40, so a completely cloudless sunset (Copt Hill) showed "Red sky 30" although there is nothing to catch the light. A sky with no cloud at any level now scores 5-15, and rates 2★ (poor: nothing in the sky to catch colour), or 3★ only when golden_hour is 80 or more; it never rates 1★ unless something else also applies at the event itself, such as rain, fog or mist at event time or a blocked horizon (mist forecast to form after the event does not lower it). Broken low cloud with no mid or high cloud keeps its current reading.

A new Sky Eval fixture, `copt-hill-2dec-cloudless` (the real 2 December 2026 Copt Hill sunset, production record 199369, rated 2★ by the owner), pins the rule: it must rate exactly 2 with red-sky potential 19 or less, and it runs in the manual Sky Eval, the weekly run and the paid `SkyRatingRegressionTest`.
