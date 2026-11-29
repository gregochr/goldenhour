### Docs — Behind the forecast, and a clearer engineering page

"How PhotoCast is built" becomes **Behind the forecast** (same URL and anchors): a plain-English page
about forecast confidence, leading with how forecasts are checked against the sky, a new section on
investigating forecasts that disappoint, and an honest note that there is no overall accuracy figure.
Tool names and thresholds move to the engineering page. **The engineering behind PhotoCast** gets the
AI-assisted development story up front, a sticky contents list on wide screens, a CI/CD diagram drawn
from the real workflows, a gates table that says which checks are required, advisory, scheduled or on
request, and corrections found by checking every claim against the repository (rollback is currently
manual, Dependabot's minor and patch updates skip the Codex review, CodeQL's weekly findings go to code scanning).
The footer link reads "Behind the forecast", the FAQ's accuracy answer links to it, and the editorial
guide records each page's job.
