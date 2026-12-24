import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useMapHeader } from '../hooks/useMapHeader.js';
import { EVENT_KIND } from '../utils/mapEvents.js';
import { windowKey } from '../utils/windowKeys.js';

const DATE = '2026-01-15';
const EVENT = {
  kind: EVENT_KIND.SOLAR, date: DATE, eventType: 'SUNSET', label: 'Tonight sunset',
};
const CARDS = new Map([[windowKey(DATE, 'SUNSET'), {
  verdictLabel: 'Worth it', reachMeasured: true, reachLimitMinutes: 45, bestReach: { locationId: 1, locationName: 'Kelso', rating: 4 },
}]]);
const view = (over = {}) => ({ publishHeader: vi.fn(), publishRoute: vi.fn(), ...over });

function mount(initial = {}) {
  const props = {
    mapScreen: view(),
    activeMapEvent: EVENT,
    windowCardsByKey: CARDS,
    mapTodayStr: DATE,
    selectedLoc: null,
    scoreIndex: null,
    selectedLocationName: null,
    locations: [{ id: 1, name: 'Kelso' }],
    ...initial,
  };
  const hook = renderHook((p) => useMapHeader(p), { initialProps: props });
  return { ...hook, props, rerenderWith: (over) => hook.rerender({ ...props, ...over }) };
}

describe('useMapHeader', () => {
  it('publishes the title beside the verdict', () => {
    const { props } = mount();
    expect(props.mapScreen.publishHeader).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: 'Tonight sunset', verdictLabel: 'Worth it' }),
    );
  });

  it('publishes the best fact with its reach', () => {
    const { props } = mount();
    const { best } = props.mapScreen.publishHeader.mock.calls.at(-1)[0];
    expect([best.within, best.spoken.endsWith(', within 45 min')]).toEqual(['45 min', true]);
  });

  it('publishes no best fact without one', () => {
    const { props } = mount({ windowCardsByKey: new Map() });
    expect(props.mapScreen.publishHeader.mock.calls.at(-1)[0].best).toBeNull();
  });

  it('publishes once for an unchanged window', () => {
    const { props, rerenderWith } = mount();
    rerenderWith({});
    expect(props.mapScreen.publishHeader).toHaveBeenCalledTimes(1);
  });

  it('publishes the route of the selected place', () => {
    const { props } = mount({ selectedLocationName: 'Kelso' });
    expect(props.mapScreen.publishRoute).toHaveBeenLastCalledWith({ date: DATE, eventType: 'SUNSET', locationId: 1 });
  });

  it('publishes no place for a name off the list', () => {
    const { props } = mount({ selectedLocationName: 'Gone' });
    expect(props.mapScreen.publishRoute.mock.calls.at(-1)[0].locationId).toBeNull();
  });

  it('publishes no route while the view is closed', () => {
    const { props } = mount({ mapScreen: view({ open: false }) });
    expect(props.mapScreen.publishRoute).not.toHaveBeenCalled();
  });

  it('republishes the route on a reopen', () => {
    const screenOffer = view();
    const { rerenderWith } = mount({ mapScreen: screenOffer });
    rerenderWith({ mapScreen: { ...screenOffer, open: false } });
    rerenderWith({ mapScreen: { ...screenOffer, open: true } });
    expect(screenOffer.publishRoute).toHaveBeenCalledTimes(2);
  });

  it('says the view is open outside it', () => {
    expect(mount({ mapScreen: null }).result.current.viewOpen).toBe(true);
  });

  it('hands back no light without a score row', () => {
    expect(mount().result.current.headerLight).toBeNull();
  });

  it('hands back the light of the place it reads', () => {
    const score = { goldenHourStart: `${DATE}T15:00:00`, goldenHourEnd: `${DATE}T16:00:00` };
    const scoreIndex = { byId: new Map([[`1|${DATE}|SUNSET`, score]]), byName: new Map() };
    const { headerLight } = mount({ scoreIndex }).result.current;
    expect([headerLight.place, headerLight.windows.map((w) => w.label)]).toEqual(['Kelso', ['golden']]);
  });
});
