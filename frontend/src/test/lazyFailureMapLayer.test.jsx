import { installGlanceHooks } from './mapViewGlanceHarness.jsx';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import { CHUNK_GONE, failureFor } from './lazyFailureKit.js';

const { renderMap } = installGlanceHooks();
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.doMock('../components/MapHeatLayer.jsx', () => { throw new Error(CHUNK_GONE); });
});

describe('one map layer chunk failing to load', () => {
  it('names only the part that is missing', async () => {
    await renderMap();

    const note = await screen.findByTestId('map-layer-note');
    expect(within(note).getByRole('alert')).toHaveTextContent(failureFor('the forecast colours'));
    expect(within(note).queryByText(/the place labels/)).toBeNull();
    expect(within(note).getByRole('button', { name: 'Reload' })).toBeInTheDocument();
  });
});
