### Engineering — Code-metrics budget for the backend

A second Checkstyle run now counts method length, file length, cyclomatic and NPath complexity, class fan-out and
parameter count across the server code as warnings, and CI compares the counts with a committed budget
(`backend/checkstyle-metrics-budget.json`, 515 findings today). A change that adds a finding anywhere fails the
Backend job, and so does a budget row the code no longer reaches, which makes every cleanup lower the file. A
pull-request step also compares the budget's total with the base branch's, so it can be moved or lowered but never
raised. The same sum check will serve the frontend's lint suppressions. The hard Checkstyle gate is unchanged. Also
added: `scripts/quality/hotspots.py`, which prints the files with the most churn times size.
