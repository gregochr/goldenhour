### Added — the Open-Meteo day count is kept, by job

The weighted Open-Meteo calls of each UTC day are now stored by the job that made them (migration V249), so
a restart no longer returns the count to zero, and the first daily-limit refusal of a day is recorded. A new
admin endpoint, `GET /api/admin/runs/weather-calls`, serves today's use, the expected total, the typical and
busiest days and a per-job table, ready for the Operations tab that follows.
