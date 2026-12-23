### Changed — Settings: the profile, header and refresh views are their own files

Step S1 of the Settings split (`docs/engineering/settings-register-split-plan.md`), with no change to what a reader
sees. The Profile section, the heading row and the contents of the drive-time spinner and result views are in
`components/settings/`; focus landing is `hooks/useFocusLanding.js` with its two helpers in
`utils/settingsLanding.js`. The source scans that read the dialog's text now also read everything under
`components/settings/`, `hooks/useFocusLanding.js` and `utils/settingsLanding.js`, so a raw colour or a stray
outline utility in any of them fails.
