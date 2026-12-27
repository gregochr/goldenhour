import { installGlanceHooks } from './mapViewGlanceHarness.jsx';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { CHUNK_GONE, failureFor } from './lazyFailureKit.js';

const { renderMap } = installGlanceHooks();
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  // `doMock`, not `mock`: the harness's own mocks of these two are registered on import, and `MapView` is imported
  // on the first render, after this.
  vi.doMock('../components/MapHeatLayer.jsx', () => { throw new Error(CHUNK_GONE); });
  vi.doMock('../components/map/MapLabels.jsx', () => { throw new Error(CHUNK_GONE); });
});

const BOTH = failureFor('the forecast colours and the place labels');
const note = () => screen.queryByTestId('map-layer-note');

describe('both map layer chunks failing to load', () => {
  // One test: a dismissal lasts until the page is loaded again, which in a test file is until the file ends.
  it('says so once, over the map, and stays dismissed when the map is opened again', async () => {
    await renderMap();

    await waitFor(() => expect(within(note()).getByRole('alert')).toHaveTextContent(BOTH));
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Reload' })).toHaveLength(1);
    expect(screen.getByTestId('wf-map-chrome-bl')).toContainElement(note());
    expect(screen.queryByTestId('plan-error')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss map loading message' }));

    expect(note()).toBeNull();
    expect(screen.getByTestId('wf-map-pane')).toHaveFocus();

    cleanup();
    await renderMap();
    expect(screen.getByTestId('wf-map-pane')).toBeInTheDocument();
    expect(note()).toBeNull();
  });
});
