### Changed — the Runs screen's backend code is split into smaller methods

Five classes behind Operations → Runs and Run Config now do their work in smaller named steps: building the Runs
list, loading each cycle's runs, the sky eval rows, the fires still to run today, and sorting logged Claude calls
into Run Config tabs. Nothing you see changes. New tests cover the sky eval rows and the order of the Runs list's
database queries.
