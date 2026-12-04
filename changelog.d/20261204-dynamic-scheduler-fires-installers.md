### Engineering — DynamicSchedulerService: fire arithmetic and installers split out

The scheduler's next-fire and fires-between arithmetic moved to `ScheduleFires` (one method per schedule type) and its schedule validation and installer construction to `ScheduleInstallers` over a `ScheduleSpec` record; `updateSchedule` reads as resolve, prepare, persist, install. Every validation message, fire time and ordering guarantee is unchanged; the code-metrics budget drops from 468 to 462.
