### Fixed — a paused scheduled job could keep running

Pause cancelled a job's schedule and then saved a row it had read earlier. If another change to the same job overlapped
(resume, a schedule or zone edit, a type switch, start-up), the row could read PAUSED while the job kept firing, or
ACTIVE with nothing scheduled, or one change could undo another. Changes to one job now happen one at a time, a failed
change leaves the row and schedule as they were, and a fire that has not started when Pause returns is skipped and
logged "Paused before it started". A running fire still finishes, and Run now still runs a paused job.
