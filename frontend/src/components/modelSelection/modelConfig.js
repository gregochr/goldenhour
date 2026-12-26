import { modelLabel } from '../../utils/modelLabels.js';

/** Which models each run type can use, how each is described and how its money is written. */

export const CONFIG_TABS = [
  { key: 'AURORA_EVALUATION', label: 'Aurora', tip: 'Claude model for scoring aurora photography conditions per location.' },
  { key: 'BATCH_NEAR_TERM', label: 'Batch Near-Term', tip: 'Claude model for T+0 and T+1 in the nightly cycle, and for every intraday, evening and JFDI request.', adminOnly: true },
  { key: 'BATCH_FAR_TERM', label: 'Batch Far-Term', tip: 'Claude model for nightly T+2 (settled or transitional) and T+3 (settled), plus forced headline contenders.', adminOnly: true },
  { key: 'BRIEFING_GLOSS', label: 'Briefing text', tip: 'Claude model for the region headline and detail written at each briefing build.', adminOnly: true },
  { key: 'ASK', label: 'Ask', tip: 'Claude model for typed Ask PhotoCast questions.', adminOnly: true },
  { key: 'ASK_READY', label: 'Ask ready answers', tip: 'Claude model for the ready answers precomputed after each forecast cycle.', adminOnly: true },
];

/** Returns true if the given tab key is a batch tab. */
export const isBatchTab = (key) => key === 'BATCH_NEAR_TERM' || key === 'BATCH_FAR_TERM';

/** Card details that are not money: the display name and a hand-written speed. */
const MODEL_INFO = {
  HAIKU: { name: modelLabel('HAIKU'), speed: 'Fast' },
  HAIKU_55: { name: modelLabel('HAIKU_55'), speed: 'Fast' },
  HAIKU_55_T: { name: modelLabel('HAIKU_55_T'), speed: 'Moderate' },
  SONNET: { name: modelLabel('SONNET'), speed: 'Moderate' },
  SONNET_55: { name: modelLabel('SONNET_55'), speed: 'Moderate' },
  SONNET_56: { name: modelLabel('SONNET_56'), speed: 'Moderate' },
  OPUS: { name: modelLabel('OPUS'), speed: 'Slower' },
};

const UNKNOWN_MODEL_DESCRIPTION = 'Newer model; no description yet.';
export const UNKNOWN = 'Unknown';

/**
 * The card details for a model. A model without a hand-written entry (a newly added platform model)
 * gets a generic card with its speed marked unknown, so the backend's model list shows up here
 * without a frontend edit. Prices are never held here: they come from the served cost data.
 *
 * @param {string} model - EvaluationModel enum name
 * @returns {{name: string, speed: string}} the card details
 */
export function modelInfoFor(model) {
  if (Object.prototype.hasOwnProperty.call(MODEL_INFO, model)) return MODEL_INFO[model];
  return { name: modelLabel(model), speed: UNKNOWN };
}

/** Tab-specific model card descriptions. */
export const TAB_DESCRIPTIONS = {
  AURORA_EVALUATION: 'Evaluates aurora visibility conditions per location based on Kp forecast, cloud cover, and light pollution rating',
  BRIEFING_GLOSS: 'Writes a short headline and detail for each region at each briefing build',
  ASK: 'Answers a typed question in plain English from the served forecasts, using a short loop of tool calls',
  ASK_READY: 'Writes the ready answers shown on the Map and the Plan matrix, precomputed after each forecast cycle',
};

/** The Ask tabs: their model choice is narrower than the platform list and they have no thinking switch. */
export const isAskTab = (key) => key === 'ASK' || key === 'ASK_READY';

/** Per-model descriptions for the batch tabs. */
const BATCH_MODEL_DESCRIPTIONS = {
  HAIKU: 'Fast, cost-efficient model.',
  SONNET: 'Strong reasoning at low cost with batch pricing and prompt caching applied.',
  HAIKU_55: 'Selectable newer Haiku for scheduled batch runs, about a tenth of Haiku 4.5\'s price per token (its tokeniser counts about 30% more tokens).',
  HAIKU_55_T: 'Haiku 5.5 with thinking on, at medium effort.',
  SONNET_55: 'Selectable newer Sonnet for scheduled batch runs. Costs about the same as Sonnet 4.6 because its tokeniser counts more input tokens.',
  SONNET_56: 'Selectable Sonnet 5.6 for scheduled batch runs, at the same price per token as Sonnet 5.5.',
  OPUS: 'The highest-priced model per token.',
};

/**
 * The batch tabs' description for a model, or the generic one for a model without an entry.
 *
 * @param {string} model - EvaluationModel enum name
 * @returns {string} the description
 */
export function batchDescriptionFor(model) {
  if (Object.prototype.hasOwnProperty.call(BATCH_MODEL_DESCRIPTIONS, model)) {
    return BATCH_MODEL_DESCRIPTIONS[model];
  }
  return UNKNOWN_MODEL_DESCRIPTION;
}

/**
 * Formats a USD amount in the served display currency: pounds when the backend sent the latest
 * exchange rate, dollars otherwise. Small amounts get more decimals.
 *
 * @param {number} usd - the amount in US dollars
 * @param {number|null} gbpPerUsd - the served GBP per USD rate, or null
 * @returns {string} the display text, e.g. "£0.031"
 */
export function formatMoney(usd, gbpPerUsd) {
  const value = gbpPerUsd ? usd * gbpPerUsd : usd;
  const symbol = gbpPerUsd ? '£' : '$';
  if (value >= 1) return `${symbol}${value.toFixed(2)}`;
  if (value >= 0.01) return `${symbol}${value.toFixed(3)}`;
  return `${symbol}${value.toFixed(4)}`;
}

/**
 * The cost figure for one model on one tab: the measured one when the model ran, else the estimate.
 *
 * @param {object|undefined} profile - the tab's served cost profile
 * @param {string} model - EvaluationModel enum name
 * @returns {{usdPerCall: number, usdPerDay: number, source: string}|null} the figure, or null
 */
export function costFor(profile, model) {
  if (!profile) return null;
  const measured = profile.measured?.[model];
  if (measured) return { ...measured, source: 'measured' };
  const estimate = profile.estimates?.[model];
  if (estimate) return { ...estimate, source: 'estimate' };
  return null;
}
