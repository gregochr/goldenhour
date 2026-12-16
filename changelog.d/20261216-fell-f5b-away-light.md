### Feature — Today's light at an away origin (Fell F5b)

- `GET /api/user/settings/light` takes an optional `origin` region id, the same one the reach-verdicts call takes. With it the times are for the region base's coordinates and the labels name the base; an unknown or disabled region is 404. `getTodaysLight(originRegionId)` and `useTodaysLight(settingsVersion, originRegionId)` follow it, dropping a stale answer for a previous origin. Nothing in the shell passes an origin yet.
