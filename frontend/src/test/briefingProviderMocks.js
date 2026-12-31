/**
 * The module replacements the `WindowFirstBriefingProvider` suites share. Import this file FIRST, before the provider:
 * its `vi.mock` calls are registered when it runs, so the later imports see the mocks. A test sets the reader's role on
 * {@link auth}. A suite whose mock of one of these modules must differ does not import this file.
 */
import { vi } from 'vitest';

/** The reader the mocked `useAuth` reports. A plain object: vitest refuses to export a `vi.hoisted` value. */
export const auth = { role: 'LITE_USER' };

vi.mock('../api/briefingApi.js', () => ({ getDailyBriefing: vi.fn() }));
vi.mock('../api/travelDayApi.js', () => ({ fetchTravelDayRanges: vi.fn() }));
vi.mock('../api/briefingEvaluationApi.js', () => ({ getAllEvaluationScores: vi.fn() }));
vi.mock('../api/settingsApi.js', () => ({ getReach: vi.fn(), getSettings: vi.fn() }));
vi.mock('../api/regionApi.js', () => ({ fetchRegions: vi.fn(), fetchRegionDriveTimes: vi.fn() }));
vi.mock('../api/nightsApi.js', () => ({
  getNights: () => Promise.resolve({ nights: [], currentNightEndsAt: null }),
}));
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: auth.role }) }));
