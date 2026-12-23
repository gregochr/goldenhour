import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import useTodaysLight, { useTodaysLightState } from '../hooks/useTodaysLight.js';

vi.mock('../api/lightApi.js', () => ({ getTodaysLight: vi.fn() }));
import { getTodaysLight } from '../api/lightApi.js';

// Partial mock: the hook reads only `ukDateStr`, and the rest of mapDates must keep working for
// anything it pulls in transitively. Stubbing the clock rather than the wall time keeps this off
// fake timers, which `waitFor` does not survive.
vi.mock('../utils/mapDates.js', async (importOriginal) => ({
  ...(await importOriginal()),
  ukDateStr: vi.fn(() => '2026-08-19'),
}));
import { ukDateStr } from '../utils/mapDates.js';

/**
 * The hook that resolves today's light for the masthead.
 *
 * <p>What is pinned here is the set of rules that make the band honest and cheap: the three states
 * stay distinguishable, saving a postcode lights the rule without a reload, and a failed request
 * degrades to the nudge rather than to a masthead reporting a backend problem.
 */

/** Renders the hook's value as text, so a state change is observable without an extra library. */
function Probe({ settingsVersion = 0, origin = null }) {
  const light = useTodaysLight(settingsVersion, origin);
  return (
    <span data-testid="state">
      {light === undefined ? 'unresolved' : (light?.label ?? 'no-home')}
    </span>
  );
}

const LIGHT = { label: 'Home · NE66 1NG', stops: [] };

const state = () => screen.getByTestId('state').textContent;

beforeEach(() => vi.clearAllMocks());

describe('useTodaysLight', () => {
  it('starts unresolved, so the nudge never flashes at a reader who has a postcode', () => {
    // The distinction the whole three-state contract exists for. If this collapsed to null, every
    // load would paint "set a postcode" for one frame before replacing it with the times.
    getTodaysLight.mockReturnValue(new Promise(() => {}));
    render(<Probe />);

    expect(state()).toBe('unresolved');
  });

  it('resolves to the day when a home is saved', async () => {
    getTodaysLight.mockResolvedValue(LIGHT);
    render(<Probe />);

    await waitFor(() => expect(state()).toBe('Home · NE66 1NG'));
  });

  it('resolves to null — not to unresolved — when there is no home saved', async () => {
    // A 204 is the empty state, and the masthead has a designed answer for it.
    getTodaysLight.mockResolvedValue(null);
    render(<Probe />);

    await waitFor(() => expect(state()).toBe('no-home'));
  });

  it('degrades a failed request to no-answer, NOT to "you have no postcode"', async () => {
    // The distinction that separates a fact about the server from a claim about the reader. `null`
    // renders "Set your home postcode…", which a 502 or a dropped connection is no evidence for;
    // `undefined` renders the unlit rule and a blank row, claiming nothing. The masthead is chrome
    // and must not report a backend problem — but it must not invent an account state either.
    getTodaysLight.mockRejectedValue(new Error('network'));
    render(<Probe />);

    // Waiting on the call rather than on the value, because the value is unchanged by the failure —
    // a `waitFor` on `state()` would be satisfied by the initial render, before the request settled.
    await waitFor(() => expect(getTodaysLight).toHaveBeenCalledTimes(1));
    await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 0); }); });

    expect(state()).toBe('unresolved');
  });

  it('drops back to no-answer when a refetch fails after a good one', async () => {
    // The arm of the rule above that the initial state cannot fake: a reader whose light resolved,
    // then saved a postcode while the backend was down, must not be told they have no postcode.
    getTodaysLight.mockResolvedValueOnce(LIGHT);
    const { rerender } = render(<Probe settingsVersion={0} />);
    await waitFor(() => expect(state()).toBe('Home · NE66 1NG'));

    getTodaysLight.mockRejectedValueOnce(new Error('network'));
    rerender(<Probe settingsVersion={1} />);

    await waitFor(() => expect(state()).toBe('unresolved'));
  });

  it('refetches when the home settings change, so a new postcode lights the rule', async () => {
    // The counter is the one App moves when the home on record changes — a saved postcode, or the
    // settings dialog's read finding one changed elsewhere. Without this the reader would follow the
    // nudge, save a postcode, and watch the rule stay dim until a reload.
    getTodaysLight.mockResolvedValue(null);
    const { rerender } = render(<Probe settingsVersion={0} />);
    await waitFor(() => expect(state()).toBe('no-home'));

    getTodaysLight.mockResolvedValue(LIGHT);
    rerender(<Probe settingsVersion={1} />);

    await waitFor(() => expect(state()).toBe('Home · NE66 1NG'));
    expect(getTodaysLight).toHaveBeenCalledTimes(2);
  });

  it('does not refetch on an unrelated re-render', async () => {
    // Sun times change once a day. The band is not a poll, and a request per render of App would
    // be one of the busiest calls in the app for data that cannot have moved.
    getTodaysLight.mockResolvedValue(LIGHT);
    const { rerender } = render(<Probe settingsVersion={3} />);
    await waitFor(() => expect(state()).toBe('Home · NE66 1NG'));

    rerender(<Probe settingsVersion={3} />);
    rerender(<Probe settingsVersion={3} />);

    expect(getTodaysLight).toHaveBeenCalledTimes(1);
  });

  describe('the day turning over', () => {
    // This is a planning dashboard and a tab left open from one evening to the next morning is an
    // ordinary way to use it. A mount-only fetch left yesterday's gradient and yesterday's clock
    // times on screen — and nothing on the band carries a date, so there was no way to tell.

    beforeEach(() => ukDateStr.mockReturnValue('2026-08-19'));

    it('refetches when the tab returns on a later UK day', async () => {
      getTodaysLight.mockResolvedValue(LIGHT);
      render(<Probe />);
      await waitFor(() => expect(getTodaysLight).toHaveBeenCalledTimes(1));

      ukDateStr.mockReturnValue('2026-08-20');
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });

      await waitFor(() => expect(getTodaysLight).toHaveBeenCalledTimes(2));
    });

    it('does not refetch when the tab returns on the same day', async () => {
      // The guard is what keeps this off a poll. Every tab switch would otherwise be a request for
      // data that changes once a day, which is what the design explicitly ruled out.
      getTodaysLight.mockResolvedValue(LIGHT);
      render(<Probe />);
      await waitFor(() => expect(getTodaysLight).toHaveBeenCalledTimes(1));

      await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
      await act(async () => { window.dispatchEvent(new Event('focus')); });

      expect(getTodaysLight).toHaveBeenCalledTimes(1);
    });

    it('ignores a day change while the tab is hidden, and acts on it when it is shown', async () => {
      // `visibilitychange` fires on the way OUT as well as the way in. Refetching then would spend
      // a request on a tab nobody is looking at, and the answer could be stale again by the time
      // they return.
      getTodaysLight.mockResolvedValue(LIGHT);
      render(<Probe />);
      await waitFor(() => expect(getTodaysLight).toHaveBeenCalledTimes(1));

      ukDateStr.mockReturnValue('2026-08-20');
      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
      expect(getTodaysLight).toHaveBeenCalledTimes(1);

      visibility.mockReturnValue('visible');
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
      await waitFor(() => expect(getTodaysLight).toHaveBeenCalledTimes(2));
      visibility.mockRestore();
    });
  });

  it('lets the newest request win when an older one lands late', async () => {
    // The `live` guard's real job. Saving a postcode bumps the version while the first request may
    // still be open, and the two race: without the guard the stale answer overwrites the fresh one
    // and the band shows the light of a home the reader has just changed.
    //
    // Deliberately NOT written as an unmount test. React has not warned on a setState into an
    // unmounted tree since 18, so that version passes with the guard deleted — it looks like
    // coverage and pins nothing.
    let settleFirst;
    getTodaysLight.mockReturnValueOnce(new Promise((resolve) => { settleFirst = resolve; }));
    const { rerender } = render(<Probe settingsVersion={0} />);
    expect(state()).toBe('unresolved');

    getTodaysLight.mockResolvedValueOnce(LIGHT);
    rerender(<Probe settingsVersion={1} />);
    await waitFor(() => expect(state()).toBe('Home · NE66 1NG'));

    // Flushed inside `act` and through a macrotask, so the stale `.catch().then()` chain has
    // genuinely run by the time this asserts. Two bare microtask hops were not enough — the
    // assertion passed with the guard deleted, which is exactly the shape of test this file's
    // standards call worse than none.
    settleFirst({ label: 'Home · OLD POSTCODE', stops: [] });
    await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 0); }); });

    expect(state()).toBe('Home · NE66 1NG');
  });


  describe('away origin', () => {
    it('refetches for the new origin when the origin changes', async () => {
      getTodaysLight.mockImplementation((origin) => Promise.resolve(
        { label: origin ? `Base ${origin}` : 'Home', stops: [] }));
      const { rerender } = render(<Probe />);
      await waitFor(() => expect(state()).toBe('Home'));

      rerender(<Probe origin={3} />);

      await waitFor(() => expect(state()).toBe('Base 3'));
      expect(getTodaysLight).toHaveBeenLastCalledWith(3);
    });

    it('drops an out-of-order answer for a previous origin', async () => {
      let resolveOld;
      getTodaysLight.mockImplementation((origin) => (origin === 3
        ? new Promise((resolve) => { resolveOld = resolve; })
        : Promise.resolve({ label: 'Base 4', stops: [] })));
      const { rerender } = render(<Probe origin={3} />);
      rerender(<Probe origin={4} />);
      await waitFor(() => expect(state()).toBe('Base 4'));

      await act(async () => { resolveOld({ label: 'Base 3', stops: [] }); });

      expect(state()).toBe('Base 4');
    });

    it('reads unresolved, not the old origin\'s answer, while the new origin is outstanding', async () => {
      getTodaysLight.mockResolvedValueOnce({ label: 'Home', stops: [] })
        .mockReturnValueOnce(new Promise(() => {}));
      const { rerender } = render(<Probe />);
      await waitFor(() => expect(state()).toBe('Home'));

      rerender(<Probe origin={3} />);

      expect(state()).toBe('unresolved');
    });
  });
});

describe('useTodaysLightState — loading told apart from failed (ux-findings-plan.md F1)', () => {
  function State({ origin = null, enabled = true }) {
    const { light, pending } = useTodaysLightState(0, origin, { enabled });
    return <span data-testid="state">{`${pending} ${light === undefined ? 'none' : (light?.label ?? 'null')}`}</span>;
  }

  it('is pending until the answer lands', async () => {
    getTodaysLight.mockResolvedValue(LIGHT);
    render(<State />);
    expect(state()).toBe('true none');
    await waitFor(() => expect(state()).toBe('false Home · NE66 1NG'));
  });

  it('stops being pending when the request fails', async () => {
    getTodaysLight.mockRejectedValue(new Error('network'));
    render(<State />);
    expect(state()).toBe('true none');
    await waitFor(() => expect(state()).toBe('false none'));
  });

  it('is pending again, with no light, for a new origin, and never for a disabled hook', async () => {
    getTodaysLight.mockResolvedValueOnce(LIGHT).mockReturnValue(new Promise(() => {}));
    const { rerender } = render(<State />);
    await waitFor(() => expect(state()).toBe('false Home · NE66 1NG'));
    rerender(<State origin={3} />);
    expect(state()).toBe('true none');
    rerender(<State origin={3} enabled={false} />);
    expect(state()).toBe('false none');
  });
});

describe('useTodaysLightState — a timeout, a failed refetch and a changed home (ux-findings-plan.md F1)', () => {
  const TODAY = '2026-08-19';
  const TOMORROW = '2026-08-20';
  const DAYS = [
    { date: TODAY, sunrise: '05:40', sunset: '20:30' },
    { date: TOMORROW, sunrise: '05:42', sunset: '20:28' },
  ];
  const ANSWER = {
    label: 'Home', civilDawn: '05:00', sunrise: '05:40', sunset: '20:30', civilDusk: '21:10', days: DAYS,
  };
  const drawn = vi.fn();
  function Watch({ version = 0 }) {
    drawn(useTodaysLightState(version));
    return null;
  }
  const seen = () => drawn.mock.lastCall[0];
  const settle = () => act(async () => { await new Promise((resolve) => { setTimeout(resolve, 0); }); });
  const comeBack = async () => {
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
    });
    await settle();
  };
  const offline = () => Object.assign(new Error('timeout of 10000ms exceeded'), { code: 'ECONNABORTED' });

  beforeEach(() => {
    getTodaysLight.mockReset();
    ukDateStr.mockReturnValue(TODAY);
  });

  it('retries a failed first load when the tab returns, once for the pair of events', async () => {
    getTodaysLight.mockRejectedValueOnce(offline()).mockResolvedValue(ANSWER);
    render(<Watch />);
    await settle();
    expect(seen()).toEqual({ light: undefined, pending: false });

    await comeBack();

    expect(getTodaysLight).toHaveBeenCalledTimes(2);
    expect(seen()).toEqual({ light: ANSWER, pending: false });
  });

  it('keeps the days when a refetch on a later day fails, shows that day\'s pair and retries', async () => {
    getTodaysLight.mockResolvedValueOnce(ANSWER).mockRejectedValueOnce(offline()).mockResolvedValue(ANSWER);
    render(<Watch />);
    await settle();
    ukDateStr.mockReturnValue(TOMORROW);
    await comeBack();

    expect(seen().pending).toBe(false);
    expect(seen().light.days).toBe(DAYS);
    expect(seen().light.sunrise).toBe('05:42');
    expect(seen().light.sunset).toBe('20:28');
    expect(seen().light.civilDawn).toBeNull();
    expect(seen().light.civilDusk).toBeNull();

    await comeBack();
    expect(getTodaysLight).toHaveBeenCalledTimes(3);
    expect(seen().light).toBe(ANSWER);
  });

  it('shows nothing when a failed refetch holds no pair for today', async () => {
    getTodaysLight.mockResolvedValueOnce(ANSWER).mockRejectedValue(offline());
    render(<Watch />);
    await settle();
    ukDateStr.mockReturnValue('2026-09-01');
    await comeBack();

    expect(seen()).toEqual({ light: undefined, pending: false });
  });

  it('reads as pending after the home changes, and drops the old home\'s answer on a failure', async () => {
    let fail;
    getTodaysLight.mockResolvedValueOnce(ANSWER)
      .mockImplementation(() => new Promise((_resolve, reject) => { fail = reject; }));
    const { rerender } = render(<Watch />);
    await settle();

    rerender(<Watch version={1} />);
    expect(seen()).toEqual({ light: undefined, pending: true });

    await act(async () => { fail(offline()); });
    expect(seen()).toEqual({ light: undefined, pending: false });
  });
});
