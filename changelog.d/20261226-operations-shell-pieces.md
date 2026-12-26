### Changed — the Operations shell is split into smaller pieces

`ManageView` now only picks the layout. The three navigations (phone menu, sidebar, tab bars), their shared count
badge and the tab's content slot live in `components/manage/`, and the tab-and-hash and navigation-count logic in
`hooks/useManageTab.js` and `hooks/useManageCounts.js`. Nothing a reader sees or does changes.
