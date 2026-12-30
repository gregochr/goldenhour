/**
 * The door's window, adopted during render by `useMapWindowState` (`hooks/useMapWindow.js`): the handoff's event is in
 * the FIRST commit that carries it, not one effect later, together with the override flag and the kept night.
 * `doorWindowFirstPaint.test.jsx` covers the same rule through `MapView`.
 */
import { useLayoutEffect } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useLiveOnlyNight, useMapWindowState } from '../hooks/useMapWindow.js';
import { EVENT_KIND } from '../utils/mapEvents.js';

vi.mock('../hooks/useAuroraStatus.js', () => ({ useAuroraStatus: () => ({ status: null }) }));

const TODAY = '2026-01-15';
const LOCATIONS = [{
  id: 1,
  name: 'Near',
  forecastsByDate: new Map([[TODAY, {
    sunrise: { solarEventTime: `${TODAY}T08:12:00` }, sunset: { solarEventTime: `${TODAY}T16:12:00` },
  }]]),
}];
const AURORA_ROWS = [{ kind: EVENT_KIND.AURORA, eventType: 'AURORA', date: TODAY }];

/**
 * The window hook with the live-only-night hook behind it, as `MapView` orders them, logging every COMMITTED window.
 *
 * @param {boolean} [liveOnly] an aurora-only map: a live alert and no forecast row anywhere
 */
function renderWindow({ planHandoff = null, autoEventType = 'SUNSET', liveOnly = false } = {}) {
  const commits = [];
  const hook = renderHook((props) => {
    const state = useMapWindowState({
      locations: liveOnly ? [] : LOCATIONS, date: TODAY, planHandoff: props.planHandoff,
      autoEventType: props.autoEventType,
    });
    useLiveOnlyNight({
      realAlert: liveOnly,
      noForecastAtAll: liveOnly,
      autoEventType: props.autoEventType,
      mapEvents: liveOnly ? AURORA_ROWS : [],
      auroraNight: TODAY,
      userHasOverriddenEvent: state.userHasOverriddenEvent,
      eventType: state.eventType,
      setEventType: state.setEventType,
    });
    useLayoutEffect(() => {
      commits.push({
        eventType: state.eventType, overridden: state.userHasOverriddenEvent, night: state.localNightDate,
      });
    });
    return state;
  }, { initialProps: { planHandoff, autoEventType } });
  const land = async (next) => {
    commits.length = 0;
    await act(async () => { hook.rerender({ autoEventType, ...next }); });
  };
  return { ...hook, commits, land };
}

/** Steps the window the way the reader's own press does, with a kept night. */
async function readerChooses(hook, eventType, night = null) {
  await act(async () => {
    hook.result.current.setEventType(eventType);
    hook.result.current.setUserHasOverriddenEvent(true);
    hook.result.current.setLocalNightDate(night);
  });
}

describe('useMapWindowState: the door window adopted during render', () => {
  it('a solar door is in the first commit that carries it, locked as the reader\'s own, with no kept night', async () => {
    const hook = renderWindow({ autoEventType: 'SUNSET' });
    await readerChooses(hook, 'ASTRO', '2026-01-16');

    await hook.land({ planHandoff: { nonce: 1, eventType: 'SUNRISE' } });

    expect(hook.commits[0]).toEqual({ eventType: 'SUNRISE', overridden: true, night: null });
    expect(hook.result.current.eventType).toBe('SUNRISE');
  });

  it('a door naming no event hands the choice back to auto, in the first commit', async () => {
    const hook = renderWindow({ autoEventType: 'SUNSET' });
    await readerChooses(hook, 'ASTRO', '2026-01-16');

    await hook.land({ planHandoff: { nonce: 1 } });

    expect(hook.commits[0]).toEqual({ eventType: 'SUNSET', overridden: false, night: null });
  });

  it('a door naming no event with no auto event leaves the window and unlocks it', async () => {
    const hook = renderWindow({ autoEventType: null });
    await readerChooses(hook, 'SUNRISE');

    await hook.land({ planHandoff: { nonce: 1 }, autoEventType: null });

    expect(hook.commits[0]).toEqual({ eventType: 'SUNRISE', overridden: false, night: null });
  });

  it.each([
    ['a keepWindow door that carries an event', { nonce: 1, keepWindow: true, eventType: 'SUNSET' }],
    ['a night door', { nonce: 1, night: { kind: 'astro', date: TODAY } }],
  ])('%s adopts nothing', async (_name, planHandoff) => {
    const hook = renderWindow();
    await readerChooses(hook, 'SUNRISE', '2026-01-16');

    await hook.land({ planHandoff });

    expect(hook.commits).toEqual([{ eventType: 'SUNRISE', overridden: true, night: '2026-01-16' }]);
  });

  it.each([[0], [-1], [7]])('a door present at mount is adopted (nonce %i)', (nonce) => {
    const hook = renderWindow({ planHandoff: { nonce, eventType: 'SUNRISE' }, autoEventType: 'SUNSET' });

    expect(hook.commits[0]).toEqual({ eventType: 'SUNRISE', overridden: true, night: null });
  });

  it('the same nonce again adopts nothing, so the reader\'s later step stands', async () => {
    const door = { nonce: 1, eventType: 'SUNRISE' };
    const hook = renderWindow({ planHandoff: door });
    await readerChooses(hook, 'SUNSET');

    await hook.land({ planHandoff: { ...door } });

    expect(hook.result.current.eventType).toBe('SUNSET');
  });

  it('a new nonce naming the window already adopted adopts it again', async () => {
    const hook = renderWindow({ planHandoff: { nonce: 1, eventType: 'SUNRISE' } });
    await readerChooses(hook, 'SUNSET');

    await hook.land({ planHandoff: { nonce: 2, eventType: 'SUNRISE' } });

    expect(hook.commits[0].eventType).toBe('SUNRISE');
  });

  it('from the live-only AURORA map, a solar door stays solar: the night is not queued back over it', async () => {
    const hook = renderWindow({ liveOnly: true, autoEventType: null });
    await act(async () => {});
    expect(hook.result.current.eventType).toBe('AURORA');

    await hook.land({ planHandoff: { nonce: 1, eventType: 'SUNSET' }, autoEventType: null });

    expect(hook.commits.map((c) => c.eventType)).not.toContain('AURORA');
    expect(hook.result.current.eventType).toBe('SUNSET');
  });
});
