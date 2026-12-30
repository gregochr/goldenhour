import { useMemo } from 'react';
import { stripScoreRows } from '../utils/liteBriefing.js';

/** Shared empty map, so the context default and the pre-fetch state are identity-stable. */
export const EMPTY_SCORES = new Map();

/**
 * The rating rows as this reader is served them, and the name-keyed map built from them.
 *
 * @param {Array} rawScoreRows the fetched rows, unstripped
 * @param {boolean} scoresLocked a Lite reader: the Pro fields are removed
 * @returns {{scoreRows: Array, evaluationScores: Map}}
 */
export default function useServedScores(rawScoreRows, scoresLocked) {
  // The score rows every published form derives from: rating, displayVerdict, triage and the light
  // times are kept, the three Pro fields are not. Identity kept when unlocked.
  const scoreRows = useMemo(
    () => (scoresLocked ? stripScoreRows(rawScoreRows) : rawScoreRows),
    [rawScoreRows, scoresLocked],
  );

  /**
   * Batch-scored ratings, keyed `regionName|date|targetType|locationName`.
   *
   * <p><b>Not for this arm's own rendering — for the map it hands off to.</b> P4c wires
   * `onShowOnMap` into the v2 arm for the first time, and everything downstream of that handoff
   * reads these scores: `MapView` decides which pins are even *visible* from the rating (a place with no rating is hidden
   * by default, and one the weather ruled out filters as Poor, and `forecast_evaluation` is
   * in practice a triage table — three quarters of its rows carry a null rating). Without them a
   * user clicking a tile that says "Worth it" gets an overlay with no prose over a map with almost
   * no pins.
   *
   * <p>So this is the one thing the "we only fetch the briefing and the travel days" rule gives up,
   * and it gives it up because this same change created the need. The key format is load-bearing:
   * `buildBriefingScoreIndex` splits on the last three `|` fields.
   *
   * <p><b>The raw rows are kept as well, and the two shapes are not redundant.</b> This map is
   * keyed by location NAME and drops every row whose region or name is missing — fine for the map
   * handoff, which looks a marker up by the name it is drawing. The heat join cannot use it: a name
   * is a display string an admin can edit, so the join is `locationId`-first with the name only as
   * a fallback (`heatSpots.js`), and the id is exactly what this key format discards. Keeping the
   * response rather than adding a second id-keyed index means one contract, one fetch, and no
   * chance of the two indexes disagreeing about which rows the response contained.
   *
   * <p>This is App's `briefingScores` and the heat-strip peek, built from the SERVED rows so the lift
   * to App/MapView/MapCallout can never carry a stripped field.
   */
  const evaluationScores = useMemo(() => {
    if (scoreRows.length === 0) return EMPTY_SCORES;
    const next = new Map();
    for (const v of scoreRows) {
      if (!v.regionName || !v.locationName) continue;
      next.set(`${v.regionName}|${v.date}|${v.targetType}|${v.locationName}`, {
        locationName: v.locationName,
        rating: v.rating,
        fierySkyPotential: v.fierySkyPotential,
        goldenHourPotential: v.goldenHourPotential,
        summary: v.summary,
        triageReason: v.triageReason,
        triageMessage: v.triageMessage,
      });
    }
    return next;
  }, [scoreRows]);

  return { scoreRows, evaluationScores };
}
