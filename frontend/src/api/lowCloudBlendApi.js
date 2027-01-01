import apiClient from './axiosClient.js';

/** How long a save is waited for before the screen says it may still have been made. */
export const LOW_CLOUD_BLEND_SAVE_TIMEOUT_MS = 90_000;

/** How long a read is waited for: the boxes are held while one is out. */
export const LOW_CLOUD_BLEND_READ_TIMEOUT_MS = 30_000;

const PATH = '/api/models/low-cloud-blend';

/**
 * The low-cloud blend settings (admin only).
 *
 * @returns {Promise<{near: {setting: string, changedAt: (string|null), changedBy: (string|null)},
 *   further: {setting: string, changedAt: (string|null), changedBy: (string|null)},
 *   firstRatingChangeAt: (string|null)}>} both scopes, and when ratings were first changed
 */
export async function getLowCloudBlend() {
  const response = await apiClient.get(PATH, { timeout: LOW_CLOUD_BLEND_READ_TIMEOUT_MS });
  return response.data;
}

/**
 * Saves one scope's setting (admin only).
 *
 * @param {string} scope - NEAR or FURTHER
 * @param {string} setting - OFF, RECORD, RESCUE, TWO_DAYS or TWO_AND_THREE_DAYS
 * @returns {Promise<object>} the settings after the save, shaped as {@link getLowCloudBlend}'s
 */
export async function setLowCloudBlend(scope, setting) {
  const response = await apiClient.put(PATH, { scope, setting }, { timeout: LOW_CLOUD_BLEND_SAVE_TIMEOUT_MS });
  return response.data;
}
