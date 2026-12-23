### Changed — Settings: drive times are their own hook and section

Step S6 of the Settings split (`docs/engineering/settings-register-split-plan.md`), with no change to what a reader
sees. The recalculation and its state are `hooks/useDriveTimeRefresh.js`, the relative-time clock is
`hooks/useMinuteClock.js`, and the section is `components/settings/DriveTimesSection.jsx`. The source scans read the
new hooks too.
