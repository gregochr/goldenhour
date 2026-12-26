import apiClient from './axiosClient.js';

/** How long a model save is waited for before the screen says it may still have been made. */
export const MODEL_SAVE_TIMEOUT_MS = 90_000;

/**
 * Fetch the Model Config data: the selectable models, the active model per run type, and the
 * measured cost of each tab (admin only).
 *
 * `costProfiles` is keyed by run type and is empty when the figures could not be computed;
 * `allowedByRunType` lists the models of a run type whose choice is narrower than `available`; a run
 * type missing from it (today BATCH_NEAR_TERM and BATCH_FAR_TERM) accepts every available model.
 * `gbpPerUsd` is absent when no job run has recorded an exchange rate.
 *
 * @returns {Promise<{
 *   available: Array<{name: string, version: string}>,
 *   configs: Object<string, string>,
 *   costProfiles: Object<string, {windowDays: number, runsPerDay: number, callsPerRun: number,
 *     measured: Object<string, {calls: number, usdPerCall: number, usdPerDay: number}>,
 *     estimates: Object<string, {calls: number, usdPerCall: number, usdPerDay: number}>}>,
 *   allowedByRunType: Object<string, string[]>,
 *   tokenRates: Object<string, {inputUsdPerMtok: number, outputUsdPerMtok: number}>,
 *   gbpPerUsd: (number|undefined)
 * }>} the Model Config payload
 */
export async function getAvailableModels() {
  try {
    const response = await apiClient.get('/api/models');
    return response.data;
  } catch (error) {
    console.error('Failed to fetch available models:', error);
    throw error;
  }
}

/**
 * Set the active evaluation model for a specific run type (admin only).
 *
 * @param {string} runType - a configurable run type (e.g. AURORA_EVALUATION, BATCH_NEAR_TERM)
 * @param {string} model - model name (HAIKU, HAIKU_55, HAIKU_55_T, SONNET, SONNET_55, SONNET_56, OPUS)
 * @returns {Promise<{runType: string, active: string}>} the updated config
 */
export async function setActiveModel(runType, model) {
  try {
    const response = await apiClient.put('/api/models/active', { runType, model }, { timeout: MODEL_SAVE_TIMEOUT_MS });
    return response.data;
  } catch (error) {
    console.error('Failed to set active model:', error);
    throw error;
  }
}
