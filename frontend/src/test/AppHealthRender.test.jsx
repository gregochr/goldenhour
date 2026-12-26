import './appApiMocks.js';
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, render, screen, fireEvent, waitFor,
} from '@testing-library/react';
import App from '../App.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import {
  emptyBriefingContext, noHomeSettings, seedAuth, stubAppData,
} from './appFixtures.js';
import { getSettings } from '../api/settingsApi.js';

/**
 * Health status off the app tree (performance-review-2026-10-plan.md P3c, finding F14). The real
 * `useHealthStatus` and `HealthStatusProvider` run; only the SSE transport is replaced, so the test
 * can push status events. The shell is a render-counting stub: it re-renders exactly when `AppInner`
 * does, so its count is `App`'s count.
 *
 * What is proven: a tick that changes only `checkedAt` re-renders the pill and not the app; a flip
 * to DOWN re-renders the app, shows the banner and passes `contentDisabled` to the shell.
 */

const shell = { renders: 0 };
vi.mock('../components/WindowFirstShell.jsx', () => ({
  default: ({ healthPill, contentDisabled }) => {
    shell.renders += 1;
    return (
      <div data-testid="shell-stub" data-content-disabled={String(Boolean(contentDisabled))}>
        {healthPill}
      </div>
    );
  },
}));

const streams = {};
vi.mock('../utils/createEventSource.js', () => ({
  default: (path, params, handlers) => {
    streams[path] = handlers;
    return () => {};
  },
}));

vi.mock('../components/MapView.jsx', () => ({
  default: () => <div data-testid="overlay-map-stub" />,
}));
vi.mock('../components/ManageView.jsx', () => ({
  default: () => <div data-testid="manage-stub" />,
}));

/** Pushes one status event down the health stream, as the backend does every ~30 s. */
const tick = (status = 'UP') => act(async () => {
  streams['/api/status/stream'].status({ status, degraded: [] });
});

describe('App — health status stays off the app tree', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    shell.renders = 0;
    Object.keys(streams).forEach((k) => delete streams[k]);
    stubAppData({ settings: noHomeSettings('ADMIN'), reach: { reach: [] } });
    seedAuth('ADMIN');
    vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue(emptyBriefingContext());
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  async function mountWithStream() {
    render(<App />);
    await screen.findByTestId('shell-stub');
    // The stream opens after first paint, so wait for the provider to subscribe.
    await waitFor(() => expect(streams['/api/status/stream']).toBeDefined());
  }

  it('a checkedAt-only tick re-renders the pill but not the app', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-08-14T12:00:00Z'));
      await mountWithStream();
      await tick();
      fireEvent.click(await screen.findByTestId('health-indicator'));
      const first = screen.getByTestId('health-checked-at').textContent;
      const rendersBefore = shell.renders;

      vi.setSystemTime(new Date('2026-08-14T12:00:30Z'));
      await tick();

      expect(screen.getByTestId('health-checked-at').textContent).not.toBe(first);
      expect(shell.renders).toBe(rendersBefore);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a flip to DOWN re-renders the app, shows the banner and disables the content', async () => {
    await mountWithStream();
    await tick();
    expect(screen.queryByTestId('backend-down-banner')).toBeNull();
    expect(screen.getByTestId('shell-stub')).toHaveAttribute('data-content-disabled', 'false');
    const rendersBefore = shell.renders;

    await tick('DOWN');

    expect(screen.getByTestId('backend-down-banner')).toBeInTheDocument();
    expect(screen.getByTestId('shell-stub')).toHaveAttribute('data-content-disabled', 'true');
    expect(shell.renders).toBeGreaterThan(rendersBefore);

    await tick('UP');
    expect(screen.queryByTestId('backend-down-banner')).toBeNull();
    expect(screen.getByTestId('shell-stub')).toHaveAttribute('data-content-disabled', 'false');
  });
});

describe('App — the health pill (the UP vX readout) is admin-only', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.keys(streams).forEach((k) => delete streams[k]);
    stubAppData({ settings: noHomeSettings('ADMIN'), reach: { reach: [] } });
    vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue(emptyBriefingContext());
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it.each([['ADMIN', true], ['PRO_USER', false], ['LITE_USER', false]])(
    'a %s reader gets the pill: %s',
    async (role, shown) => {
      getSettings.mockResolvedValue(noHomeSettings(role));
      seedAuth(role);
      render(<App />);
      await screen.findByTestId('shell-stub');
      if (shown) {
        await waitFor(() => expect(streams['/api/status/stream']).toBeDefined());
        await tick();
        expect(await screen.findByTestId('health-indicator')).toBeInTheDocument();
      } else {
        // Let the app settle (the stream opens after first paint), then there is still no pill.
        await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 50); }); });
        expect(screen.queryByTestId('health-indicator')).toBeNull();
      }
    },
  );
});

describe('App — the backend-down banner sits inside the inert banner block (shell-app-split-plan.md A2)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.keys(streams).forEach((k) => delete streams[k]);
    stubAppData({ settings: noHomeSettings('ADMIN'), reach: { reach: [] } });
    seedAuth('ADMIN');
    vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue(emptyBriefingContext());
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('renders the banner within app-banner-block, so the map view makes it inert with the rest', async () => {
    render(<App />);
    await screen.findByTestId('shell-stub');
    await waitFor(() => expect(streams['/api/status/stream']).toBeDefined());
    await tick('DOWN');

    expect(screen.getByTestId('backend-down-banner').closest('[data-testid="app-banner-block"]')).not.toBeNull();
  });
});

describe('App — the banner block\'s children keep their order (shell-app-split-plan.md A9 characterisation)', () => {

  beforeEach(() => {
    vi.clearAllMocks();
    stubAppData({ settings: noHomeSettings('ADMIN'), reach: { reach: [] } });
    Object.keys(streams).forEach((k) => delete streams[k]);
    seedAuth('ADMIN');
    vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue(emptyBriefingContext());
  });

  afterEach(async () => {
    const { setRewind } = await import('../utils/rewind.js');
    act(() => setRewind(null));
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('lists the rewind pill, then the banners box led by the backend-down notice, for an admin rewound with the backend down', async () => {
    const { setRewind } = await import('../utils/rewind.js');
    act(() => setRewind('2026-10-04T04:58:00Z'));
    render(<App />);
    await screen.findByTestId('shell-stub');
    await waitFor(() => expect(streams['/api/status/stream']).toBeDefined());
    await tick('DOWN');

    const order = Array.from(screen.getByTestId('app-banner-block').children)
      .map((child) => child.dataset.testid ?? child.className);

    expect(order).toEqual(['rewind-pill', 'wf-banners max-w-[calc(1080px+2rem)] mx-auto px-4 mt-4']);
    expect(screen.getByTestId('app-banner-block').children[1].firstElementChild)
      .toBe(screen.getByTestId('backend-down-banner'));
  });
});
