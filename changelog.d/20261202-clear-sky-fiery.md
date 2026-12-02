### Fixed — a cloudless sky no longer scores red-sky potential 20-40

The sky prompt told the model a clear sky scores fiery_sky_potential 20-40, so a completely cloudless sunset (Copt Hill) showed "Red sky 30" although there is nothing to catch the light. A sky with no cloud at any level now scores 5-15, and the prompt says this does not lower the rating, which still comes from golden_hour light quality within the clear-sky cap. Star rating and golden_hour are unchanged, and broken low cloud with no mid or high cloud keeps its current reading.
