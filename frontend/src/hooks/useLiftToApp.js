import { useEffect } from 'react';

/**
 * The lift to `App`: the evaluation scores, fired when they change. Called by `WindowFirstShell` at the slot the effect
 * held inline (`shell-app-split-plan.md` W3).
 *
 * @param {object} lifted the value and its receiver
 * @param {*} lifted.evaluationScores the provider's scores
 * @param {?function} lifted.onEvaluationScoresChange App's receiver for the scores
 */
export default function useLiftToApp({ evaluationScores, onEvaluationScoresChange }) {
  // Lifted to App for the Map tab's doors. Without this a tile handed to the map lands on a map that
  // has filtered out every unrated pin - see the provider's note on why this arm fetches them at all.
  useEffect(() => {
    onEvaluationScoresChange?.(evaluationScores);
  }, [evaluationScores, onEvaluationScoresChange]);
}
