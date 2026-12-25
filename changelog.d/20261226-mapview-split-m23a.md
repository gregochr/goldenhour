### Refactor — the map's menus, focus rescues and sheet releases have their own hooks

`hooks/useMapDialogs.js` now holds which map menu or panel is open, what puts focus right after a close nobody pressed,
and what the phone sheets let go of. No behaviour change; the menus, Escape and releases are pinned by new tests.
