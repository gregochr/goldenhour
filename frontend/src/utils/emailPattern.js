/**
 * The shape an admin-typed email address must have: something, `@`, then a domain with a dot inside it. The domain
 * is read as one character, then anything but a dot, then the first dot: one way to match, so no backtracking.
 */
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@][^\s@.]*\.[^\s@]+$/;
