### Changed — Settings: the read, the home record and the body are their own modules

Step S8, the last of the Settings split (`docs/engineering/settings-register-split-plan.md`), with no change to what a
reader sees. The read on opening is `hooks/useSettingsRead.js`; `hooks/useHomeRecord.js` holds everything that reads
or writes the home record; `components/settings/SettingsBody.jsx` draws the body. The dialog's complexity lint
suppression is pruned, with one left over from a deleted test; its function-length suppression stays.
