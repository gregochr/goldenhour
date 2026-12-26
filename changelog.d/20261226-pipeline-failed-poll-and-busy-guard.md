### Fixed — a forecast cycle survives a database hiccup, and waits its turn instead of being dropped

If the database fails for a moment while a cycle is waiting for its batches, the cycle now tries again instead of
failing and leaving paid results unused. It still gives up at the same time limit as before.

If a timetabled cycle comes round while another submission is still running, it now tries again every minute for
up to ten minutes. If it still cannot start, the admins get an email. "Run now" behaves as before.
