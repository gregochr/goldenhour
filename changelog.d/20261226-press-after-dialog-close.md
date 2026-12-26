### Fixed — a press straight after closing a dialog in Operations is no longer lost

- In Operations, pressing another tab, another row or the panel's Close in the instant after pressing Confirm in a
  dialog could send the page back to where it had just been, with the old panel showing again. The press now waits
  those few milliseconds and then happens. The same goes for links between tabs, the Runs, Scheduler and Model Config
  tabs and filters, and opening or closing Operations.
- An answer from the server arriving in those milliseconds (a new or deleted account, a new region or location, a run
  that has started) no longer overrides what was pressed, and the Start a run panel cannot send the same run twice.
