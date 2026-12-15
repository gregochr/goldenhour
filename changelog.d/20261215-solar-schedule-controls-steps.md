### Refactor — SolarScheduleControls.jsx's long component becomes named parts and steps

The switch dialog's before/after sentences and the edit form's change and save decisions moved into a React-free `solarScheduleControlsModel.js`, and their stateless JSX into `SolarScheduleControlsParts.jsx`, so the two forms are short. Nothing changes on screen, and the frontend lint suppressions fall by 3 (344 to 341 on main as of this change).
