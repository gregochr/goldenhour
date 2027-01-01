### Changed — the low-cloud blend is switched on with checkboxes, not configuration

- Operations, Model Config now has a card, "Low cloud from four weather models", on the two batch tabs (admin only).
  Tick a box to record what the four models say, to give places ruled out for low cloud a second chance, or to use the
  mix two or three days ahead. Each box saves at once and takes effect on the next forecast run, with no restart.
- The card shows when each half was last changed, and when it was first switched on to change ratings, in UK time.
- The two configuration keys of v2.48.0 (`photocast.low-cloud-blend.mode` and `further-mode`) and their environment
  variables are gone, and are ignored if still set. Everything starts switched off, so tick the boxes you want.
- A change is refused while a forecast run is sending its requests. Apply database migration V262 as usual at start-up.
