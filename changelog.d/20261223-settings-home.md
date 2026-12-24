### Changed — Settings: the home location is its own hook and section

Step S7 of the Settings split (`docs/engineering/settings-register-split-plan.md`), with no change to what a reader
sees. The postcode's lookup, "Use my location" and save are `hooks/useHomeLocation.js`; the section is
`components/settings/HomeLocationSection.jsx` with `PostcodeField.jsx` and `HomeLookupResult.jsx`. The source scans
read the new hook, and the dialog's statement-count lint suppression is pruned.
