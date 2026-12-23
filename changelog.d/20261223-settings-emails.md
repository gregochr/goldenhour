### Changed — Settings: the email consent is its own hook and section

Step S3 of the Settings split (`docs/engineering/settings-register-split-plan.md`), with no change to what a reader
sees. The marketing-email checkbox's state and save are `hooks/useMarketingConsent.js`, and its section is
`components/settings/EmailsSection.jsx`. It is still seeded only from the settings read. The source scans read the new hook too.
