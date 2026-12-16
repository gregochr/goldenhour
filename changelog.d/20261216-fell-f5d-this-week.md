### Changed — Fell F5d: This week's warning chip, the phone lens, Your places' fade

- A Met Office warning in This week is now a filled level chip (Yellow, Amber, Red, in the official colours) followed by plain text, "Warning of rain", instead of a lane filled with the level colour. The lane is still a button that opens the window on the map, and is no taller. Red keeps white text: black on the Met Office red measures about 3.6:1, short of 4.5:1.
- On a phone the Drive and Rated controls are two buttons on one row ("Drive 1h 30min", "Any rating"), each opening a small popover with the same choices, so the lens is about 41 px tall instead of about 75. Picking a value, Escape or tapping outside closes the popover and returns focus to its button. A Lite reader's Drive button carries the Pro pill and opens a short explanation. Desktop and tablet keep the segmented controls, unchanged.
- The space the sticky bars reserve when a card is focused was re-measured for the new heights on a phone (131 px; the first-paint figure, which the measured value replaces within a frame). Desktop and tablet are unchanged.
- On a phone, Your places fades at its right edge while more places wait there, and stops fading at the end.
- Removed the always-empty `stops` list that `GET /api/user/settings/light` kept for one release after F5c.
