/**
 * What a Lite reader's page may not hold, removed from the briefing and the score rows before anything is
 * derived from them. Every function here returns a copy and leaves what it was given alone.
 */

const SCORE_ROW_PRO_FIELDS = ['fierySkyPotential', 'goldenHourPotential', 'summary'];
const SLOT_PRO_FIELDS = ['fierySkyPotential', 'goldenHourPotential', 'claudeSummary', 'claudeHeadline'];

/** A copy of {@code obj} without the named keys. */
function without(obj, keys) {
  const copy = { ...obj };
  for (const k of keys) delete copy[k];
  return copy;
}

/**
 * The score rows a Lite reader is served: rating, verdict, triage and light times kept, the Red Sky /
 * Golden Hour potentials and the written why removed (pro-features-gate-plan.md §5.1).
 */
export function stripScoreRows(rows) {
  return rows.map((row) => without(row, SCORE_ROW_PRO_FIELDS));
}

/** Slots without the Pro fields. */
function stripSlots(slots) {
  return slots.map((slot) => without(slot, SLOT_PRO_FIELDS));
}

/**
 * The briefing a Lite reader draws from: every slot loses the potentials and the per-location prose.
 * Region prose, ratings and verdicts are untouched. A null briefing stays null.
 */
export function stripBriefingScores(briefing) {
  if (!briefing || !Array.isArray(briefing.days)) return briefing;
  return {
    ...briefing,
    days: briefing.days.map((day) => ({
      ...day,
      ...(Array.isArray(day.eventSummaries) && {
        eventSummaries: day.eventSummaries.map((ev) => ({
          ...ev,
          ...(Array.isArray(ev.regions) && {
            regions: ev.regions.map((region) => ({
              ...region,
              ...(Array.isArray(region.slots) && { slots: stripSlots(region.slots) }),
            })),
          }),
          ...(Array.isArray(ev.unregioned) && { unregioned: stripSlots(ev.unregioned) }),
        })),
      }),
    })),
  };
}

const TIDE_BADGE_TYPES = new Set(['SPRING_TIDE', 'KING_TIDE']);

/**
 * Removes, for a Lite reader, the structured fields that relate the tide to the light
 * (docs/engineering/tide-light-pro-plan.md F1): each window's {@code tide.nearestOffset} (and the
 * strip's {@code lightAlignment}, {@code nearestHeight} and {@code eventTime}), the
 * {@code detail} and {@code eventTime} of its spring/king window badges, and big seas'
 * {@code alignedEvent}/{@code gapMinutes}/{@code gapSide} and {@code structures[].aligned}. Each window's
 * {@code pick} (a best bet, Pro) goes too. Only whole fields go; no prose is edited. Defence in depth ahead
 * of the server strip (B1), and it scrubs a pre-B1 body still held in the Lite SWR entry.
 */
export function stripTideLightAndPicks(briefing) {
  if (!briefing) return briefing;
  const stripWindow = (win) => {
    if (!win) return win;
    return {
      ...win,
      ...(win.pick && { pick: null }),
      ...(win.tide && { tide: { ...win.tide, nearestOffset: null, lightAlignment: null, nearestHeight: null, eventTime: null } }),
      ...(Array.isArray(win.badges) && {
        badges: win.badges.map((b) => (TIDE_BADGE_TYPES.has(b?.type)
          ? { ...b, detail: null, eventTime: null }
          : b)),
      }),
    };
  };
  return {
    ...briefing,
    ...(Array.isArray(briefing.days) && {
      days: briefing.days.map((day) => ({
        ...day,
        ...(Array.isArray(day.eventSummaries) && {
          eventSummaries: day.eventSummaries.map((ev) => (
            ev?.window ? { ...ev, window: stripWindow(ev.window) } : ev)),
        }),
      })),
    }),
    ...(Array.isArray(briefing.bigSeas) && {
      bigSeas: briefing.bigSeas.map((d) => ({
        ...d,
        alignedEvent: null,
        gapMinutes: null,
        gapSide: null,
        ...(Array.isArray(d.structures) && {
          structures: d.structures.map((st) => ({ ...st, aligned: false })),
        }),
      })),
    }),
  };
}
