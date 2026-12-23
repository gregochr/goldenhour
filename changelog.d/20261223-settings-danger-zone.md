### Changed — Settings: the danger zone is its own hook and components

Step S4 of the Settings split (`docs/engineering/settings-register-split-plan.md`), with no change to what a reader
sees. Account deletion's state and requests are `hooks/useAccountDeletion.js`; its section and confirmation region are
`components/settings/DangerZoneSection.jsx` and `DeleteAccountRegion.jsx`. The source scans read the new hook too.
