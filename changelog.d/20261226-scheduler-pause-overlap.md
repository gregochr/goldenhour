### Fixed — a paused scheduled job could keep running

Pause cancelled a job's schedule and then saved a row it had read earlier. If another change to the same job overlapped
(resume, a schedule or zone edit, a type switch, start-up), the row could read PAUSED while the job kept firing, or
ACTIVE with nothing scheduled, or one change could undo another. Changes to one job now happen one at a time, a failed
change puts the row back (unless that fails too, which is logged), and a fire that has not started when Pause returns,
apart from one already passing its last check, is skipped and logged "Paused after it was queued"; it still stamps the
last fire and completion times. A queued retry is dropped even if the job is resumed, so press Run now if one was
pending. A running fire still finishes, and Run now still runs a paused job. A pause or edit can no longer put back an
older last fire or completion time.
