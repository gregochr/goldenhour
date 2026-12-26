/**
 * The per-test arrangement `AskMapLinkage` and `AskPeekChain` share. Import it after `askChainMocks.jsx`, which mocks
 * the network this stubs.
 */
import { vi } from 'vitest';
import { chain } from './askChainMocks.jsx';
import { NOW, readyResponse, settings } from './askFixtures.js';
import { withMeasuredLayout } from './measuredLayoutKit.js';
import { getAskSettings, getReady } from '../api/askApi.js';

export const chips = () => [...document.querySelectorAll('[data-testid="map-label-chip"]')];
export const pickChips = () => chips().filter((c) => c.dataset.ask === 'pick');

/**
 * Sets the phone knob, fixes `Date`, gives labels a measured size and answers the Ready and settings reads.
 *
 * @returns {function(): void} the teardown; pass it the suite's fake map
 */
export function arrangeChain({ isMobile }) {
  chain.isMobile = isMobile;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  const restoreLayout = withMeasuredLayout(90, 22);
  localStorage.clear();
  getReady.mockResolvedValue(readyResponse());
  getAskSettings.mockResolvedValue(settings());
  return (fakeMap) => {
    restoreLayout();
    chain.briefing = null;
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.clearAllMocks();
    fakeMap?.container.remove();
  };
}
