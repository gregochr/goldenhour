import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  cleanup, fireEvent, screen,
} from '@testing-library/react';
import { openMapView } from './shellMapDoor.js';
import { MAP_PANE, matrixCtx, renderAskShell } from './askShellHarness.jsx';
import { resetViewport } from './askViewport.js';
import { NOW } from './askFixtures.js';
import { fetchAreaDirectory, fetchAreaOutlook } from '../api/areasApi.js';

/**
 * A Find pick over the map view counts as a press on the map BEFORE the pane hears it (#2389). The order cannot be seen
 * from the screen, both updates landing in one commit, so the overtaking hook is stood in for and the calls recorded.
 */
const calls = vi.hoisted(() => []);
vi.mock('../hooks/useAskChoiceSuperseded.js', () => ({
  default: () => ({
    overtakenNonce: null, overtakenAnswerId: null, overtake: () => calls.push('overtake'),
  }),
}));
vi.mock('../api/askApi.js', async (original) => ({
  ...(await original()), getReady: vi.fn(), ask: vi.fn(), getAskSettings: vi.fn(),
}));
vi.mock('../api/areasApi.js', () => ({ fetchAreaDirectory: vi.fn(), fetchAreaOutlook: vi.fn() }));

const REGION = {
  id: 7, name: 'North York Moors & Coast', baseName: 'Whitby', baseLat: 54.48, baseLon: -0.61,
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  calls.length = 0;
  fetchAreaDirectory.mockResolvedValue([]);
  fetchAreaOutlook.mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  resetViewport();
});

describe('a Find pick over the map view', () => {
  it.each([
    ['a place', 'whitby', /Whitby/],
    ['a region', 'north york', /North York Moors/],
  ])('%s overtakes a waiting Ask pick before the pane is told', async (_what, query, option) => {
    renderAskShell({
      width: 1280,
      ctx: { ...matrixCtx(), regions: [REGION], origin: null, setOrigin: vi.fn() },
      props: { mapPane: MAP_PANE, onFindOnMap: () => calls.push('pane') },
    });
    await screen.findByTestId('wf-heat-strip');
    openMapView();
    fireEvent.click(screen.getByTestId('window-first-search'));
    fireEvent.change(await screen.findByTestId('plan-search-input'), { target: { value: query } });

    fireEvent.click(screen.getByRole('option', { name: option }));

    expect(calls).toEqual(['overtake', 'pane']);
  });
});
