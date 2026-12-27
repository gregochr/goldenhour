### Added — a count of how often each Ask ready answer is opened

Operations → Runs → Cost trends now shows, for the last 30 days, how often each ready question was
opened (by you and by Pro readers), how many typed questions a ready answer met, and what the ready
and typed answers cost. Opening one records only a daily total per question and role, with no user,
and never touches the question allowance. The decision it feeds is whether
the ready answers are worth buying (`docs/engineering/ask-follow-ups-plan.md` section 4).
Adds migration V245 (`ask_ready_open`), `POST /api/ask/ready/{id}/opened` and `readyOpens` on the Ask
metrics.
