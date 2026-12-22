/**
 * Display labels for the backend's EvaluationModel enum names.
 *
 * The one place in the frontend where a model name becomes words. The backend's EvaluationModel enum
 * holds the same labels, and `test/evaluationModelMirror.test.js` fails when the two differ or a new
 * constant has no entry here. This stays a static table, never a network read: the labels must render
 * even when the models endpoint has not answered (a job-run row, a popup footer). Extended-thinking
 * variants keep the "(ET)" wording the since-deleted briefing comparison screen used.
 */
const MODEL_LABELS = {
  HAIKU: 'Haiku 4.5',
  HAIKU_55: 'Haiku 5.5',
  HAIKU_55_T: 'Haiku 5.5 (thinking)',
  SONNET: 'Sonnet 4.6',
  SONNET_ET: 'Sonnet 4.6 (ET)',
  SONNET_55: 'Sonnet 5.5',
  SONNET_56: 'Sonnet 5.6',
  OPUS: 'Opus',
  OPUS_ET: 'Opus (ET)',
};

/**
 * Maps an EvaluationModel enum name to its display label.
 *
 * @param {string|null|undefined} model - enum name such as `SONNET_55`
 * @returns {string} the label, or the raw name for an unknown model, or '' for none
 */
export function modelLabel(model) {
  if (!model) return '';
  return Object.prototype.hasOwnProperty.call(MODEL_LABELS, model) ? MODEL_LABELS[model] : model;
}
