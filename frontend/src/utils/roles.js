/**
 * Whether a role has the Pro features: Pro or Admin. The backend's own gates are the enforcement; this is the one place
 * the client asks the question. A missing or unknown role is not Pro.
 *
 * @param {?string} role {@code 'ADMIN' | 'PRO_USER' | 'LITE_USER'}, or absent
 * @returns {boolean}
 */
export function isProRole(role) {
  return role === 'PRO_USER' || role === 'ADMIN';
}
