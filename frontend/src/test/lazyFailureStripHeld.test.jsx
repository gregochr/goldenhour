/** A heat strip that will never draw must not leave the screen below it held back (`useThisWeekDrawn`). */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { renderShellWithCtx } from './renderShellWithCtx.jsx';
import { CHUNK_GONE, failureFor } from './lazyFailureKit.js';

vi.mock('../api/settingsApi.js', () => ({ markComingUpSeen: vi.fn() }));
vi.mock('../components/WindowFirstHeatStrip.jsx', () => { throw new Error(CHUNK_GONE); });

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });

describe('This week when the heat strip\'s chunk fails with cards to draw', () => {
  it('releases the space below and shows Further ahead at once', async () => {
    await renderShellWithCtx({
      loading: false, heatStripCards: [{ key: 'k' }], paneItems: [{ key: 'k' }], heatSpots: [{ id: 1 }],
    });

    expect(await screen.findByText(failureFor('this week\'s forecast'))).toBeInTheDocument();
    expect(screen.queryByTestId('draw-reserve')).toBeNull();
    expect(screen.getByTestId('further-ahead')).toBeVisible();
    expect(screen.queryByText('Loading the forecast…')).toBeNull();
  });
});
