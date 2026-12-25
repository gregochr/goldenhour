### Fixed — two small gaps in the briefing provider

A briefing body that reached a Lite reader unstripped kept each window's best bet in the page's context, though
nothing drew it and the server removes it. The client strip now drops it too. Today and tomorrow are now read from
one clock read, so a render that straddles midnight can no longer put tomorrow two days ahead.
