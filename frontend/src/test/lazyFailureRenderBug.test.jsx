/** A bug inside a surface that did load is not a failed load: it still reaches the app's own boundary. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import PlanErrorBoundary from '../components/PlanErrorBoundary.jsx';
import { MAP_PANE, registerAskShellLifecycle, renderAskShell } from './askShellHarness.jsx';
import { pressFocused } from './lazyFailureKit.js';

vi.mock('../components/PlanSearch.jsx', () => ({ default: () => { throw new Error('render bug'); } }));
vi.mock('../api/almanacApi.js', () => ({ getAlmanac: vi.fn(() => new Promise(() => {})), ALMANAC_DAYS: 90 }));
vi.mock('../api/askApi.js', async (importOriginal) => ({
  ...(await importOriginal()), getReady: vi.fn(), ask: vi.fn(), getAskSettings: vi.fn(),
}));

registerAskShellLifecycle();

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });

describe('a render bug inside a lazy surface', () => {
  it('passes its chunk boundary and reaches the boundary around the screen', async () => {
    renderAskShell({ width: 1280, props: { mapPane: MAP_PANE }, wrapper: PlanErrorBoundary });
    await screen.findByTestId('window-first-shell');

    await pressFocused(screen.getByTestId('window-first-search'));

    expect(await screen.findByTestId('plan-error')).toBeInTheDocument();
    expect(screen.queryByTestId('chunk-error')).toBeNull();
  });
});
