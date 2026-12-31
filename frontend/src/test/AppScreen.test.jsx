import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import AppScreen from '../components/app/AppScreen.jsx';
import { night, readyNights, NIGHTS_PENDING } from './nightFixtures.js';

/**
 * Everything under the Plan's error boundary (shell-app-split-plan.md, step A10). The briefing provider, the session
 * notice, the banner block and {@code <main>} are stubs that record what they were given.
 */

const g = vi.hoisted(() => ({
  provider: null, banner: null, main: null, events: [], nights: undefined,
}));

vi.mock('../context/WindowFirstBriefingContext.jsx', () => ({
  WindowFirstBriefingProvider: ({ children, ...props }) => {
    g.provider = props;
    return children;
  },
  useWindowFirstBriefing: () => ({ upcomingEvents: g.events, nights: g.nights }),
}));
vi.mock('../components/SessionExpiryBanner.jsx', () => ({
  default: () => <div role="status">Session stub</div>,
}));
vi.mock('../components/app/AppBannerBlock.jsx', () => ({
  default: (props) => {
    g.banner = props;
    return null;
  },
}));
vi.mock('../components/app/AppMain.jsx', () => ({
  default: (props) => {
    g.main = props;
    return <main>Main stub</main>;
  },
}));

const inputs = () => ({
  sessionSlotRef: { current: null },
  bridge: { mapViewOpen: false },
  settings: { subRegionsVersion: 3, openSubRegionsSettings: vi.fn() },
  reader: {
    homePlace: 'Keswick',
    comingUpLastSeenDate: '2026-08-10',
    setComingUpLastSeenDate: vi.fn(),
    homeSettingsVersion: 1,
    driveTimesVersion: 2,
  },
  forecasts: { loading: false, error: null },
  dateDomain: {
    setServedDates: vi.fn(), setServedNight: vi.fn(), visibleLocations: [{ id: 7, name: 'Bamburgh' }], mapOffered: false,
  },
  handoffs: {},
  bannerDoors: { handleAuroraViewOnMap: vi.fn(), openOperations: vi.fn() },
  lifted: { briefingScores: new Map() },
  session: { isAdmin: false, role: 'PRO_USER', isDown: false, rewind: { to: '2026-08-01T12:00:00Z' } },
  todaysLight: null,
  loadMapRoute: null,
});

const mount = (changes = {}) => {
  const props = { ...inputs(), ...changes };
  render(<AppScreen {...props} />);
  return props;
};

/** Mounts, then has the briefing answer with {@code events}. */
const mountThenServe = (events) => {
  const props = inputs();
  const { rerender } = render(<AppScreen {...props} />);
  g.events = events;
  rerender(<AppScreen {...props} />);
  return props;
};

beforeEach(() => {
  g.provider = null;
  g.banner = null;
  g.main = null;
  g.events = [];
  g.nights = undefined;
});

afterEach(cleanup);

describe('AppScreen', () => {
  it.each([
    ['homeSettingsVersion', (p) => p.reader.homeSettingsVersion],
    ['driveTimesVersion', (p) => p.reader.driveTimesVersion],
    ['subRegionsVersion', (p) => p.settings.subRegionsVersion],
    ['onOpenSubRegions', (p) => p.settings.openSubRegionsSettings],
    ['homePlace', (p) => p.reader.homePlace],
    ['comingUpLastSeenDate', (p) => p.reader.comingUpLastSeenDate],
    ['setComingUpLastSeenAt', (p) => p.reader.setComingUpLastSeenDate],
    ['locations', (p) => p.dateDomain.visibleLocations],
  ])('hands the briefing provider its %s', (name, source) => {
    const props = mount();

    expect(g.provider[name]).toBe(source(props));
  });

  it('lifts the served dates to the date domain', () => {
    g.events = [{ date: '2026-08-16' }, { date: '2026-08-15' }, { date: '2026-08-17' }];
    const props = mount();

    expect(props.dateDomain.setServedDates.mock.calls).toEqual([[['2026-08-15', '2026-08-16', '2026-08-17']]]);
  });

  it('lifts an empty list while the briefing serves no date', () => {
    const props = mount();

    expect(props.dateDomain.setServedDates.mock.calls).toEqual([[[]]]);
  });

  it('stays quiet when a later answer serves the same dates', () => {
    g.events = [{ date: '2026-08-15' }];
    const props = mountThenServe([{ date: '2026-08-15' }]);

    expect(props.dateDomain.setServedDates).toHaveBeenCalledTimes(1);
  });

  it('reports again once the briefing serves another date', () => {
    const props = mountThenServe([{ date: '2026-08-15' }]);

    expect(props.dateDomain.setServedDates.mock.calls).toEqual([[[]], [['2026-08-15']]]);
  });

  it('lifts the first served night, with the instant it ends, to the date domain', () => {
    g.nights = readyNights(
      [night('2026-08-15'), night('2026-08-16')],
      { currentNightEndsAt: '2026-08-16T04:30:00Z' },
    );
    const props = mount();

    expect(props.dateDomain.setServedNight.mock.calls).toEqual([[
      { currentNightDate: '2026-08-15', currentNightEndsAt: '2026-08-16T04:30:00Z' },
    ]]);
  });

  it('lifts no night while the nights have not answered', () => {
    g.nights = NIGHTS_PENDING;
    const props = mount();

    expect(props.dateDomain.setServedNight.mock.calls).toEqual([[null]]);
  });

  it('gives the session notice slot to the measuring ref', () => {
    const props = mount();

    expect(props.sessionSlotRef.current).toBe(screen.getByRole('status').parentElement);
  });

  it('leaves the session notice in the page while the map view is shut', () => {
    mount();

    expect(screen.getByRole('status').parentElement).not.toHaveAttribute('class');
  });

  it('fixes the session notice over an open map view', () => {
    mount({ bridge: { mapViewOpen: true } });

    expect(screen.getByRole('status').parentElement).toHaveClass('fixed', 'top-0', 'inset-x-0', 'z-[49]');
  });

  it.each([
    ['mapViewOpen', (p) => p.bridge.mapViewOpen],
    ['mapOffered', (p) => p.dateDomain.mapOffered],
    ['isAdmin', (p) => p.session.isAdmin],
    ['role', (p) => p.session.role],
    ['rewind', (p) => p.session.rewind],
    ['isDown', (p) => p.session.isDown],
    ['doors', (p) => p.bannerDoors],
  ])('hands the banner block its %s', (name, source) => {
    const props = mount();

    expect(g.banner[name]).toBe(source(props));
  });

  it.each(['mapViewOpen', 'mapOffered', 'isAdmin', 'isDown'])('tells the banner block that only %s is on', (flag) => {
    const props = inputs();
    const group = { mapViewOpen: 'bridge', mapOffered: 'dateDomain', isAdmin: 'session', isDown: 'session' }[flag];
    mount({ [group]: { ...props[group], [flag]: true } });

    expect(['mapViewOpen', 'mapOffered', 'isAdmin', 'isDown'].filter((name) => g.banner[name])).toEqual([flag]);
  });

  it('hands main every group it was given, without the slot ref', () => {
    const props = inputs();
    const { sessionSlotRef, ...groups } = props;
    render(<AppScreen sessionSlotRef={sessionSlotRef} {...groups} />);

    expect(Object.keys(g.main).sort()).toEqual(Object.keys(groups).sort());
    Object.entries(groups).forEach(([name, value]) => expect(g.main[name]).toBe(value));
  });

  it('puts only the notice block and main on the page', () => {
    const { container } = render(<AppScreen {...inputs()} />);

    expect(Array.from(container.children, (el) => el.tagName)).toEqual(['DIV', 'MAIN']);
  });
});

describe('AppScreen — the light it hands the provider', () => {
  it.each([true, false])('passes the home light and whether it is still loading (%s)', (pending) => {
    const light = { sunrise: '05:30' };
    mount({ todaysLight: light, todaysLightPending: pending });

    expect(g.provider.homeLight).toBe(light);
    expect(g.provider.homeLightPending).toBe(pending);
  });
});
