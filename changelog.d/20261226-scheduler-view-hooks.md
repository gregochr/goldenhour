### Changed — the Scheduler view's data, filters, tab, toast and heading are their own pieces

Inside Operations → Scheduler only, with no change in what is drawn or done. `SchedulerView` hands what it reads from
the server to `useSchedulerData`, the All jobs search and chips to `useSchedulerFilters`, the tab and the Day label in
the address to `useSchedulerTab`, its toast line to `useSchedulerToast` and its title to `SchedulerHeading`.
`useSchedulerDay` names its two freshness rules. Three size and complexity suppressions go.
