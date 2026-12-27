# Plan: "Snow lying" and "Snow possible"

**Status: owner approved the idea 2026-12-27; one PR.** Evidence: `snow-star-check.md`. Snow already on the ground when the forecast is
made is still there more than nine times in ten on the hills; snow still to fall is about even odds there and worse on low ground.
Today both are called "Fresh snow".

## Rule

- A place **has snow now** when its modelled snow water at the last snow run is at or above `PointSnowpack.LYING_MM`.
- `snow_state` gains a nullable `snow_water_now_mm` (next free migration): the snowpack at the last whole hour at or before the run, same value
  on every row that run updates. For an event still ahead it is written **even when null**, so an old value never looks current. For an event that has
  already passed at the run it is **left alone**, so an afternoon melt or a late fall never rewrites this morning's badge. It plays no part in
  `Slot.isEmpty()`. A slot the run skips keeps its old row, which ages out after 36 h as now.
- Null means unknown and counts as "possible": the app never claims more than it knows.
- What makes a topic fire does not change: snow lying at the event, `SnowRows.isLying`.

| At the event | Has snow now | Topic | Name |
|---|---|---|---|
| Lying, misty sunrise | yes | `SNOW_MIST` | as today |
| Lying | yes | `SNOW_FRESH` | "Snow lying" |
| Lying, misty or not | no or unknown | `SNOW_POSSIBLE` (new) | "Snow possible" |

- A misty sunrise whose snow has not fallen is not `SNOW_MIST`; the separate MIST or FROST_MIST topic already covers its mist. So the standout badge is only
  given to dependable snow. `SNOW_POSSIBLE` follows `SNOW_FRESH`'s "only while that event is still ahead" rule.
- **Words never claim more than the last run knew.** Runs are at 06:30, 14:30 and 21:30 UTC, so snow that falls overnight is "possible" until 06:30.
- `SNOW_FRESH` glance: "fresh ~N cm" as now, else "on the ground" (never "Snow lying · lying"). Detail: "Snow on the ground, with fresh snow on top"
  from 1 cm, else "Snow on the ground". No "overnight" or "last 24 hours".
- `SNOW_POSSIBLE` glance: "~N cm forecast", else "forecast". Detail: "Snow in the forecast, which may still change". Description: snow still to
  fall often changes in the forecast, so check again nearer the time. Never says the ground is bare. Priority just below `SNOW_FRESH`.
- The 24 h snowfall figure ends at the event, so for a day after the UK civil today (`ForecastHorizon.today`) it is still a forecast.
  `SNOW_FRESH` then says "~N cm more forecast" and "Snow on the ground, with more in the forecast"; `SNOW_MIST` says "~N cm more forecast"
  with the "Snow lying with mist" detail, never "Fresh snow overnight". Below 1 cm nothing changes.
- `SNOW_MIST` keeps its words for today, including "lying" in its fact; the shared `snowFact` is split by topic.
- `SNOW_TOPS` still fires on forecast summit snow (summits were not measured), but its "White from valley floor to summit" variant also needs
  snow now at the place, so it cannot contradict "Snow possible". The day's topic lists every ringed place, so one place forecast to be
  lying without snow now drops it to the neutral "Tops white". No star, verdict or Best pick changes. No role gating change.

## After the release

Run Snow State once from Operations: every row's now value is null until then, so all snow reads as "possible".

## Where a new type must be registered

Backend: `HotTopicEventEnricher` (both `EVENT_BY_TYPE` and `EVENT_STAMPED_BY_DETECTOR`), `HotTopicGlanceDecorator` (both sets), `TopicRarity` (rank
13; 13 to 20 each move down one), `HotTopicSimulationService`.
Frontend: `topicPalette.js` (names), `palette.js` (dark and light), `windowFirstTopics.js`, `TopicIcon.jsx` (its own drawing, clearly related to the
snow one, and `TOPIC_ICON_TYPES`). Docs: `reference/conditions.md`, `reference/api-endpoints.md`, `snow-topics-truth-plan.md` (pointer), changelog.

The public guide's legend (`landing/guide/further-ahead.html`) changes in a separate PR after the app release, because the site is published
from `main` on its own.

## Tests that matter

Now = 3.0 mm and just under; null; mixed places on one event give two topics with disjoint places; misty with and without snow now; today's
passed sunrise; the writer overwriting a value with null; the job's "now" hour (whole hour, UTC); the migration; every type list; names and glances.
