/**
 * The map's words for an older day that failed to load: the window control's status region, the line beside the pill
 * and in the menu, the phone sheet's line, and when each goes away.
 */
import React from 'react';
import {
  describe, it, expect, vi,
} from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import WindowControl from '../components/map/WindowControl.jsx';
import { MapPeekWindowsSection } from '../components/map/MapPeekSheet.jsx';
import { OlderDayFailureProvider } from '../context/OlderDayFailureContext.jsx';
import { MapScreenContext } from '../context/MapScreenContext.jsx';
import AppMain from '../components/app/AppMain.jsx';
import MapTopLeftChrome from '../components/map/MapTopLeftChrome.jsx';

let mobile = false;
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => mobile }));
vi.mock('../components/WindowFirstShell.jsx', async () => {
  const { useOlderDayFailure } = await import('../context/OlderDayFailureContext.jsx');
  function ShellStandIn() {
    return <p data-testid="offered">{useOlderDayFailure()?.date}</p>;
  }
  return { default: ShellStandIn };
});

const OLDER = '2026-08-28';
const LINE = "Couldn't load Fri 28. Try again.";

const solar = (id, date, eventType) => ({
  id, kind: 'solar', eventType, date, label: 'Today', time: '06:30', bestRating: 4, scored: true, badges: [],
});
const EVENTS = [solar('a', '2026-09-02', 'SUNRISE'), solar('b', '2026-09-02', 'SUNSET')];

function setUp({
  date = OLDER, open = true, control = {}, clear = vi.fn(),
} = {}) {
  const element = (next) => (
    <MapScreenContext.Provider value={{ open: next.open }}>
      <OlderDayFailureProvider date={next.date} onClear={clear}>
        <WindowControl
          events={EVENTS}
          activeIndex={0}
          onSelect={() => {}}
          todayStr="2026-09-02"
          canLoadOlder
          olderDayLabel="Fri 28"
          onLoadOlderDay={() => {}}
          {...next.control}
        />
      </OlderDayFailureProvider>
    </MapScreenContext.Provider>
  );
  const view = render(element({ date, open, control }));
  return {
    clear,
    update: (next) => view.rerender(element({ date, open, control, ...next })),
  };
}

const status = () => screen.getByTestId('wf-win-status');
const beside = () => screen.queryByTestId('wf-win-failed');

describe('a failed older-day load on the window control', () => {
  it('says it once in the status region, and draws it beside the pill', () => {
    mobile = false;
    setUp();
    expect(status().textContent).toBe(LINE);
    expect(beside().textContent).toBe(LINE);
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  it('draws it in the menu too', () => {
    mobile = false;
    setUp();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(screen.getByTestId('wf-win-failed-row').textContent).toBe(LINE);
  });

  it('takes the "is better" line’s place', () => {
    mobile = false;
    setUp({ control: { betterNext: { row: EVENTS[1], text: 'Tonight is better', tier: 'WORTH_IT' } } });
    expect(beside()).not.toBeNull();
    expect(screen.queryByTestId('wf-win-better')).toBeNull();
  });

  it('draws no line beside the pill on a phone, and still says it', () => {
    mobile = true;
    setUp();
    expect(beside()).toBeNull();
    expect(status().textContent).toBe(LINE);
    mobile = false;
  });

  it.each([
    ['another day is now the one on offer', { olderDayLabel: 'Thu 27' }],
    ['there is nothing left to load', { canLoadOlder: false }],
    ['a fetch is under way', { olderDayLoadingLabel: 'Fri 28' }],
  ])('says nothing when %s', (_why, control) => {
    mobile = false;
    setUp({ control });
    expect(beside()).toBeNull();
    expect(status().textContent).not.toContain("Couldn't");
  });

  it('keeps it through the menu opening and closing', () => {
    mobile = false;
    const { clear } = setUp();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(clear).not.toHaveBeenCalled();
  });

  it('drops it when another window is chosen', () => {
    mobile = false;
    const { clear, update } = setUp();
    update({ control: { activeIndex: 1 } });
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it('drops it when the map view closes', () => {
    mobile = false;
    const { clear, update } = setUp();
    update({ open: false });
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it('drops a failure that arrives after the view has closed', () => {
    mobile = false;
    const { clear, update } = setUp({ date: null, open: false });
    clear.mockClear();
    update({ date: OLDER });
    expect(clear).toHaveBeenCalledTimes(1);
  });
});

describe('a failed older-day load on the phone sheet', () => {
  const sheet = (date) => render(
    <OlderDayFailureProvider date={date} onClear={() => {}}>
      <MapPeekWindowsSection
        heading="H" rows={[]} verdicts={new Map()} onSelect={() => {}} canLoadOlder olderDayLabel="Fri 28"
        onLoadOlderDay={() => {}}
      />
    </OlderDayFailureProvider>,
  );

  it('draws the same sentence, without a second announcement', () => {
    sheet(OLDER);
    expect(screen.getByTestId('wf-map-peek-failed').textContent).toBe(LINE);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('draws nothing with no failure', () => {
    sheet(null);
    expect(screen.queryByTestId('wf-map-peek-failed')).toBeNull();
  });
});

describe('a failed older-day load on the phone’s map', () => {
  const chrome = ({ phone = true, expanded = false, date = OLDER } = {}) => {
    const view = render(
      <OlderDayFailureProvider date={date} onClear={() => {}}>
        <MapTopLeftChrome
          windowSlot={document.createElement('div')}
          windowControl={{ events: [], activeIndex: 0, onSelect: () => {}, pillOverride: phone ? { expanded } : null }}
          olderDay={{ canLoad: true, label: 'Fri 28' }}
          bestBet={{}}
          pulldown={{ phone, onOpenChange: () => {}, bigSeas: {} }}
          warnings={{ eventKey: 'a', warnings: [] }}
          find={{}}
        />
      </OlderDayFailureProvider>,
    );
    return view;
  };
  const row = () => screen.queryByTestId('wf-map-older-failed');

  it('draws the sentence as the last row, outside any live region', () => {
    chrome();
    expect(row().textContent).toBe(LINE);
    expect(screen.getByTestId('wf-map-chrome-tl').lastElementChild).toBe(row());
    expect(row().closest('[aria-live],[role="status"],[role="alert"]')).toBeNull();
  });

  it.each([
    ['on a wider screen', { phone: false }],
    ['while the sheet’s windows are open', { expanded: true }],
    ['with no failure', { date: null }],
  ])('draws no row %s', (_when, given) => {
    chrome(given);
    expect(row()).toBeNull();
  });
});

describe('the page’s offer of a failed older day', () => {
  it('reaches what the shell draws', () => {
    render(
      <AppMain
        bridge={{}}
        settings={{}}
        reader={{}}
        forecasts={{ olderDayFailure: OLDER }}
        dateDomain={{ visibleLocations: [], allDates: [] }}
        handoffs={{}}
        bannerDoors={{ operations: {} }}
        lifted={{}}
        session={{ isAdmin: false, rewind: {} }}
      />,
    );
    expect(screen.getByTestId('offered').textContent).toBe(OLDER);
  });
});
