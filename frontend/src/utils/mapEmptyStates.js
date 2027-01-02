/** `MapView`'s empty-state flags: which sentence, if any, the tab shows for a window with nothing to draw. */
import { NIGHT_RETRY_LINE } from './mapCallout.js';
import { EVENT_KIND, HIGH_WATER } from './mapEvents.js';
import { weatherStoodOf } from './mapStandDown.js';
import { isWildlifeOnly } from './locationTypes.js';
import { STOOD_DOWN_UNSCORED_LINE, STOOD_DOWN_SOME_UNRATED_LINE } from './mapViewConstants.js';

function unscoredStates({
  shaped, heat, windowUnscored, fillerHasRatings, eventType, isAstroMode, activeMapEvent, ratingRetrying,
  standGround,
}) {
  /**
   * Whether the "This event is not scored yet" line is drawn — {@code windowUnscored} plus the
   * camera-vs-forecast distinction that flag deliberately no longer makes on its own.
   *
   * <p>The line answers "the forecast rated nothing here". It is withheld in exactly one state: a
   * SOLAR window the EV list has no row for at all, where `WindowControl` already says "No forecast
   * window" and this would be a second voice on the same point (pinned by its own test). A D-13
   * filler row is NOT that state — a row does match, so this surface has to speak, which is the bug
   * this whole derivation exists to fix.
   *
   * <p>⚠️ ASTRO is exempt from the gate, and finding that out cost a test failure worth recording:
   * astro carries no EV row in a catalogue with no astro conditions, so {@code activeMapEvent} is
   * null there — but its {@code windowUnscored} is derived from {@code astroHeatPoints} directly,
   * which IS a statement about the forecast rather than the camera. Gating it would have silenced
   * the one mode whose message is always earned — once the night has answered, that is; see
   * {@code windowUnscored} for the loading case in which it is not.
   *
   * <p>⚠️ <b>Also withheld on a filler row that holds ratings</b> ({@code fillerHasRatings}, plan-card-
   * verdict-honesty H3): the line says the forecast rated nothing, which is false beside chips
   * drawing real stars. The colour key does NOT follow — it stays down on that row because it
   * describes the painted field, and none is painted ({@code windowUnscored} is still true).
   */
  // The daylight High-water row paints no field and states no score, so "not scored yet" would be a false
  // claim about a window that is not scored by design (`windowUnscored` stays true: no colour key either).
  // A reader with NO picks (a shaped body, zero allowed places) has nothing the forecast "failed to
  // score": every place is theirs to choose, and the legend says so — "not scored yet" would be false.
  const noPicks = shaped && heat?.allowedCount === 0;
  const unscoredLineShown = windowUnscored && !fillerHasRatings && eventType !== HIGH_WATER && !noPicks
    && (isAstroMode || activeMapEvent != null);

  /**
   * What that line says: {@code NIGHT_RETRY_LINE} while the night on screen's own request has failed
   * and is being asked again with no answer in hand ({@link ratingRetrying} — astro in practice,
   * since an aurora night is not retried the way an astro night's rating is, though both now paint the field), otherwise that the event is not scored. "Not scored"
   * is a claim about the forecast, which a failed request is no evidence for, and the callout beside
   * this says the same failure in the same words. Both of `MapView`'s render sites read it.
   */
  // A window every place of which stood down is not "unscored": the pipeline looked and ruled it out
  // (big-seas plan F3), and its ground is painted at 1 star (stood-down-is-poor-plan.md).
  // The wording is chosen from the UNNARROWED weather-stood list, so the dark-sky toggle or a door's
  // lens cannot turn it back into "not scored yet"; a tide-only window keeps the old wording.
  let unscoredLineText = 'This event is not scored yet';
  if (ratingRetrying) {
    unscoredLineText = NIGHT_RETRY_LINE;
  } else if (weatherStoodOf(standGround.entry?.stood).length > 0) {
    unscoredLineText = (standGround.entry.unrated?.length ?? 0) > 0
      ? STOOD_DOWN_SOME_UNRATED_LINE : STOOD_DOWN_UNSCORED_LINE;
  }

  /**
   * "No forecast to show." — the Map tab's own empty state, in the Plan screen's exact words
   * (`WindowFirstShell`'s `window-first-pane-empty`). One vocabulary across both tabs.
   *
   * <p><b>Why the tab needs it at all.</b> With no EV row for the window on screen there is nothing
   * to draw: no field, no chips, no pins, no colour key, and — since #803 — no ratings either.
   * Until now the only thing accounting for that was the window pill reading "No forecast", and in
   * the state where the EV list is EMPTY there is not even a pill, because {@code WindowControl}
   * returns null outright rather than render a control with nothing behind it. So on the day
   * nothing has been forecast, the tab said nothing whatsoever.
   *
   * <p>⚠️ <b>It supersedes the "second voice" reasoning rather than ignoring it.</b>
   * {@code unscoredLineShown}'s own note argues this surface should stay quiet when the pill
   * already speaks — and that was right when the same screen still had pins on it, so the pill only
   * had to explain a missing FIELD. It now has to explain an empty map. The two lines stay mutually
   * exclusive (below), so a reader never gets both.
   *
   * <p>⚠️ <b>Not gated on {@code heatOffered}</b>, unlike {@code windowUnscored}: the ramp key's
   * reasoning does not transfer to a sentence that explains the absence rather than a gradient.
   *
   * <p>⚠️ <b>Mutually exclusive with {@code unscoredLineShown}</b>, which is not belt-and-braces:
   * ASTRO is deliberately exempt from that line's row gate (a catalogue with no astro conditions
   * has no astro EV row, yet its unscored state is a real claim about the forecast), so without
   * this clause astro mode would print both sentences at once.
   *
   */
  const noForecastLineShown = activeMapEvent == null && !unscoredLineShown;

  return {
    noPicks, unscoredLineShown, unscoredLineText, noForecastLineShown,
  };
}

/** The "not scored" and "No forecast to show." lines of the window on screen. */
export function buildUnscoredStates({ nightFacts = {}, windowUnscored, ...args }) {
  // A night not scored, or with no night at all, says so in the Night view's own note, not here.
  const states = unscoredStates({ ...args, windowUnscored: windowUnscored && !nightFacts.hidden });
  return { ...states, noForecastLineShown: states.noForecastLineShown && !nightFacts.empty };
}

/** The states of a forecast that holds wildlife hides and no sunrise or sunset. */
export function buildHidesOnlyStates({
  mapEvents, selectedLoc, locations,
}) {
  /**
   * A forecast of wildlife hides ALONE: the EV list is empty (no sunrise or sunset row exists, so
   * `buildMapEvents` drew no window and there is no `activeMapEvent`), yet at least one hide carries
   * hourly comfort rows. Two consequences, both only in that state and never for a roster with a
   * single event:
   * <ul>
   *   <li>{@code hideDayCard} — a SELECTED pure-wildlife hide still gets its callout, in day mode
   *       (`MapCallout`'s `dayMode`): the card that is mounted behind `activeMapEvent` everywhere
   *       else, which left the tab open onto a dead end where a hide could be picked and nothing
   *       came of it. A sky location with no event still gets no card.</li>
   *   <li>{@code hidesOnlyForecast} — "No forecast to show." is false for those places, so the
   *       empty-state sentence says what is true instead.</li>
   * </ul>
   * Not a synthetic event: nothing here invents a window, a verdict or a sunset.
   */
  // "No SOLAR event", not "no event": a night row (a real alert's) must never evict a hide's comfort card.
  const noSolarEvent = !mapEvents.some((row) => row.kind === EVENT_KIND.SOLAR);
  const hideDayCard = noSolarEvent && selectedLoc != null
    && isWildlifeOnly(selectedLoc.locationType);
  const hidesOnlyForecast = noSolarEvent && locations.some((loc) => (
    isWildlifeOnly(loc.locationType)
    && Array.from(loc.forecastsByDate.values()).some((entry) => entry?.hourly?.length > 0)
  ));

  return {
    noSolarEvent, hideDayCard, hidesOnlyForecast,
  };
}
