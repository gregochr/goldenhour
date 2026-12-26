/**
 * The network modules, aurora hooks and two small components that a suite mounting `MapView` keeps quiet, mocked once.
 * Import it before anything else in a suite.
 *
 * <p>⚠️ A `vi.mock` here runs after the importing suite's own, so it REPLACES a suite's mock of the same module. A
 * suite that needs a different answer sets one of the {@link quiet} knobs (or the mocked function's value) instead.
 */
import { vi } from 'vitest';

const kit = vi.hoisted(() => ({
  quiet: {
    auroraStatus: () => ({ status: null }),
    auroraViewline: () => ({ viewline: null }),
    viewlineOverlay: () => null,
  },
}));

/** What the two aurora hooks answer and the viewline overlay draws; assign a function to change one. */
export const quiet = kit.quiet;

vi.mock('../hooks/useAuroraStatus.js', () => ({ useAuroraStatus: () => kit.quiet.auroraStatus() }));
vi.mock('../hooks/useAuroraViewline.js', () => ({ useAuroraViewline: () => kit.quiet.auroraViewline() }));
vi.mock('../api/auroraApi.js', () => ({
  getAuroraNights: vi.fn().mockResolvedValue({ nights: [], currentNightEndsAt: null }),
  getAuroraLocations: vi.fn().mockResolvedValue([]),
  getAuroraForecastResults: vi.fn().mockResolvedValue([]),
  getAuroraForecastAvailableDates: vi.fn().mockResolvedValue([]),
}));
vi.mock('../api/settingsApi.js', () => ({}));
vi.mock('../api/astroApi.js', () => ({
  getAstroConditions: vi.fn().mockResolvedValue([]),
  getAstroAvailableDates: vi.fn().mockResolvedValue([]),
}));
vi.mock('../api/travelDayApi.js', () => ({ fetchTravelDayRanges: vi.fn().mockResolvedValue([]) }));
vi.mock('../components/InfoTip.jsx', () => ({ default: () => null }));
vi.mock('../components/AuroraViewlineOverlay.jsx', () => ({ default: (props) => kit.quiet.viewlineOverlay(props) }));
