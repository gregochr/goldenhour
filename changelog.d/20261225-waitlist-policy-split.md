### Changed — Waitlist tab and Lite limit card cut into smaller pieces

No behaviour change. The Waitlist panel's two requests moved into a hook and its confirm step into a component; the
list side (header, search, queue grid) and the list's reads became `WaitlistListPane` and `useWaitlistEntries`. The
Lite limit card's state and requests became `useSubRegionPolicy` and its messages `LimitMessages`. New tests pin one
press sending one invitation, late answers, node identity across the confirm step and what the limit card saves.
