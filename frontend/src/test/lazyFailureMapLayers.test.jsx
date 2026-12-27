/** The map's heat and label chunks fail to load: the map stays, with a note over it naming what is missing. */
import { installGlanceHooks } from './mapViewGlanceHarness.jsx';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { CHUNK_GONE, failureFor } from './lazyFailureKit.js';

const { renderMap } = installGlanceHooks();
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  // `doMock`, not `mock`: the harness's own mocks of these two are registered on import, and `MapView` is imported
  // on the first render, after this.
  vi.doMock('../components/MapHeatLayer.jsx', () => { throw new Error(CHUNK_GONE); });
  vi.doMock('../components/map/MapLabels.jsx', () => { throw new Error(CHUNK_GONE); });
});

describe('a map layer chunk that fails to load', () => {
  it('keeps the map and says which part is missing, over it and outside Leaflet', async () => {
    await renderMap();

    const notes = screen.getByTestId('map-layer-notes');
    await waitFor(() => expect(within(notes).getAllByRole('alert')).toHaveLength(2));
    expect(within(notes).getByText(failureFor('the forecast colours'))).toBeInTheDocument();
    expect(within(notes).getByText(failureFor('the place labels'))).toBeInTheDocument();
    expect(within(notes).getAllByRole('button', { name: 'Reload' })).toHaveLength(2);
    expect(screen.getByTestId('map-container')).toContainElement(notes);
    expect(screen.queryByTestId('plan-error')).toBeNull();
  });
});
