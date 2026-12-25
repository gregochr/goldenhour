### Changed — The Scheduler's lists, marks and job panel are split into smaller parts

A refactor with no change to what is shown or how it behaves (`docs/engineering/frontend-debt-plan.md`, batch O6).
The search and chips of All jobs, the Day tab's controls, its row model and its focus return, the picture's arrows,
mark styles and problem ticks, and the job panel's plain-English blocks and Claude cost figure each have their own
function or hook. Nine size and complexity suppressions are gone.
