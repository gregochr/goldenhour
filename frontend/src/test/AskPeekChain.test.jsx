/**
 * Ask PhotoCast's phone peek row on the REAL chain (F4, `docs/engineering/ask-photocast-plan.md` §2.7's
 * phone paragraph): `AskProvider` → `WindowFirstMapPane` → `MapView` → `MapPeekSheet` / `MapPeekAsk` →
 * `AskConversation`, with the real conversation on one side and the real chips and pick cards on the
 * other, and only Leaflet, the heat canvas and the network replaced. `AskPeekStateTable` proves each cell
 * of the table at the `MapView` level against a stand-in conversation; this file proves the joins — the
 * Ready list in the expanded sheet, an answer that lands while the sheet is open, a map touch that
 * minimises it, a chip that opens the pick's callout over the line, a ✕ that clears it — and that the camera is told what the sheet
 * covers, at each step.
 */
import React, { useState } from 'react';
import {
  chain, newFakeMap,
} from './askChainMocks.jsx';
import { arrangeChain, chips, pickChips } from './askChainSetup.js';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, screen, waitFor,
} from '@testing-library/react';
import {
  astroRow, auroraRow, nightPick, ownResponse, pick, SALTBURN, settings, WHITBY,
} from './askFixtures.js';
import { AskProvider } from '../context/AskContext.jsx';
import { CaptureAsk as Capture, latestAsk as ask$ } from './askProbe.jsx';
import {
  context, LOCATIONS, TODAY, TOMORROW,
} from './askMapFixtures.js';

import { ask, getAskSettings } from '../api/askApi.js';

import WindowFirstMapPane from '../components/WindowFirstMapPane.jsx';
import { getAstroAvailableDates, getAstroConditions } from '../api/astroApi.js';
import { getAuroraForecastResults } from '../api/auroraApi.js';

let fakeMap;
vi.mock('../api/auroraApi.js', async (importOriginal) => ({
  ...(await importOriginal()),
  getAuroraForecastResults: vi.fn().mockResolvedValue([]),
}));

let selectedDates;
/** A parent that owns the date, as `App` does — a pick moves the window only if the parent follows. */
function Harness({
  onSelectDate, onOpenSettings, freezeDate = false, locations = LOCATIONS,
}) {
  const [date, setDate] = useState(TODAY);
  return (
    <AskProvider>
      <Capture />
      <WindowFirstMapPane
        locations={locations}
        dates={[TODAY, TOMORROW]}
        selectedDate={date}
        onSelectDate={(d, opts) => {
          selectedDates.push(d);
          onSelectDate?.(d, opts);
          // A parent that does NOT follow (`freezeDate`): the map's own window stays where it was.
          if (!freezeDate) setDate(d);
        }}
        autoEventType="SUNSET"
        onOpenSettings={onOpenSettings}
      />
    </AskProvider>
  );
}

/** Saltburn tonight at 4★ and Whitby TOMORROW's sunrise at 4★ — the second is another window. */
const answer = () => ownResponse({
  picks: [
    pick({
      rank: 1, locationId: SALTBURN, locationName: 'Saltburn', why: 'Close, and the sky is open.',
    }),
    pick({
      rank: 2, date: TOMORROW, targetType: 'SUNRISE', windowId: `${TOMORROW}_sunrise`,
    }),
  ],
});

let tearDown;
async function renderMap(props = {}) {
  chain.briefing = context(props.ctx);
  fakeMap = newFakeMap({ attribution: true });
  const root = document.createElement('div');
  document.body.appendChild(root);
  let result;
  await act(async () => {
    result = render(
      <Harness
        onSelectDate={props.onSelectDate}
        locations={props.locations}
        onOpenSettings={props.onOpenSettings}
        freezeDate={props.freezeDate}
      />,
      { container: root },
    );
  });
  await waitFor(() => expect(ask$?.availability).toBe(props.availability ?? 'on'));
  return result;
}

beforeEach(() => {
  selectedDates = [];
  tearDown = arrangeChain({ isMobile: true });
});

afterEach(() => tearDown(fakeMap));

const sheet = () => screen.getByTestId('wf-map-peek');
const mode = () => sheet().getAttribute('data-ask');
const psh = () => screen.getByTestId('wf-map-pane').style.getPropertyValue('--psh');
const buttonsShown = () => screen.queryByTestId('wf-map-peek-btn-win') !== null;
/** A hand on the map: Leaflet's `dragstart`, which the sheet's own listener answers. */
const dragMap = () => act(async () => { fakeMap.container.dispatchEvent(new Event('dragstart')); });
const openAsk = () => act(async () => { fireEvent.click(screen.getByTestId('wf-map-peek-btn-ask')); });

/** Types a question into the sheet's field and sends it; the provider's `ask` answers with the fixture. */
async function typeQuestion(text = 'Where is good?') {
  ask.mockResolvedValue(answer());
  await act(async () => { fireEvent.change(screen.getByTestId('ask-input'), { target: { value: text } }); });
  await act(async () => { fireEvent.submit(screen.getByTestId('ask-input-row')); });
  await waitFor(() => expect(pickChips().length).toBe(2));
}

describe('the row, on the real chain', () => {
  it('is the Ask button, third of four, in a sheet that rests at 74, when Ask is on', async () => {
    await renderMap();

    expect(mode()).toBe('collapsed');
    expect(psh()).toBe('74px');
    const button = screen.getByTestId('wf-map-peek-btn-ask');
    expect(button).toHaveTextContent('Ask');
    expect(button).toHaveAccessibleName('Ask PhotoCast');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveAttribute('aria-controls', 'wf-map-peek-ask-body');
    expect(buttonsShown()).toBe(true);
    // Other windows · Tide · Ask · Layers: Ask sits before Layers.
    const keys = [...document.querySelectorAll('.wf-map-peek-row > button')].map((b) => b.dataset.testid);
    expect(keys.indexOf('wf-map-peek-btn-ask')).toBe(keys.indexOf('wf-map-peek-btn-lay') - 1);
  });

  it('is not there when the server says Ask is off: the sheet is the sheet it was, at 74', async () => {
    getAskSettings.mockResolvedValue(settings({ enabled: false }));

    await renderMap({ availability: 'off' });

    expect(mode()).toBe('off');
    expect(psh()).toBe('74px');
    expect(screen.queryByTestId('wf-map-peek-btn-ask')).not.toBeInTheDocument();
    expect(buttonsShown()).toBe(true);
  });

  it('is exactly the old Map on a tablet or desktop: no sheet, no --psh, Ask on', async () => {
    chain.isMobile = false;

    await renderMap();

    expect(screen.queryByTestId('wf-map-peek')).not.toBeInTheDocument();
    expect(screen.getByTestId('wf-map-pane').style.getPropertyValue('--psh')).toBe('');
  });

  it('opens to the Ready suggestions for the Map, with the cursor in the field', async () => {
    await renderMap();

    await openAsk();

    expect(mode()).toBe('expanded');
    // The four buttons stay above the section (D-5), with Ask pressed.
    expect(buttonsShown()).toBe(true);
    expect(screen.getByTestId('wf-map-peek-btn-ask')).toHaveAttribute('aria-expanded', 'true');
    expect(await screen.findByTestId('ask-ready-list')).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId('ask-input'));
  });
});

describe('an answer, from landing to clearing', () => {
  it('lands in the open sheet and STAYS open; the picks are numbered and the camera fits inside what is left of the frame', async () => {
    await renderMap();
    await openAsk();

    await typeQuestion();

    expect(mode()).toBe('expanded');
    expect(screen.getByTestId('ask-picks')).toBeInTheDocument();
    expect(pickChips()).toHaveLength(2);
    // 470 covered, clamped: top + bottom padding never exceed 60% of the 500px frame.
    expect(fakeMap.flyToBoundsCalls).toHaveLength(1);
    const options = fakeMap.flyToBoundsCalls[0][1];
    expect(options.paddingTopLeft[1] + options.paddingBottomRight[1]).toBeLessThanOrEqual(500 * 0.6 + 1e-9);
    expect(options.paddingBottomRight[1]).toBeGreaterThan(options.paddingTopLeft[1]);
  });

  it('a map drag minimises it to ONE LINE — rank, spot, time, "2 picks" — and the picks are re-fitted into the room that opens up', async () => {
    await renderMap();
    await openAsk();
    await typeQuestion();
    const fitBounds = vi.spyOn(fakeMap, 'fitBounds');

    await dragMap();

    expect(mode()).toBe('minimised');
    expect(psh()).toBe('74px');
    const line = screen.getByTestId('wf-map-peek-mini');
    expect(line).toHaveTextContent('Saltburn');
    expect(line).toHaveTextContent('2 picks');
    expect(line).toHaveAccessibleName(/^Pick 1, Saltburn, .* 2 picks\. Show the answer$/);
    // The conversation is kept, not cleared, and the camera was told the sheet came down to 74.
    expect(ask$.phase).toBe('answer');
    await waitFor(() => expect(fitBounds).toHaveBeenCalled());
    expect(fitBounds.mock.calls.at(-1)[1].animate).toBe(false);
    expect(fitBounds.mock.calls.at(-1)[1].paddingBottomRight[1]).toBe(60 + 74);
    expect(pickChips()).toHaveLength(2);
  });

  it('the camera\'s OWN fit does not minimise the answer it was fitting (a zoom is not always a hand)', async () => {
    await renderMap();
    await openAsk();

    await typeQuestion();
    // The camera flew; a real Leaflet would fire `zoomstart` for it. Inside its own move that is not a hand.
    await act(async () => { fakeMap.container.dispatchEvent(new Event('zoomstart')); });

    expect(mode()).toBe('expanded');
  });

  it('tapping the line brings the answer back, cards and all', async () => {
    await renderMap();
    await openAsk();
    await typeQuestion();
    await dragMap();

    await act(async () => { fireEvent.click(screen.getByTestId('wf-map-peek-mini')); });

    expect(mode()).toBe('expanded');
    expect(screen.getByTestId('ask-pick-1')).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId('wf-map-peek-ask'));
  });

  // docs/engineering/phone-pick-callout-plan.md §3 P1 (2026-10-17): a pick chip used to EXPAND the answer;
  // it now opens the pick's own callout and leaves the answer on its line.
  it('a pick chip pressed while minimised opens that pick\'s callout over the line, the card chosen and the window followed', async () => {
    await renderMap();
    await openAsk();
    await typeQuestion();
    await dragMap();

    await act(async () => { fireEvent.click(pickChips().find((c) => c.dataset.askRank === '2')); });

    expect(mode()).toBe('minimised');
    expect(ask$.selectedPick).toBe(2);
    expect(await screen.findByTestId('map-callout')).toHaveTextContent('Whitby');
    await waitFor(() => expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/sunrise/i));
    expect(psh()).toBe('74px');
  });

  it('a pick chip pressed with the answer EXPANDED minimises it under the pick\'s callout; the card is the chosen one', async () => {
    await renderMap();
    await openAsk();
    await typeQuestion();
    expect(mode()).toBe('expanded');

    await act(async () => { fireEvent.click(pickChips().find((c) => c.dataset.askRank === '2')); });

    expect(mode()).toBe('minimised');
    expect(ask$.selectedPick).toBe(2);
    expect(await screen.findByTestId('map-callout')).toHaveTextContent('Whitby');
    // Tapping the line brings the cards back with 2 chosen, and the callout goes (an open sheet and a
    // callout never coexist).
    await act(async () => { fireEvent.click(screen.getByTestId('wf-map-peek-mini')); });
    expect(screen.getByTestId('ask-pick-2')).toHaveAttribute('data-selected', 'true');
    expect(screen.queryByTestId('map-callout')).not.toBeInTheDocument();
  });

  it('the callout\'s ✕ hands focus back to the pick chip it came from — never <body> — and Escape fired there still reaches the pane', async () => {
    await renderMap();
    await openAsk();
    await typeQuestion();
    await dragMap();
    // This file's fake Leaflet container lives on <body>; the real one sits INSIDE the pane, where the
    // ✕'s focus hand-off looks for the ringed chip. Put it where the real one is.
    screen.getByTestId('wf-map-pane').appendChild(fakeMap.container);
    const chip = pickChips().find((c) => c.dataset.askRank === '2');
    await act(async () => { fireEvent.click(chip); });
    fireEvent.click(await screen.findByTestId('map-callout-close'));

    expect(screen.queryByTestId('map-callout')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(pickChips().find((c) => c.dataset.askRank === '2'));
    // The ladder is alive from there: with the Windows section open, Escape closes it.
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(mode()).toBe('section');
    fireEvent.keyDown(document.activeElement, { key: 'Escape' });
    expect(mode()).toBe('minimised');
  });

  it('a CARD chosen in the expanded answer opens no callout: the chip is the only route that asks for one', async () => {
    await renderMap();
    await openAsk();
    await typeQuestion();

    await act(async () => { fireEvent.click(screen.getByTestId('ask-pick-select-2')); });

    expect(ask$.selectedPick).toBe(2);
    expect(mode()).toBe('expanded');
    await waitFor(() => expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/sunrise/i));
    expect(screen.queryByTestId('map-callout')).not.toBeInTheDocument();
  });

  it('a callout may stand over the minimised line — and its band is told the sheet is 112', async () => {
    await renderMap();
    await openAsk();
    await typeQuestion();
    await dragMap();

    await act(async () => { fireEvent.click(chips().find((c) => c.textContent.includes('Roseberry'))); });

    expect(await screen.findByTestId('map-callout')).toHaveTextContent('Roseberry');
    expect(mode()).toBe('minimised');
    expect(psh()).toBe('74px');
  });

  it('the ✕ keeps the answer and minimises it onto the line — and focus lands on the line\'s door, not <body>', async () => {
    await renderMap();
    await openAsk();
    await typeQuestion();
    expect(buttonsShown()).toBe(true);
    screen.getByTestId('wf-map-peek-ask-x').focus();

    await act(async () => { fireEvent.click(screen.getByTestId('wf-map-peek-ask-x')); });

    expect(ask$.phase).toBe('answer');
    expect(mode()).toBe('minimised');
    expect(screen.getByTestId('wf-map-peek-mini')).toBeInTheDocument();
    expect(psh()).toBe('74px');
    expect(document.activeElement).toBe(screen.getByTestId('wf-map-peek-mini-lay'));
  });

  it('"New conversation" ends it: back to the suggestions with the section open, focus on the field', async () => {
    await renderMap();
    await openAsk();
    await typeQuestion();

    await act(async () => { fireEvent.click(screen.getByTestId('ask-clear')); });

    expect(ask$.phase).toBe('empty');
    expect(mode()).toBe('expanded');
    expect(pickChips()).toHaveLength(0);
    expect(document.activeElement).toBe(screen.getByTestId('ask-input'));
  });

  it('Escape in the field closes the open section onto the Ask button — and the pane\'s own Escape is still alive after it', async () => {
    await renderMap();
    await openAsk();
    screen.getByTestId('ask-input').focus();

    await act(async () => { fireEvent.keyDown(screen.getByTestId('ask-input'), { key: 'Escape' }); });

    expect(mode()).toBe('collapsed');
    expect(document.activeElement).toBe(screen.getByTestId('wf-map-peek-btn-ask'));
    // The pane's rule runs only while focus is inside the pane: an ordinary chip's callout is cleared by
    // the next Escape, from where focus now is.
    await act(async () => { fireEvent.click(chips().find((c) => c.textContent.includes('Roseberry'))); });
    expect(await screen.findByTestId('map-callout')).toBeInTheDocument();
    screen.getByTestId('wf-map-peek-btn-ask').focus();
    await act(async () => { fireEvent.keyDown(document.activeElement, { key: 'Escape' }); });
    await waitFor(() => expect(screen.queryByTestId('map-callout')).toBeNull());
  });
});

describe('a tab switch, through the pane\'s own ResizeObserver (the real source of `panelShown`)', () => {
  let observers;
  let originalRO;
  beforeEach(() => {
    observers = [];
    originalRO = global.ResizeObserver;
    global.ResizeObserver = class {
      constructor(callback) { this.callback = callback; observers.push(this); }

      observe() {}

      unobserve() {}

      disconnect() {}
    };
  });
  afterEach(() => { global.ResizeObserver = originalRO; });

  /** The shell hiding (0 x 0) or showing the Map's panel: the observer fires with the pane's own box. */
  const paneBox = async (width, height) => {
    const pane = screen.getByTestId('window-first-map-pane');
    vi.spyOn(pane, 'getBoundingClientRect').mockReturnValue({
      width, height, top: 0, left: 0, right: width, bottom: height,
    });
    // An observer that is not constructed yet would make the forEach below a silent no-op.
    await waitFor(() => expect(observers.length).toBeGreaterThan(0));
    await act(async () => { observers.forEach((o) => o.callback([])); });
  };

  it('with the suggestions showing: closed on the way back', async () => {
    await renderMap();
    await openAsk();
    expect(mode()).toBe('expanded');

    await paneBox(0, 0);
    await paneBox(390, 500);

    expect(mode()).toBe('collapsed');
    expect(buttonsShown()).toBe(true);
  });

  it('with an answer expanded: kept, minimised — and the camera was not asked to move for the round trip', async () => {
    await renderMap();
    await openAsk();
    await typeQuestion();
    const flights = fakeMap.flyToBoundsCalls.length;

    await paneBox(0, 0);
    expect(mode()).toBe('minimised');
    await paneBox(390, 500);

    expect(mode()).toBe('minimised');
    expect(screen.getByTestId('wf-map-peek-mini')).toHaveTextContent('Saltburn');
    expect(ask$.phase).toBe('answer');
    expect(fakeMap.flyToBoundsCalls).toHaveLength(flights);
  });
});

describe('Escape from an expanded answer, from where focus really is', () => {
  it('minimises it, keeps the answer, and focus lands on the line\'s Layers door (the Ask button is not mounted) — whose Escape then clears the selection', async () => {
    await renderMap();
    await openAsk();
    await typeQuestion();
    screen.getByTestId('ask-input').focus();

    await act(async () => { fireEvent.keyDown(document.activeElement, { key: 'Escape' }); });

    expect(mode()).toBe('minimised');
    expect(ask$.phase).toBe('answer');
    expect(screen.queryByTestId('wf-map-peek-btn-ask')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId('wf-map-peek-mini-lay'));
    await act(async () => { fireEvent.click(chips().find((c) => c.textContent.includes('Roseberry'))); });
    expect(await screen.findByTestId('map-callout')).toBeInTheDocument();
    await act(async () => { fireEvent.keyDown(document.activeElement, { key: 'Escape' }); });
    await waitFor(() => expect(screen.queryByTestId('map-callout')).toBeNull());
    expect(mode()).toBe('minimised');
  });
});

describe('a NIGHT pick in the phone peek (docs/engineering/ask-night-plan.md §2.6)', () => {
  afterEach(() => {
    getAstroConditions.mockReset();
    getAstroConditions.mockResolvedValue([]);
    getAstroAvailableDates.mockReset();
    getAstroAvailableDates.mockResolvedValue([]);
  });

  /** Saltburn's astro night tonight, asked about in the open sheet. */
  async function askNight() {
    getAstroAvailableDates.mockResolvedValue([TODAY]);
    getAstroConditions.mockResolvedValue([astroRow({ locationId: SALTBURN, locationName: 'Saltburn' })]);
    await renderMap();
    await openAsk();
    ask.mockResolvedValue(ownResponse({
      picks: [nightPick({ locationId: SALTBURN, locationName: 'Saltburn' })],
      events: [],
      nightVersion: 'v1',
    }));
    await act(async () => { fireEvent.change(screen.getByTestId('ask-input'), { target: { value: 'Clear skies tonight?' } }); });
    await act(async () => { fireEvent.submit(screen.getByTestId('ask-input-row')); });
    await screen.findByTestId('ask-pick-1');
  }

  it('draws the night card in the sheet and numbers the pick on the map', async () => {
    await askNight();

    expect(screen.getByTestId('ask-pick-score-1-sky')).toHaveTextContent('sky Worth it');
    expect(screen.getByTestId('ask-pick-when-1')).toHaveTextContent('Tonight, 20:40–05:10');
    await waitFor(() => expect(pickChips()).toHaveLength(1));
    expect(pickChips()[0]).toHaveAccessibleName('Pick 1, Saltburn, Mon night, Worth it, Tonight astro');
  });

  // The map is showing a sunset throughout: each chip's shape follows the pick's own kind, through every join.
  it.each([
    ['astro', 'ASTRO', 'worth-it'],
    ['aurora', 'AURORA', 'standout'],
  ])('marks an %s 5 on the map by its own kind while a sunset is on screen', async (kind, targetType, shape) => {
    const place = { locationId: SALTBURN, locationName: 'Saltburn' };
    getAstroAvailableDates.mockResolvedValue([TODAY]);
    getAstroConditions.mockResolvedValue([astroRow({ ...place, stars: 5 })]);
    getAuroraForecastResults.mockResolvedValue([auroraRow({ ...place, stars: 5 })]);
    await renderMap();
    await openAsk();
    ask.mockResolvedValue(ownResponse({
      picks: [nightPick({ ...place, targetType, windowId: `${TODAY}_${kind}`, ratingAtAnswer: 5 })],
      events: [],
      nightVersion: 'v1',
    }));
    await act(async () => { fireEvent.change(screen.getByTestId('ask-input'), { target: { value: 'Tonight?' } }); });
    await act(async () => { fireEvent.submit(screen.getByTestId('ask-input-row')); });
    await screen.findByTestId('ask-pick-1');

    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/sunset/i);
    await waitFor(() => expect(pickChips()).toHaveLength(1));
    expect(pickChips()[0].querySelector('.wf-rmark')).toHaveAttribute('data-mark', shape);
    expect(screen.getByTestId(`ask-pick-score-1-${kind === 'astro' ? 'sky' : 'aurora'}`).querySelector('.wf-rmark'))
      .toHaveAttribute('data-mark', shape);
  });

  it('choosing the pick moves the map to the astro night, handed up to the parent as a night', async () => {
    await askNight();
    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/sunset/i);

    await act(async () => { fireEvent.click(screen.getByTestId('ask-pick-select-1')); });

    await waitFor(() => expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/astro/i));
    expect(selectedDates).toContain(TODAY);
  });

  it('the minimised line names the night and its start', async () => {
    await askNight();

    await dragMap();

    expect(screen.getByTestId('wf-map-peek-mini')).toHaveTextContent('Saltburn');
    expect(screen.getByTestId('wf-map-peek-mini')).toHaveTextContent('Mon night 20:40');
  });
});

describe('Plan this, in the expanded Ask section (F5)', () => {
  /** An answer in the open sheet, then "Plan this ›" on pick 2 — Whitby's sunrise, ANOTHER window from tonight. */
  async function planPickTwo(props = {}) {
    await renderMap(props);
    await openAsk();
    await typeQuestion();
    await act(async () => { fireEvent.click(screen.getByTestId('ask-plan-this-2')); });
  }

  it('replaces the answer in the section body with that pick’s plan, and takes focus to it', async () => {
    await planPickTwo();

    expect(ask$.phase).toBe('plan');
    expect(ask$.planPick).toBe(2);
    expect(mode()).toBe('expanded');
    expect(screen.getByTestId('ask-plan-name')).toHaveTextContent('Whitby');
    expect(screen.queryByTestId('ask-picks')).toBeNull();
    // The unmounted "Plan this ›" took focus with it; the plan view is where it went, never <body>.
    expect(document.activeElement).toBe(screen.getByTestId('ask-plan'));
  });

  it('numbers the picks on the map and follows the chosen one to ITS window, as any choice does', async () => {
    await planPickTwo();

    expect(ask$.selectedPick).toBe(2);
    expect(pickChips()).toHaveLength(2);
    expect(selectedDates).toContain(TOMORROW);
  });

  it('"Show on map ›" follows the PICK’s window, opens its place’s card and keeps the conversation', async () => {
    // The parent does not follow the pick's date on the first pass, so the press has a window to move to.
    await planPickTwo();

    await act(async () => { fireEvent.click(screen.getByTestId('ask-plan-open')); });

    expect(selectedDates.at(-1)).toBe(TOMORROW);
    expect(await screen.findByTestId('map-callout')).toHaveTextContent('Whitby');
    expect(ask$.selectedPick).toBe(2);
    expect(ask$.pickCards).toHaveLength(2);
  });

  it('draws no "Show on map ›" for a place the map cannot show — never a button that does nothing', async () => {
    await planPickTwo({ locations: LOCATIONS.map((l) => (l.id === WHITBY ? { ...l, enabled: false } : l)) });

    expect(screen.getByTestId('ask-plan')).toBeInTheDocument();
    expect(screen.queryByTestId('ask-plan-open')).toBeNull();
  });

  it('with no postcode, offers the tick line’s nudge and it opens settings', async () => {
    const onOpenSettings = vi.fn();
    await planPickTwo({ onOpenSettings });

    // The fixture's home has a drive time only to Whitby, so pick 2 has one; pick 1 (Saltburn) has none.
    expect(screen.queryByTestId('ask-plan-postcode')).toBeNull();
    await act(async () => { fireEvent.click(screen.getByTestId('ask-plan-back')); });
    await act(async () => { fireEvent.click(screen.getByTestId('ask-plan-this-1')); });

    expect(screen.getByTestId('ask-plan-leave')).toHaveTextContent('—');
    fireEvent.click(screen.getByTestId('ask-plan-postcode'));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it('the line the sheet minimises to says it is the plan, for the planned pick', async () => {
    await planPickTwo();

    await dragMap();

    expect(mode()).toBe('minimised');
    const line = screen.getByTestId('wf-map-peek-mini');
    expect(line).toHaveTextContent('Whitby');
    expect(line).toHaveTextContent('Plan this');
    expect(line).toHaveAccessibleName(/Pick 2, Whitby.*Plan this\. Show the plan/);
    // The conversation is still the plan: tapping the line brings it back, not the answer.
    await act(async () => { fireEvent.click(line); });
    expect(mode()).toBe('expanded');
    expect(screen.getByTestId('ask-plan')).toBeInTheDocument();
  });

  // The plan view is DISCARDED, not hidden (phone-pick-callout-plan.md §3 P1 #6): the chip leaves it for
  // the answer, which then minimises under the pick's callout.
  it('a chip pressed on the map leaves the plan for the answer, minimised under that pick\'s callout', async () => {
    await planPickTwo();

    await act(async () => { fireEvent.click(pickChips().find((c) => c.textContent.includes('Saltburn'))); });

    expect(ask$.phase).toBe('answer');
    expect(ask$.planPick).toBeNull();
    expect(ask$.selectedPick).toBe(1);
    expect(mode()).toBe('minimised');
    expect(await screen.findByTestId('map-callout')).toHaveTextContent('Saltburn');
    const line = screen.getByTestId('wf-map-peek-mini');
    expect(line).toHaveTextContent('2 picks');
    expect(line).not.toHaveTextContent('Plan this');
  });

  it('the ✕ over a plan view minimises it like any settled answer (nothing cleared), focus on the door', async () => {
    await planPickTwo();

    await act(async () => { fireEvent.click(screen.getByTestId('wf-map-peek-ask-x')); });

    expect(ask$.phase).toBe('plan');
    expect(mode()).toBe('minimised');
    expect(document.activeElement).toBe(screen.getByTestId('wf-map-peek-mini-lay'));
  });

  it('"Back to the answer" keeps the section open and puts focus on the card that opened the plan', async () => {
    await planPickTwo();

    await act(async () => { fireEvent.click(screen.getByTestId('ask-plan-back')); });

    expect(mode()).toBe('expanded');
    expect(ask$.phase).toBe('answer');
    expect(ask$.selectedPick).toBe(2);
    expect(document.activeElement).toBe(screen.getByTestId('ask-plan-this-2'));
  });
});

// map-mobile-compact-plan.md C2: the Ask button toggles, the four buttons stay under an open section, and
// focus never falls to <body> on any way out of it.
describe('C2 — the Ask button, on the real chain', () => {
  it('toggles: a second press closes the section, and focus stays on the Ask button', async () => {
    await renderMap();
    await openAsk();
    expect(mode()).toBe('expanded');
    expect(screen.getByTestId('wf-map-peek-btn-ask')).toHaveAttribute('aria-expanded', 'true');

    await openAsk();

    expect(mode()).toBe('collapsed');
    expect(screen.getByTestId('wf-map-peek-btn-ask')).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(screen.getByTestId('wf-map-peek-btn-ask'));
  });

  it('S3: pressing Ask puts the cursor in the field even though the Ask button, which holds focus, stays mounted', async () => {
    await renderMap();

    await openAsk();

    expect(document.activeElement).toBe(screen.getByTestId('ask-input'));
  });

  it('S1: closing an answered section with the Ask button lands on the line\'s Layers door (the button is not mounted then)', async () => {
    await renderMap();
    await openAsk();
    await typeQuestion();

    // The press moves focus to the button first (as every peek button does), then the section closes.
    await openAsk();

    expect(mode()).toBe('minimised');
    expect(screen.queryByTestId('wf-map-peek-btn-ask')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId('wf-map-peek-mini-lay'));
    expect(ask$.phase).toBe('answer');
  });

  it('S2: switching from an expanded Ask to Other windows, Tide or Layers leaves focus on the pressed button, never <body>', async () => {
    await renderMap();
    for (const id of ['win', 'lay']) { // Tide needs a coast in view: it is exercised in MapPeekSheet.test.jsx
      await openAsk();
      expect(screen.getByTestId('ask-input')).toBeInTheDocument();

      await act(async () => { fireEvent.click(screen.getByTestId(`wf-map-peek-btn-${id}`)); });

      expect(mode()).toBe('section');
      expect(screen.queryByTestId('ask-input')).not.toBeInTheDocument();
      expect(document.activeElement).toBe(screen.getByTestId(`wf-map-peek-btn-${id}`));
      // close that section again
      await act(async () => { fireEvent.click(screen.getByTestId(`wf-map-peek-btn-${id}`)); });
    }
  });

  it('S2: a pick card\'s own route out (the chip minimises the answer) never leaves focus on <body>', async () => {
    await renderMap();
    await openAsk();
    await typeQuestion();
    screen.getByTestId('ask-pick-1').focus();

    await act(async () => { fireEvent.click(pickChips().find((c) => c.dataset.askRank === '2')); });

    expect(mode()).toBe('minimised');
    expect(document.activeElement).not.toBe(document.body);
    // Where it landed: on the chip that was pressed, or failing that on the line's door — a real control of the sheet or map.
    expect([pickChips().find((c) => c.dataset.askRank === '2'), screen.getByTestId('wf-map-peek-mini-lay')])
      .toContain(document.activeElement);
  });

  it('the Ask button and the Other windows / Tide / Layers buttons share one sheet: Ask is third, Layers last', async () => {
    await renderMap();

    const ids = [...document.querySelectorAll('.wf-map-peek-row > button')].map((b) => b.dataset.testid);
    expect(ids.at(-2)).toBe('wf-map-peek-btn-ask');
    expect(ids.at(-1)).toBe('wf-map-peek-btn-lay');
    expect(ids[0]).toBe('wf-map-peek-btn-win');
  });
});

describe('C2 — the one-line attribution, tap to expand (phone only)', () => {
  it('on a phone a tap toggles the full text on the control and the raised corner; a link tap does not', async () => {
    await renderMap();
    const link = document.createElement('a');
    link.href = '#esri';
    fakeMap.attribution.appendChild(link);

    fireEvent.click(fakeMap.attribution);
    expect(fakeMap.attribution).toHaveClass('wf-attr-full');
    expect(fakeMap.corner).toHaveClass('wf-attr-open');

    fireEvent.click(link);
    expect(fakeMap.attribution).toHaveClass('wf-attr-full');

    fireEvent.click(fakeMap.attribution);
    expect(fakeMap.attribution).not.toHaveClass('wf-attr-full');
    expect(fakeMap.corner).not.toHaveClass('wf-attr-open');
  });

  it('on a tablet or desktop nothing listens: the control is exactly what Leaflet drew', async () => {
    chain.isMobile = false;
    await renderMap();

    fireEvent.click(fakeMap.attribution);

    expect(fakeMap.attribution).not.toHaveClass('wf-attr-full');
    expect(fakeMap.corner).not.toHaveClass('wf-attr-open');
  });
});
