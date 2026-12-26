### Fixed — a forecast cycle survives a database hiccup, and waits its turn instead of being dropped

If the database fails for a moment while a cycle is waiting for its batches, the cycle now tries again instead of
failing and leaving paid results unused. It still gives up at the same time limit as before.

If a timetabled cycle comes round while another submission is still running, it now tries again every minute for
up to ten minutes, unless the same cycle is already doing that work. If it still cannot start, it is skipped and the admins get an email. If what was in the way was one of the batch buttons, the cycle runs after it, so places the button has just sent can be paid for again; skipping the whole night's cycle would be worse. "Run now" behaves as before.

If "Run now" is cut off by the weather service and you then use a batch button, the planned second try is now
skipped, so the same forecasts are not paid for twice.
