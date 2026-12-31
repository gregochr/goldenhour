# PhotoCast: night navigation, Part A (server)

Against `main` @ 124aec50. Ship this before Part B. Design canvas: https://claude.ai/artifact/NU4QM663Gh632yTtt35rxi (boards 1, 2 and the Notes board's "Decided, 31 Dec").

No feature flags. Delete anything this replaces: code, tests, comments and docs. Every change ships with tests, docs and a changelog line. Part B carries the user guide and landing page.

## Why

Part B gives the map two rhythms: **Sun** (sunrise and sunset, every day) and **Night** (one view per night, tonight to the fourth night), each with its own arrows. Night needs four things the server doesn't give today:

1. dark-sky (astro) scores for four nights, not two;
2. a served best place per night, with a tie-break, because a clear moonless night gives many places Worth it;
3. a meteor shower's name on its topic;
4. a single served answer to "what is on this night?", so the client never composes it.

## A1. Score dark sky four nights ahead

`service/AstroConditionsRefreshJob.java` `nights()` returns `List.of(night, night.plusDays(1))`. Make it the night and the next three (four nights, matching This week's horizon).

- Every path that scores must agree: the afternoon cycle (`runForCycle` / `AstroConditionsService.evaluateAndPersistReusingCycle`), the evening cycle (`evaluateAndPersistEvening`), the fallback job and "Run now". Keep the class Javadoc's rules (never the running night before dawn; never write a night that is only partly covered).
- **Check the forecast range.** `coversWholeNight` needs the hourly array to reach the fourth night's dawn. Confirm the cycle's Open-Meteo batch fetches enough days; if it doesn't, extend it there, once, and record the extra call cost in the plan doc.
- `AstroCycleCoverage` and the scheduled job's SKIPPED check must look at all four nights.
- **Bug to check first:** the owner's 31 Dec recording shows no astro window for tomorrow night, though the job already scores it. Find out why before widening to four (the available-dates endpoint, `mapEvents` D-14, or the job), and fix it in this PR.
- Update the Javadoc, `docs/engineering/aurora-night-selection.md` where it describes astro nights, and the comment in `frontend/src/utils/mapEvents.js` (§6 O-22, "astro rows are written only by hand-started colour runs") if it's stale.

## A2. A served best place per night, darkest sky first

Today a night row's "best" is a client `Math.max` over served stars (`mapEvents.js`, plan §4.6 D-3), and a night has no header best (night-words N3). The owner has **reversed N3**: nights get the same header as sunrise and sunset (verdict, best place, confidence, List). The best place must be served, not composed on the client.

- For each astro night and each aurora night, serve `best: { locationId, name, rating }` alongside the night's results, from the same endpoints the map already reads (`AstroConditionsController`, `AuroraNightsController` / `AuroraForecastController`; pick whichever owns the night payload, and keep it in one place).
- **Tie-break among the top rating:** darkest sky first, by `LocationEntity.skyBrightnessSqm` (higher is darker), then `bortleClass` (lower is darker), then drive time from the reader's home when known, then name. Locations missing SQM sort after those with it.
- Apply the reader's drive lens the same way solar `bestReach` does (`card.bestReach`), so the Night header and the Sun header follow one rule. If that is a bigger change than it looks, serve the roster-wide best now and say so in the PR; don't compose it on the client.
- Delete the client `Math.max` licence for nights once Part B reads the served best (Part B does the client side; this part serves the field).
- Update `docs/engineering/night-words-plan.md`: N3 is reversed (owner, 31 Dec 2026), with the tie-break rule.

## A3. Name the meteor shower

`MeteorHotTopicStrategy.Shower` already has `name`. Serve it on the hot topic as `showerName` (e.g. "Quadrantids"), so the client can show "Quadrantids · ~80 at peak" without composing anything. Keep `glance` as it is. Add the field to `api-endpoints.md`. Test: Sunday 3 Jan 2027's topic carries "Quadrantids".

## A4. What is on each night

Serve, per night in the four-night horizon, the one event that names the night, so the client draws the Night switch label from it:

- `nightEvent: { kind: 'AURORA' | 'METEOR' | 'NLC', label, topicId }` or `null`.
- **Priority:** aurora, then meteors, then noctilucent cloud. One event at most.
- Aurora counts when that night has a stored aurora night (best ≥ 3, `AuroraForecastRunService.MIN_OFFERED_NIGHT_STARS`) or a live alert. Meteors count on a shower's peak night that fires a hot topic (the moon gate stays). NLC counts when its hot topic fires.
- **NLC is both** (owner decision): it stays a day topic on the sunset or sunrise it's near, and it also names the night. That double appearance is intended; don't dedupe it.
- Put it on the briefing or a small nights endpoint, whichever the client already fetches for This week; one place only.

## A5. Interests on the account

Add the reader's interests to the user settings the postcode already lives in:

- `nightSkyEvents` (boolean, default **true**) and `darkSkyNights` (boolean, default **false**). Sunrise and sunset are always on and not stored.
- A `interestsAsked` flag (or timestamp), so existing readers are asked **once**, on their next visit, in the same dismissable prompt as the postcode (`postcodePromptDue` / `suppressPostcodePrompt`). Dismissing counts as asked and keeps the defaults.
- Migration: existing users get the defaults and `interestsAsked = false`.
- Endpoints: the existing settings read and write. Tests for defaults, the write, and the asked flag.

## Tests

- Astro: four nights scored on the afternoon cycle, the evening cycle and the fallback; the running night skipped before dawn; a partial fourth night not written; SKIPPED only when all four are covered.
- Best: tie-break order (SQM, Bortle, drive, name); missing SQM last; lens applied; aurora and astro nights both served.
- Meteors: `showerName` present on peak nights; absent otherwise.
- `nightEvent`: priority with two events on one night; aurora by stored night and by live alert; NLC both a day topic and a night event.
- Settings: defaults, write, asked-once.

## Docs and changelog

- `night-words-plan.md` (N3 reversed, tie-break), `aurora-night-selection.md`, `api-endpoints.md` (`best`, `showerName`, `nightEvent`, interests), `DECISIONS.md` ("nights are scored four nights ahead; a night's best is the darkest of its top-rated places; one event names a night: aurora, then meteors, then noctilucent cloud").
- `changelog.d/<date>-night-server.md`:
  > "Dark-sky forecasts now cover the next four nights, and each night names its best place, choosing the darkest sky when several are equally good. Meteor showers are named."

## Not in this change

- Any screen. Part B.
- The aurora or astro scoring, prompts or thresholds.
