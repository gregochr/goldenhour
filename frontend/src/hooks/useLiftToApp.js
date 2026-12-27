import { useEffect } from 'react';

/**
 * The two lifts to `App`: the evaluation scores and the seasonal features, each fired when its value changes. Called by
 * `WindowFirstShell` at the slot the two effects held inline, in the same order (`shell-app-split-plan.md` W3).
 *
 * @param {object} lifted the values and their receivers
 * @param {*} lifted.evaluationScores the provider's scores
 * @param {?function} lifted.onEvaluationScoresChange App's receiver for the scores
 * @param {?Array} lifted.seasonalFeatures `briefing?.seasonalFeatures`, the field itself rather than the briefing
 * @param {?function} lifted.onSeasonalFeaturesChange App's receiver for the features
 */
export default function useLiftToApp({
  evaluationScores, onEvaluationScoresChange, seasonalFeatures, onSeasonalFeaturesChange,
}) {
  // Lifted to App for the Map tab's doors. Without this a tile handed to the map lands on a map that
  // has filtered out every unrated pin - see the provider's note on why this arm fetches them at all.
  useEffect(() => {
    onEvaluationScoresChange?.(evaluationScores);
  }, [evaluationScores, onEvaluationScoresChange]);

  // The same lift for the seasonal features. `briefing?.seasonalFeatures` rather than `briefing`:
  // the provider replaces that object on every poll and every window focus, and depending on the
  // parent would re-fire this on each one.
  useEffect(() => {
    onSeasonalFeaturesChange?.(seasonalFeatures ?? []);
  }, [seasonalFeatures, onSeasonalFeaturesChange]);
}
