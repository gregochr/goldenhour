import React, { StrictMode, Suspense } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, waitFor } from '@testing-library/react';
import './manageViewMocks.js';
import {
  api, deferred, log, loadAt, pressTab, resetWorld, seen, setWidth, settle,
} from './manageViewStubs.jsx';
import ManageView from '../components/ManageView.jsx';

const LAYOUTS = ['phone', 'tablet', 'wide'];
const FAILING = { id: 1, enabled: true, consecutiveFailures: 3 };
const HEALTHY = { id: 2, enabled: true, consecutiveFailures: 0 };

const WAITLIST_PILL = 'ml-1.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 text-kicker font-semibold rounded-full bg-on/20 text-on';
const BADGES = {
  waitlist: {
    testid: 'waitlist-count-badge',
    markup: (n) => `<span class="${WAITLIST_PILL}" data-testid="waitlist-count-badge">${n}</span>`,
    label: 'Waitlist',
  },
  locations: {
    testid: 'locations-attention-badge',
    markup: (n) => `<span class="ml-1.5 text-meta font-semibold text-caution" data-testid="locations-attention-badge">${n}</span>`,
    label: 'Locations',
  },
  runs: {
    testid: 'runs-live-count',
    markup: (n) => `<span class="ml-1.5 text-meta font-semibold text-tide" data-testid="runs-live-count">${n}<span class="sr-only"> running</span></span>`,
    label: 'Runs',
  },
};

/** The answers that put {@code n} on each badge. */
function answers(n) {
  api.fetchRuns.mockResolvedValue({ runningCount: n });
  api.getWaitlist.mockResolvedValue(Array.from({ length: n }, (_, i) => ({ id: i })));
  api.fetchLocations.mockResolvedValue([...Array.from({ length: n }, () => FAILING), HEALTHY]);
}

/** A tab's words as the layout shows them; {@code tab}'s group must be on screen in the tablet bar. */
function tabWords(layout, tab) {
  if (layout === 'phone') {
    return document.querySelector(`option[value="${tab}"]`).textContent;
  }
  return screen.getByTestId(`manage-tab-${tab}`).textContent;
}

const WORDS = {
  runs: (n) => (n ? `Runs${n} running` : 'Runs'),
  locations: (n) => (n ? `Locations${n}` : 'Locations'),
  waitlist: (n) => (n ? `Waitlist${n}` : 'Waitlist'),
};

/** Mounts on a tab of the group that owns the badge, so the tablet bar shows it. */
const HOME = { runs: 'scheduler', locations: 'regions', waitlist: 'users' };

beforeEach(() => resetWorld());
afterEach(() => vi.unstubAllGlobals());

describe.each(LAYOUTS)('ManageView shell on %s: the badges', (layout) => {
  beforeEach(() => resetWorld(layout));

  it.each(Object.keys(BADGES))('%s shows its number with exact words and markup', async (tab) => {
    answers(12);
    loadAt(`#manage/${HOME[tab]}`);
    render(<ManageView onComplete={vi.fn()} />);
    await settle();

    if (layout === 'phone') {
      expect(tabWords(layout, tab)).toBe(`${BADGES[tab].label} (12)`);
      expect(screen.queryByTestId(BADGES[tab].testid)).toBeNull();
    } else {
      expect(tabWords(layout, tab)).toBe(WORDS[tab](12));
      expect(screen.getByTestId(BADGES[tab].testid).outerHTML).toBe(BADGES[tab].markup(12));
      expect(screen.getByTestId(`manage-tab-${tab}`).lastChild).toBe(screen.getByTestId(BADGES[tab].testid));
    }
  });

  it.each(Object.keys(BADGES))('%s shows nothing at zero, while loading or after a failure', async (tab) => {
    const bare = () => {
      expect(tabWords(layout, tab)).toBe(BADGES[tab].label);
      expect(screen.queryByTestId(BADGES[tab].testid)).toBeNull();
    };
    loadAt(`#manage/${HOME[tab]}`);

    answers(0);
    const zero = render(<ManageView onComplete={vi.fn()} />);
    await settle();
    bare();
    zero.unmount();

    api.fetchRuns.mockReturnValue(new Promise(() => {}));
    api.getWaitlist.mockReturnValue(new Promise(() => {}));
    api.fetchLocations.mockReturnValue(new Promise(() => {}));
    const loading = render(<ManageView onComplete={vi.fn()} />);
    await settle();
    bare();
    loading.unmount();

    api.fetchRuns.mockRejectedValue(new Error('down'));
    api.getWaitlist.mockRejectedValue(new Error('down'));
    api.fetchLocations.mockRejectedValue(new Error('down'));
    render(<ManageView onComplete={vi.fn()} />);
    await settle();
    bare();
  });

  it.each(Object.keys(BADGES))('%s appears on a late answer', async (tab) => {
    const late = { runs: deferred(), waitlist: deferred(), locations: deferred() };
    api.fetchRuns.mockReturnValue(late.runs.promise);
    api.getWaitlist.mockReturnValue(late.waitlist.promise);
    api.fetchLocations.mockReturnValue(late.locations.promise);
    loadAt(`#manage/${HOME[tab]}`);
    render(<ManageView onComplete={vi.fn()} />);
    await settle();
    expect(tabWords(layout, tab)).toBe(BADGES[tab].label);

    await act(async () => {
      late.runs.resolve({ runningCount: 4 });
      late.waitlist.resolve([1, 2, 3, 4]);
      late.locations.resolve([FAILING, FAILING, FAILING, FAILING]);
    });
    expect(tabWords(layout, tab)).toBe(layout === 'phone' ? `${BADGES[tab].label} (4)` : WORDS[tab](4));
  });
});

describe('ManageView shell: the People group pill', () => {
  it('is drawn in the tablet bar only, whichever group stands', async () => {
    answers(5);
    render(<ManageView onComplete={vi.fn()} />);
    await settle();
    expect(screen.getByTestId('manage-group-people').lastChild.outerHTML).toBe(
      `<span class="${WAITLIST_PILL}" data-testid="waitlist-group-badge">5</span>`,
    );
    expect(screen.getByTestId('manage-group-people').textContent).toBe('People5');
    expect(screen.queryByTestId('waitlist-count-badge')).toBeNull();
    for (const id of ['manage-group-runs', 'manage-group-places', 'manage-group-testing']) {
      expect(screen.getByTestId(id).children).toHaveLength(0);
    }
    setWidth('wide');
    expect(screen.queryByTestId('waitlist-group-badge')).toBeNull();
    setWidth('phone');
    expect(screen.queryByTestId('waitlist-group-badge')).toBeNull();
  });
});

describe('ManageView shell: what moves a count', () => {
  beforeEach(() => resetWorld('wide'));

  it('the views\' own reports replace the counts, and the answers asked for before them do not', async () => {
    const late = { waitlist: deferred(), locations: deferred() };
    api.getWaitlist.mockReturnValue(late.waitlist.promise);
    api.fetchLocations.mockReturnValue(late.locations.promise);
    loadAt('#manage/users');
    render(<ManageView onComplete={vi.fn()} />);
    pressTab('wide', 'locations');
    act(() => seen.locations.props.onAttentionCountChange(7));
    pressTab('wide', 'waitlist');
    act(() => seen.waitlist.props.onCountChange(8));
    expect(tabWords('wide', 'locations')).toBe('Locations7');
    expect(tabWords('wide', 'waitlist')).toBe('Waitlist8');

    await act(async () => {
      late.waitlist.resolve([1]);
      late.locations.resolve([FAILING, FAILING]);
    });
    expect(tabWords('wide', 'locations')).toBe('Locations7');
    expect(tabWords('wide', 'waitlist')).toBe('Waitlist8');

    act(() => seen.waitlist.props.onCountChange(0));
    expect(tabWords('wide', 'waitlist')).toBe('Waitlist');
  });

  it('the Runs view report sets the live count, and a poll asked before it does not replace it', async () => {
    const late = deferred();
    api.fetchRuns.mockReturnValue(late.promise);
    loadAt('#manage/scheduler');
    render(<ManageView onComplete={vi.fn()} />);
    pressTab('wide', 'runs');
    act(() => seen.runs.props.onLiveCountChange(3));
    expect(tabWords('wide', 'runs')).toBe('Runs3 running');
    await act(async () => { late.resolve({ runningCount: 1 }); });
    expect(tabWords('wide', 'runs')).toBe('Runs3 running');
  });

  it('a later poll that finds nothing running clears the count', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    try {
      api.fetchRuns.mockResolvedValueOnce({ runningCount: 2 }).mockResolvedValue({ runningCount: 0 });
      loadAt('#manage/scheduler');
      render(<ManageView onComplete={vi.fn()} />);
      await settle();
      expect(tabWords('wide', 'runs')).toBe('Runs2 running');
      // Focus within the minute asks nothing again.
      await act(async () => { window.dispatchEvent(new Event('focus')); });
      expect(api.fetchRuns).toHaveBeenCalledTimes(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(tabWords('wide', 'runs')).toBe('Runs');
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['fails', () => Promise.reject(new Error('down')), 'Runs2 running'],
    ['has no body', () => Promise.resolve(undefined), 'Runs'],
  ])('a later minute poll that %s leaves the badge reading as it should', async (_name, answer, words) => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    try {
      api.fetchRuns.mockResolvedValueOnce({ runningCount: 2 }).mockImplementation(answer);
      loadAt('#manage/scheduler');
      render(<ManageView onComplete={vi.fn()} />);
      await settle();
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(api.fetchRuns).toHaveBeenCalledTimes(2);
      expect(tabWords('wide', 'runs')).toBe(words);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a failed waitlist read leaves the number the Waitlist view already reported', async () => {
    const late = deferred();
    api.getWaitlist.mockReturnValue(late.promise);
    loadAt('#manage/waitlist');
    render(<ManageView onComplete={vi.fn()} />);
    act(() => seen.waitlist.props.onCountChange(8));
    await act(async () => { late.reject(new Error('down')); });
    expect(tabWords('wide', 'waitlist')).toBe('Waitlist8');
  });

  it('polls every minute off the Runs tab, not on it, and asks for waitlist and locations once', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    try {
      loadAt('#manage/scheduler');
      render(<ManageView onComplete={vi.fn()} />);
      await settle();
      expect(api.fetchRuns).toHaveBeenCalledTimes(1);
      expect(api.fetchRuns).toHaveBeenLastCalledWith({ size: 1 });
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(api.fetchRuns).toHaveBeenCalledTimes(2);

      pressTab('wide', 'runs');
      await act(async () => { await vi.advanceTimersByTimeAsync(180_000); });
      expect(api.fetchRuns).toHaveBeenCalledTimes(2);

      pressTab('wide', 'tides');
      pressTab('wide', 'waitlist');
      pressTab('wide', 'regions');
      expect(api.fetchRuns).toHaveBeenCalledTimes(2);
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(api.fetchRuns).toHaveBeenCalledTimes(3);
      expect(api.getWaitlist).toHaveBeenCalledTimes(1);
      expect(api.fetchLocations).toHaveBeenCalledTimes(1);
      expect(api.getWaitlist).toHaveBeenLastCalledWith();
      expect(api.fetchLocations).toHaveBeenLastCalledWith();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['stops once a count is in hand', () => api.fetchRuns.mockResolvedValue({ runningCount: 1 }), 1],
    ['goes on until one is', () => api.fetchRuns.mockRejectedValue(new Error('down')), 3],
  ])('under a hidden pane, polling %s', async (_name, answer, calls) => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    try {
      answer();
      loadAt('#manage/scheduler');
      render(<div hidden><ManageView onComplete={vi.fn()} /></div>);
      await settle();
      await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
      expect(api.fetchRuns).toHaveBeenCalledTimes(calls);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('ManageView shell: requests and effects in order', () => {
  /** Records each request and each window or document listener, beside the media and mount lines. */
  function record() {
    const spies = [window, document].map((target) => {
      const real = target.addEventListener.bind(target);
      return vi.spyOn(target, 'addEventListener').mockImplementation((type, fn, options) => {
        if (['hashchange', 'visibilitychange', 'focus'].includes(type)) log.push(`listen:${type}`);
        real(type, fn, options);
      });
    });
    api.fetchRuns.mockImplementation(() => { log.push('get:runs'); return Promise.resolve({ runningCount: 0 }); });
    api.getWaitlist.mockImplementation(() => { log.push('get:waitlist'); return Promise.resolve([]); });
    api.fetchLocations.mockImplementation(() => { log.push('get:locations'); return Promise.resolve([]); });
    return () => spies.forEach((spy) => spy.mockRestore());
  }

  const AFTER_CHILDREN = [
    'media:(max-width: 639px), (orientation: portrait) and (max-width: 759px)',
    'media:(min-width: 1280px)',
    'get:runs',
    'listen:visibilitychange',
    'listen:focus',
    'get:waitlist',
    'get:locations',
    'listen:hashchange',
  ];

  it('runs the view\'s effects first, then the layouts, the poll, the two reads and the hash', async () => {
    loadAt('#manage/scheduler');
    const restore = record();
    render(<ManageView onComplete={vi.fn()} />);
    await settle();
    restore();
    expect(log).toEqual(['listen:hashchange', 'mount:scheduler', ...AFTER_CHILDREN]);
  });

  it.each([
    ['runs', ['get:waitlist', 'get:locations']],
    ['locations', ['get:runs', 'get:waitlist']],
    ['waitlist', ['get:runs', 'get:waitlist', 'get:locations']],
  ])('landing on %s asks %j', async (tab, requests) => {
    loadAt(`#manage/${tab}`);
    const restore = record();
    render(<ManageView onComplete={vi.fn()} />);
    await settle();
    restore();
    expect(log.filter((line) => line.startsWith('get:'))).toEqual(requests);
  });

  it('StrictMode asks twice over and leaves one listener of each', async () => {
    loadAt('#manage/scheduler');
    const added = vi.spyOn(window, 'addEventListener');
    const removed = vi.spyOn(window, 'removeEventListener');
    const view = render(<StrictMode><ManageView onComplete={vi.fn()} /></StrictMode>);
    await settle();
    expect(api.fetchRuns).toHaveBeenCalledTimes(2);
    expect(api.getWaitlist).toHaveBeenCalledTimes(2);
    expect(api.fetchLocations).toHaveBeenCalledTimes(2);
    const live = (type) => added.mock.calls.filter(([t]) => t === type).length
      - removed.mock.calls.filter(([t]) => t === type).length;
    // One for the shell, one for the view inside it.
    expect(live('hashchange')).toBe(2);
    expect(live('focus')).toBe(1);
    view.unmount();
    expect(live('hashchange')).toBe(0);
    expect(live('focus')).toBe(0);
    added.mockRestore();
    removed.mockRestore();
  });

  it('a mount answer arriving after it has gone changes nothing', async () => {
    const late = deferred();
    api.getWaitlist.mockReturnValue(late.promise);
    const errors = vi.spyOn(console, 'error');
    const view = render(<ManageView onComplete={vi.fn()} />);
    view.unmount();
    await act(async () => { late.resolve([1]); });
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
});

describe('ManageView shell: as the lazy Operations pane', () => {
  it('draws the fallback until the chunk is in, then the view', async () => {
    const gate = deferred();
    const Lazy = React.lazy(() => gate.promise);
    render(<Suspense fallback={<p>Loading…</p>}><Lazy onComplete={vi.fn()} /></Suspense>);
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    await act(async () => { gate.resolve({ default: ManageView }); });
    await waitFor(() => expect(screen.getByTestId('probe')).toBeInTheDocument());
  });

  it('hands a failed chunk to the boundary above', async () => {
    class Boundary extends React.Component {
      constructor(props) {
        super(props);
        this.state = { failed: false };
      }

      static getDerivedStateFromError() {
        return { failed: true };
      }

      render() {
        return this.state.failed ? <p>failed</p> : this.props.children;
      }
    }
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const Lazy = React.lazy(() => Promise.reject(new Error('chunk')));
    render(<Boundary><Suspense fallback={<p>Loading…</p>}><Lazy /></Suspense></Boundary>);
    expect(await screen.findByText('failed')).toBeInTheDocument();
    errors.mockRestore();
  });
});
