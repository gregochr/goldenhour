### Refactor — the scheduler's schedule editors are cut into smaller pieces

The cron times editor and the job panel's Schedule section are split into named hooks and small components (O7 of
`docs/engineering/frontend-debt-plan.md`). Nothing changes on screen or in what a save sends.
