### Fixed — editing a job's schedule in Operations

- Saving one job's schedule no longer closes another job's editor if you opened it while the save was on its way.
  Nor does it close the same job's editor if you closed the panel and opened it again. If a save fails after you
  have moved on, the failure is shown on that job when you return to it, and also in a pop-up naming the job when
  no panel is open. The "Saved" pop-up now names its job too.
- While a save is on its way it says "Saving…", Cancel and the fields wait for the answer, and the keyboard stays on
  Save, so a failed save no longer drops you back to the top of the page. Escape closes the panel, as tapping outside
  it or Back already did.
- The plain cron field no longer lets you save an empty value (it says why) or the value the job already has.
- A delay the server refuses now shows the server's reason.
- A job kept on UTC is now described with the right time and BST or GMT around the clock changes: both are read from
  its next run, not from the moment you look.
