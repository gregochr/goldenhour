### Changed — the weather warning code is split into smaller methods

Five weather warning classes (reading the Met Office feed, polling it, showing warnings on places and regions, and
adding them to Coming up) now do each step in its own method. Nothing changes for anyone using the app. New tests
were written against the old code first, including the case where the full list of warnings fails to load and a
later update succeeds.
