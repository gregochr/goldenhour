### Refactor — AreasSection.jsx's long component becomes named parts and steps

The Operations Areas sub-tab's one long component is now split: the pure decisions (coverage line, labels, member filter and toggle, failure scoping) moved to `areasSectionModel.js`, the stateless JSX to `AreasSectionParts.jsx`, and the requests and form state into named hooks in `AreasSection.jsx`. Nothing changes on screen; its four lint suppressions are gone (352 to 348 on main as of this change).
