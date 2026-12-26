/** The waitlist entries and the Lite sub-region policy shared by the waitlist and policy card suites. */

export const FIRST = { id: 42, email: 'hello@kirstyfoto.co.uk', submittedAt: '2026-10-02T07:14:00', invitedAt: null, inviteExpiresAt: null };
export const SECOND = { id: 99, email: 'd.armstrong@example.com', submittedAt: '2026-10-09T20:40:00', invitedAt: null, inviteExpiresAt: null };
export const THIRD = { id: 7, email: 'peterlee.light@example.com', submittedAt: '2026-10-31T07:48:00', invitedAt: null, inviteExpiresAt: null };
export const INVITED = { ...FIRST, invitedAt: '2026-10-09T08:00:00', inviteExpiresAt: '2026-10-16T08:00:00' };

/** The saved policy the card loads: a limit of 3 with nobody over it. */
export const SAVED = {
  liteLimit: 3,
  maxLimit: 24,
  liteUsersOverLimit: 0,
  candidateLimit: 3,
  updatedAt: '2026-10-26T12:00:00',
  updatedBy: 'migration',
};
