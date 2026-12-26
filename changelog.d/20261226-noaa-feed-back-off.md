### Fixed — the aurora readings leave a broken NOAA feed alone

- A feed that is down or empty is no longer asked again by every page read. Readers leave it alone for a
  minute, doubling to 15 minutes, until one good answer (`aurora.noaa.back-off-initial` and `back-off-max`).
  The poller that decides alerts is not held back.
- A reader's page no longer waits for NOAA: it shows the kept figure, or none, while a refresh runs behind it.
- A kept figure's age now counts from NOAA's own time, or from when that reply was first seen, so a feed that
  keeps repeating an old map runs out like a dead one.
- No request to NOAA is waited for longer than 45 seconds, and a reader's failed or hung request no longer
  stands in for the alert poller's own. The oval and the viewline are now one request and one kept value.
