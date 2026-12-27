import apiClient from './axiosClient.js';
import { shareWhileOut } from './sharedWrites.js';

/**
 * Fetches all user accounts. Requires ADMIN role.
 *
 * @returns {Promise<Array<object>>} The list of user accounts.
 */
export async function getUsers() {
  const response = await apiClient.get('/api/users');
  return response.data;
}

/**
 * Creates a new user account. Requires ADMIN role.
 *
 * @param {object} user - New user payload.
 * @param {string} user.username - Desired username.
 * @param {string} user.password - Initial (temporary) password.
 * @param {string} user.email - Email address.
 * @param {string} user.role - Role (ADMIN, PRO_USER, or LITE_USER).
 * @returns {Promise<object>} The created user entity.
 */
export function createUser(user) {
  return shareWhileOut(`add:${JSON.stringify(user)}`, async () => (await apiClient.post('/api/users', user)).data);
}

/**
 * Resets the password for a user, generating a temporary password server-side.
 * Sets passwordChangeRequired so the user must change it on next login.
 * Requires ADMIN role.
 *
 * @param {number} userId - The user's primary key.
 * @returns {Promise<{temporaryPassword: string}>} The generated temporary password.
 */
export function resetUserPassword(userId) {
  return shareWhileOut(`reset:${userId}`, async () => (await apiClient.put(`/api/users/${userId}/reset-password`)).data);
}

/**
 * Updates a user's email address. Requires ADMIN role.
 *
 * @param {number} userId - The user's primary key.
 * @param {string} email - The new email address.
 * @returns {Promise<{message: string}>} Confirmation message.
 */
export async function updateUserEmail(userId, email) {
  const response = await apiClient.put(`/api/users/${userId}/email`, { email });
  return response.data;
}

/**
 * Updates a user's role. Requires ADMIN role.
 *
 * @param {number} userId - The user's primary key.
 * @param {string} role - The new role (ADMIN, PRO_USER, or LITE_USER).
 * @returns {Promise<{message: string}>} Confirmation message.
 */
export async function updateUserRole(userId, role) {
  const response = await apiClient.put(`/api/users/${userId}/role`, { role });
  return response.data;
}

/**
 * Enables or disables a user account. Requires ADMIN role.
 *
 * @param {number} userId - The user's primary key.
 * @param {boolean} enabled - Whether the user should be enabled.
 * @returns {Promise<{message: string}>} Confirmation message.
 */
export function updateUserEnabled(userId, enabled) {
  return shareWhileOut(
    `enabled:${userId}:${enabled}`,
    async () => (await apiClient.put(`/api/users/${userId}/enabled`, { enabled })).data,
  );
}

/**
 * Withdraws a user's marketing-email consent. Requires ADMIN role. Takes no body and can only ever
 * turn marketing off: opting in is the user's own act.
 *
 * @param {number} userId - The user's primary key.
 * @returns {Promise<{marketingEmailOptIn: boolean}>} The new consent (always false).
 */
export function optOutUserMarketing(userId) {
  return shareWhileOut(
    `optOut:${userId}`,
    async () => (await apiClient.put(`/api/users/${userId}/marketing-opt-out`)).data,
  );
}

/**
 * Permanently deletes a user account. Requires ADMIN role.
 *
 * @param {number} userId - The user's primary key.
 * @returns {Promise<{message: string}>} Confirmation message.
 */
export function deleteUser(userId) {
  return shareWhileOut(`delete:${userId}`, async () => (await apiClient.delete(`/api/users/${userId}`)).data);
}

/**
 * Resends a verification email for a pending user. Requires ADMIN role.
 *
 * @param {number} userId - The user's primary key.
 * @returns {Promise<{message: string}>} Confirmation message.
 */
export async function resendVerification(userId) {
  const response = await apiClient.post(`/api/users/${userId}/resend-verification`);
  return response.data;
}

/**
 * Reads one reader's sub-region picks and standing for the admin: the picks (a Pro reader's are the ones kept
 * from Lite), the status and dates, the limit, whether enforcement is on, and the options the picker needs.
 * Requires ADMIN role.
 *
 * @param {number} userId - The user's primary key.
 * @returns {Promise<import('./subRegionApi.js').SubRegionState>} The reader's state.
 */
export async function getUserSubRegions(userId) {
  const response = await apiClient.get(`/api/users/${userId}/sub-regions`);
  return response.data;
}

/**
 * Sets a reader's sub-region picks, skipping the change rule and clearing their lock. An empty list clears the
 * picks. Requires ADMIN role.
 *
 * @param {number} userId - The user's primary key.
 * @param {number[]} areaIds - The sub-region ids to hold.
 * @returns {Promise<import('./subRegionApi.js').SubRegionState>} The new state.
 */
export async function saveUserSubRegions(userId, areaIds) {
  const response = await apiClient.put(`/api/users/${userId}/sub-regions`, { areaIds });
  return response.data;
}

/**
 * Lifts a reader's sub-region lock so their next change is allowed. Requires ADMIN role.
 *
 * @param {number} userId - The user's primary key.
 * @returns {Promise<void>}
 */
export function clearUserSubRegionLock(userId) {
  return shareWhileOut(`lock:${userId}`, async () => {
    await apiClient.delete(`/api/users/${userId}/sub-regions/lock`);
  });
}
