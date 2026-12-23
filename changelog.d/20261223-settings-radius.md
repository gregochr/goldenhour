### Changed — Settings: the local radius is its own hook and control

Step S5 of the Settings split (`docs/engineering/settings-register-split-plan.md`), with no change to what a reader
sees. The slider's value and its save are `hooks/useLocalRadius.js`; the control is
`components/settings/LocalRadiusControl.jsx`. The source scans read the new hook too, and the dialog's file-length
lint suppression is pruned.
