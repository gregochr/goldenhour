/**
 * The mocked `userApi` and sub-region policy modules of the admin Users view suites. It imports nothing but Vitest, so
 * a `vi.mock` factory can load it without pulling in the modules being mocked.
 */
import { vi } from 'vitest';

export const userApiMock = () => Object.fromEntries([
  'getUsers', 'createUser', 'resetUserPassword', 'updateUserEmail', 'updateUserRole', 'updateUserEnabled',
  'optOutUserMarketing', 'deleteUser', 'resendVerification', 'getUserSubRegions', 'saveUserSubRegions',
  'clearUserSubRegionLock',
].map((name) => [name, vi.fn()]));

export const policyApiMock = () => ({ getSubRegionPolicy: vi.fn(), saveSubRegionPolicy: vi.fn() });

/** The HTTP client, for the suite that drives the real `userApi`. */
export const apiClientMock = () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } });
