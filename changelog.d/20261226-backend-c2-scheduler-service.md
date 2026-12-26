### Changed — the job scheduler is split into smaller parts

`DynamicSchedulerService` hands the fire log to `JobFireRecorder`, the jobs that configuration switches on and off to
`ConfigGatedJobs`, and the checking of a requested schedule to `ScheduleChanges`. Scheduling, locking, running a job
and every save of a job's settings stay where they were. Nothing behaves differently.
