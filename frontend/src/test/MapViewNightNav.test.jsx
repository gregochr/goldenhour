/**
 * The map's Sun and Night sequences end to end through `MapView` (night-nav-plan.md "Client model (B0)"):
 * the switch, the arrows that stay inside their sequence, the doors, the fall back from an ended aurora, the reset
 * when the view closes, and the night reads that follow a new scoring run.
 */
import { mapViewState } from './mapViewMocks.jsx';
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import MapView from '../components/MapView.jsx';
import { MapScreenContext } from '../context/MapScreenContext.jsx';
import * as astroApi from '../api/astroApi.js';
import * as auroraApi from '../api/auroraApi.js';
import { auroraBlock, night, readyNights } from './nightFixtures.js';

const TODAY = '2026-09-02';
const TOMORROW = '2026-09-03';

function solarDay() {
  return {
    sunset: { rating: 4, solarEventTime: `${TODAY}T18:00:00` },
    sunrise: { rating: 4, solarEventTime: `${TODAY}T05:00:00` },
  };
}

const LOCATIONS = [{
  id: 1, name: 'Kielder', lat: 55.2, lon: -2.5, locationType: ['LANDSCAPE'], bortleClass: 2,
  forecastsByDate: new Map([[TODAY, solarDay()], [TOMORROW, solarDay()]]),
}];

const NIGHTS = readyNights([
  night(TODAY, { aurora: auroraBlock() }),
  night(TOMORROW),
]);

const DARK_SKY = { nightSkyEvents: true, darkSkyNights: true };

function screenStub(overrides = {}) {
  return {
    open: true, windowSlot: null, originSlot: null, publishHeader: vi.fn(), publishRoute: vi.fn(),
    publishEscape: vi.fn(), publishStep: vi.fn(), focusTitle: vi.fn(), overtakeAsk: vi.fn(), ...overrides,
  };
}

function view(props, screenValue = null) {
  const map = (
    <MapView
      locations={LOCATIONS}
      date={TODAY}
      forecastDates={[TODAY, TOMORROW]}
      autoEventType="SUNSET"
      nights={NIGHTS}
      interests={DARK_SKY}
      {...props}
    />
  );
  return screenValue ? <MapScreenContext.Provider value={screenValue}>{map}</MapScreenContext.Provider> : map;
}

const pill = () => screen.getByTestId('wf-win-pill');
const radio = (option) => screen.getAllByTestId('sun-night-option').find((b) => b.dataset.option === option);
const checked = () => (radio('night').getAttribute('aria-checked') === 'true' ? 'night' : 'sun');

async function press(el) {
  await act(async () => { fireEvent.click(el); });
}

beforeEach(() => {
  mapViewState.role = 'PRO_USER';
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`));
  vi.clearAllMocks();
});
afterEach(() => vi.useRealTimers());

describe('the switch and the two sequences', () => {
  it('opens in Sun, goes to tonight and returns to the sun window left', async () => {
    render(view());
    await waitFor(() => expect(checked()).toBe('sun'));
    const left = pill().textContent;
    await press(radio('night'));
    expect(checked()).toBe('night');
    expect(pill().textContent).toContain('Tonight');
    await press(radio('sun'));
    expect(checked()).toBe('sun');
    expect(pill().textContent).toBe(left);
  });

  it('says the night\'s event by the Night segment\'s icon, name and tooltip, not by drawn words', () => {
    render(view());
    expect(radio('night')).toHaveAccessibleName('Night, aurora forecast tonight');
    expect(radio('night')).toHaveAttribute('title', 'Night, aurora forecast tonight');
    expect(radio('night').querySelector('svg')).toHaveClass('wf-topic-ico', 'wf-sun-night-ico');
    expect(radio('night')).toHaveTextContent(/^Night$/);
    expect(radio('sun')).toHaveTextContent(/^Day$/);
    expect(radio('sun')).not.toHaveAttribute('title');
  });

  it('moves between the two with the arrow keys', async () => {
    render(view());
    await act(async () => { fireEvent.keyDown(radio('sun'), { key: 'ArrowRight' }); });
    expect(checked()).toBe('night');
    expect(document.activeElement).toBe(radio('night'));
  });

  it('steps through nights only in Night, and never reaches a night from Sun', async () => {
    render(view());
    const seen = [];
    for (let i = 0; i < 8 && !screen.getByTestId('wf-win-next').disabled; i += 1) {
      await press(screen.getByTestId('wf-win-next'));
      seen.push(checked());
    }
    expect(new Set(seen)).toEqual(new Set(['sun']));
    await press(radio('night'));
    await press(screen.getByTestId('wf-win-prev'));
    expect(checked()).toBe('night');
  });

  it('hides the switch from a reader with no night interest', () => {
    render(view({ interests: { nightSkyEvents: false, darkSkyNights: false } }));
    expect(screen.queryByTestId('sun-night-switch')).not.toBeInTheDocument();
  });

  it('says there is nothing for an events reader, and shows dark sky for this visit on request', async () => {
    render(view({ nights: readyNights([night(TODAY), night(TOMORROW)]), interests: { nightSkyEvents: true, darkSkyNights: false } }));
    await press(radio('night'));
    expect(screen.getByTestId('night-note-empty')).toHaveTextContent('No night-sky events in the next four nights.');
    expect(screen.queryByTestId('wf-win-pill')).not.toBeInTheDocument();
    await press(screen.getByRole('button', { name: 'Show dark-sky forecast' }));
    expect(screen.queryByTestId('night-note-empty')).not.toBeInTheDocument();
    expect(pill().textContent).toContain('Tonight');
  });
});

describe('history', () => {
  it('writes the address by replacing: the switch and the arrows push no entry, so Back leaves the map', async () => {
    const screenValue = screenStub();
    const push = vi.spyOn(window.history, 'pushState');
    const length = window.history.length;
    render(view({}, screenValue));
    await waitFor(() => expect(screenValue.publishRoute).toHaveBeenCalled());

    await press(radio('night'));
    await press(screen.getByTestId('wf-win-next'));
    await press(radio('sun'));
    await press(screen.getByTestId('wf-win-next'));

    const routes = screenValue.publishRoute.mock.calls.map((c) => c[0].eventType);
    expect(routes).toContain('ASTRO');
    expect(routes.at(-1)).toMatch(/SUNSET|SUNRISE/);
    expect(push).not.toHaveBeenCalled();
    expect(window.history.length).toBe(length);
    push.mockRestore();
  });
});

describe('doors', () => {
  const door = (extra) => ({ source: 'plan', nonce: 1, night: { date: TODAY, ...extra } });

  it('enters Night on the named night and layer, even where the interests hide it', async () => {
    render(view({ planHandoff: door({ layer: 'ASTRO' }), interests: { nightSkyEvents: false, darkSkyNights: false } }));
    await waitFor(() => expect(checked()).toBe('night'));
    expect(pill().textContent).toContain('Tonight');
    expect(screen.queryByTestId('night-note-empty')).not.toBeInTheDocument();
  });

  it('falls back to dark sky when aurora is asked for and the night has none', async () => {
    const nights = readyNights([night(TODAY, { nightEvent: null }), night(TOMORROW)]);
    render(view({ planHandoff: door({ layer: 'AURORA' }), nights }));
    await waitFor(() => expect(checked()).toBe('night'));
    await waitFor(() => expect(astroApi.getAstroConditions).toHaveBeenCalledWith(TODAY));
  });

  it('holds the door while the nights load, and follows it when they arrive', async () => {
    const loading = { status: 'loading', data: null, stamp: '', retry: vi.fn() };
    const { rerender } = render(view({ planHandoff: door({ layer: 'AURORA' }), nights: loading }));
    expect(checked()).toBe('sun');
    await act(async () => { rerender(view({ planHandoff: door({ layer: 'AURORA' }) })); });
    await waitFor(() => expect(checked()).toBe('night'));
  });

  it('opens the night with a retry note when the nights failed', async () => {
    const retry = vi.fn();
    render(view({ planHandoff: door({ layer: 'ASTRO' }), nights: { status: 'failed', data: null, stamp: '', retry } }));
    await waitFor(() => expect(screen.getByTestId('night-note-failed')).toBeInTheDocument());
    await press(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});

describe('an ended alert', () => {
  it('keeps the reader on the same night, on dark sky, and says so', async () => {
    const { rerender } = render(view());
    await press(radio('night'));
    const before = pill().textContent;
    await act(async () => {
      rerender(view({ nights: readyNights([night(TODAY, { nightEvent: null }), night(TOMORROW)], { stamp: 's2' }) }));
    });
    expect(checked()).toBe('night');
    expect(pill().textContent).toContain('Tonight');
    expect(pill().textContent).not.toBe(before);
    expect(screen.getByText('The aurora alert has ended: now showing dark sky.')).toBeInTheDocument();
  });
});

describe('the view closing', () => {
  it('returns to Sun on the next window with the visit choices forgotten', async () => {
    const onSelectDate = vi.fn();
    const stub = screenStub();
    const { rerender } = render(view({ onSelectDate }, stub));
    await press(radio('night'));
    expect(checked()).toBe('night');
    await act(async () => { rerender(view({ onSelectDate }, { ...stub, open: false })); });
    await act(async () => { rerender(view({ onSelectDate }, { ...stub, open: true })); });
    expect(checked()).toBe('sun');
    expect(onSelectDate).toHaveBeenLastCalledWith(null);
  });

  it('publishes the route of the window it is on, so a step replaces the address', async () => {
    const stub = screenStub();
    render(view({}, stub));
    await press(radio('night'));
    expect(stub.publishRoute).toHaveBeenLastCalledWith(expect.objectContaining({ date: TODAY, eventType: 'AURORA' }));
  });
});

describe('a page open through the afternoon run', () => {
  it('asks for the night\'s ratings again when the served night or the briefing moves', async () => {
    const { rerender } = render(view({ interests: DARK_SKY, nights: readyNights([night(TODAY)], { stamp: 'morning' }) }));
    await press(radio('night'));
    await waitFor(() => expect(astroApi.getAstroConditions).toHaveBeenCalledWith(TODAY));
    const before = astroApi.getAstroConditions.mock.calls.length;
    await act(async () => {
      rerender(view({ interests: DARK_SKY, nights: readyNights([night(TODAY)], { stamp: 'afternoon' }) }));
    });
    await waitFor(() => expect(astroApi.getAstroConditions.mock.calls.length).toBeGreaterThan(before));
  });
});

describe('LITE', () => {
  it('keeps last night through the small hours until dawn, forwarding it as a night', async () => {
    mapViewState.role = 'LITE_USER';
    vi.setSystemTime(new Date(`${TOMORROW}T02:00:00Z`));
    const onSelectDate = vi.fn();
    const nights = readyNights([night(TODAY), night(TOMORROW)], { currentNightEndsAt: `${TOMORROW}T06:00:00Z` });
    render(view({ nights, date: TOMORROW, onSelectDate }));
    await press(radio('night'));
    await press(screen.getByTestId('wf-win-prev'));
    expect(onSelectDate).toHaveBeenLastCalledWith(TODAY, { isNight: true });
  });
});

describe('a night that is over', () => {
  it('leaves the list at dawn while the held answer still names it', async () => {
    vi.setSystemTime(new Date(`${TOMORROW}T09:00:00Z`));
    const nights = readyNights([night(TODAY), night(TOMORROW)], { currentNightEndsAt: `${TOMORROW}T06:00:00Z` });
    render(view({ nights, date: TOMORROW }));
    await press(radio('night'));
    expect(pill().textContent).toContain('Tonight');
    expect(screen.getByTestId('wf-win-prev')).toBeDisabled();
  });
});

describe('Night before the nights have arrived', () => {
  it('lands on the first night when they do, with no empty note left behind', async () => {
    const loading = { status: 'loading', data: null, stamp: '', retry: vi.fn() };
    const { rerender } = render(view({ nights: loading }));
    await press(radio('night'));
    await act(async () => { rerender(view()); });
    await waitFor(() => expect(pill().textContent).toContain('Tonight'));
    expect(screen.queryByTestId('night-note-empty')).not.toBeInTheDocument();
  });

  it('drops a held door when the view closes', async () => {
    const loading = { status: 'loading', data: null, stamp: '', retry: vi.fn() };
    const stub = screenStub();
    const planHandoff = { source: 'plan', nonce: 1, night: { date: TODAY, layer: 'ASTRO' } };
    const { rerender } = render(view({ nights: loading, planHandoff }, stub));
    await act(async () => { rerender(view({ nights: loading, planHandoff }, { ...stub, open: false })); });
    await act(async () => { rerender(view({ planHandoff }, { ...stub, open: true })); });
    expect(checked()).toBe('sun');
  });
});

describe('the view closing late in the day', () => {
  it('reopens on the next window, not the sunset that has passed', async () => {
    const onSelectDate = vi.fn();
    const stub = screenStub();
    const { rerender } = render(view({ onSelectDate }, stub));
    vi.setSystemTime(new Date(`${TODAY}T20:00:00Z`));
    await act(async () => { rerender(view({ onSelectDate }, { ...stub, open: false })); });
    expect(onSelectDate).toHaveBeenLastCalledWith(TOMORROW);
  });
});

describe('the older-day arrow', () => {
  it('is not offered in Night', async () => {
    render(view({ canLoadOlder: true, olderDayDate: '2026-09-01', onLoadOlderDay: vi.fn() }));
    await press(radio('night'));
    expect(screen.getByTestId('wf-win-prev')).toBeDisabled();
  });
});

const DAY3 = '2026-09-04';
const LOADING = { status: 'loading', data: null, stamp: '', retry: () => {} };

describe('the combined client review', () => {
  it('reopens after sunset on tomorrow\'s sunrise, not tomorrow\'s sunset', async () => {
    const onSelectDate = vi.fn();
    const stub = screenStub();
    const { rerender } = render(view({ onSelectDate }, stub));
    await press(radio('night'));
    vi.setSystemTime(new Date(`${TODAY}T20:00:00Z`));
    await act(async () => { rerender(view({ onSelectDate }, { ...stub, open: false })); });
    await act(async () => { rerender(view({ onSelectDate, date: TOMORROW }, { ...stub, open: true })); });
    expect(checked()).toBe('sun');
    expect(pill()).toHaveTextContent(/sunrise/i);
  });

  it('opens Night on an aurora that arrived after a visit to a night that had none', async () => {
    const before = readyNights([night(TODAY, { nightEvent: null }), night(TOMORROW)]);
    const { rerender } = render(view({ nights: before }));
    await press(radio('night'));
    await press(radio('sun'));
    await act(async () => { rerender(view({ nights: NIGHTS })); });
    await press(radio('night'));
    expect(pill()).toHaveTextContent(/aurora/i);
  });

  it('forgets a press on Night once a door lands on a Sun window', async () => {
    const { rerender } = render(view({ nights: LOADING }));
    await press(radio('night'));
    const planHandoff = { source: 'plan', nonce: 1, eventType: 'SUNSET' };
    await act(async () => { rerender(view({ nights: LOADING, planHandoff })); });
    await act(async () => { rerender(view({ planHandoff })); });
    expect(checked()).toBe('sun');
  });

  it('lets the night door win over a press on Night made while it was loading', async () => {
    const planHandoff = { source: 'plan', nonce: 1, night: { date: TOMORROW, layer: 'ASTRO' } };
    const onSelectDate = vi.fn();
    const { rerender } = render(view({ nights: LOADING, planHandoff, onSelectDate }));
    await press(radio('night'));
    await act(async () => { rerender(view({ planHandoff, onSelectDate })); });
    await waitFor(() => expect(onSelectDate).toHaveBeenLastCalledWith(TOMORROW, { isNight: true }));
  });

  const EVENTS_ONLY = { nightSkyEvents: true, darkSkyNights: false };
  const meteors = { kind: 'METEOR', label: 'Meteors', topicId: null };
  const ENDS = { currentNightEndsAt: `${TOMORROW}T06:00:00Z` };

  async function throughDawn(nights) {
    const { rerender } = render(view({ nights, interests: EVENTS_ONLY }));
    await press(radio('night'));
    vi.setSystemTime(new Date(`${TOMORROW}T09:00:00Z`));
    await act(async () => { rerender(view({ nights, interests: EVENTS_ONLY, date: TOMORROW })); });
  }

  it('moves an events reader on to their next night at dawn', async () => {
    await throughDawn(readyNights(
      [night(TODAY, { nightEvent: meteors }), night(TOMORROW), night(DAY3, { nightEvent: meteors })], ENDS,
    ));
    expect(checked()).toBe('night');
    // The fourth, which on the third is "Tomorrow night".
    await waitFor(() => expect(pill()).toHaveTextContent(/tomorrow night/i));
  });

  it('says there is nothing at dawn when no later night has an event', async () => {
    await throughDawn(readyNights([night(TODAY, { nightEvent: meteors }), night(TOMORROW)], ENDS));
    await waitFor(() => expect(screen.getByTestId('night-note-empty')).toBeInTheDocument());
  });

  it('shows tonight from "Show dark-sky forecast", whatever date was on screen', async () => {
    const onSelectDate = vi.fn();
    render(view({
      nights: readyNights([night(TODAY), night(TOMORROW)]), interests: EVENTS_ONLY, date: TOMORROW, onSelectDate,
    }));
    await press(radio('night'));
    await press(screen.getByRole('button', { name: 'Show dark-sky forecast' }));
    expect(onSelectDate).toHaveBeenLastCalledWith(TODAY, { isNight: true });
  });

  it('opens an aurora door on dark sky for LITE when the nights failed, asking no Pro endpoint', async () => {
    mapViewState.role = 'LITE_USER';
    const planHandoff = { source: 'plan', nonce: 1, night: { date: TODAY, layer: 'AURORA' } };
    render(view({ nights: { status: 'failed', data: null, stamp: '', retry: () => {} }, planHandoff }));
    await waitFor(() => expect(checked()).toBe('night'));
    expect(auroraApi.getAuroraForecastResults).not.toHaveBeenCalled();
  });
});
