/** The heat strip's chunk fails to load: This week says so in its own place, and the rest of the screen stays. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import { registerAskShellLifecycle, renderAskShell } from './askShellHarness.jsx';
import { CHUNK_GONE, failureFor } from './lazyFailureKit.js';

vi.mock('../components/WindowFirstHeatStrip.jsx', () => { throw new Error(CHUNK_GONE); });
vi.mock('../api/almanacApi.js', () => ({ getAlmanac: vi.fn(() => new Promise(() => {})), ALMANAC_DAYS: 90 }));
vi.mock('../api/askApi.js', async (importOriginal) => ({
  ...(await importOriginal()), getReady: vi.fn(), ask: vi.fn(), getAskSettings: vi.fn(),
}));

registerAskShellLifecycle();
beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });

describe('a heat strip chunk that fails to load', () => {
  it('says so inside This week, with Reload, and keeps the rest of the screen', async () => {
    renderAskShell({ width: 1280 });

    const section = await screen.findByTestId('this-week');
    const failure = await within(section).findByRole('alert');
    expect(failure).toHaveTextContent(failureFor('this week\'s forecast'));
    expect(within(section).getByRole('button', { name: 'Reload' })).toBeInTheDocument();
    expect(within(section).queryByRole('button', { name: /^Close/ })).toBeNull();
    expect(screen.getByRole('heading', { name: 'This week' })).toBeInTheDocument();
    expect(screen.getByTestId('further-ahead-heading')).toBeInTheDocument();
    expect(screen.queryByTestId('plan-error')).toBeNull();
  });
});
