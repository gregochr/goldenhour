### Refactor — Scheduler job catalogue declared in groups

The scheduler job catalogue's 32 entries are now declared in several short methods, one per contiguous run of jobs
that share a purpose, instead of one 190-line method. There is no behaviour change: every entry, its copy and its
declaration order are as before, and a new test pins the order of the 32 keys.
