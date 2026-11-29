/**
 * `components/map/MapPlacePanel.jsx` sharing Ask's column (docs/engineering/map-place-panel-plan.md K5, section 3 and
 * section 6 #15 to #24): hosted in the dock's slot with "‹ Back to Ask" in place of the close button, Escape that does
 * the same, "Pick n of N" with its arrows, the host that MOVES between the map's edge and the slot instead of
 * remounting, the pan that has no panel to clear while stacked, and the cover that makes Ask's body inert.
 *
 * The map-side wiring (which mode, the pick door, Back's focus) is `MapViewAsk.test.jsx`'s; the dock's half is
 * `AskShellPlaceSlot.test.jsx`; the stylesheet is `mapPlacePanelCascade.test.jsx`.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, screen, within,
} from '@testing-library/react';
import { AskPlaceSlotContext, createCoverStore } from '../context/AskPlaceSlotContext.jsx';
import {
  LOCATION, OTHER, SUNSET_EVENT, makeMap,
} from './placePanelKit.jsx';

let currentMap = null;
vi.mock('react-leaflet', () => ({ useMap: () => currentMap }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));
vi.mock('../utils/askCamera.js', async (importOriginal) => ({
  ...(await importOriginal()),
  prefersReducedMotion: () => false,
}));

import MapPlacePanel from '../components/map/MapPlacePanel.jsx';

/** An Ask dock's stage: the body (with a field in it) and the slot the panel stacks in. */
function makeStage() {
  const stage = document.createElement('div');
  stage.className = 'wf-ask-dock-stage';
  const body = document.createElement('div');
  const field = document.createElement('input');
  body.appendChild(field);
  const slot = document.createElement('div');
  slot.setAttribute('data-place-slot', '');
  stage.append(body, slot);
  document.body.appendChild(stage);
  return { stage, body, field, slot };
}

const NAV = {
  n: 2, total: 3, canPrev: true, canNext: true, onStep: vi.fn(),
};

let cover;
let stageParts;

function panel(props = {}) {
  return (
    <AskPlaceSlotContext.Provider value={{ cover }}>
      <MapPlacePanel
        location={LOCATION}
        event={SUNSET_EVENT}
        rating={4}
        ratingKnown
        {...props}
      />
    </AskPlaceSlotContext.Provider>
  );
}

async function mount(props = {}) {
  let result;
  await act(async () => { result = render(panel(props)); });
  return result;
}

beforeEach(() => {
  currentMap = makeMap();
  cover = createCoverStore();
  stageParts = makeStage();
  NAV.onStep.mockReset();
});

afterEach(() => {
  currentMap = null;
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('hosted over Ask', () => {
  it('lives in the dock\'s slot, not the map\'s chrome root, with the ring left on the map', async () => {
    await mount({ stackNode: stageParts.slot });

    const root = screen.getByTestId('map-callout');
    expect(stageParts.slot).toContainElement(root);
    expect(root).toHaveAttribute('data-placement', 'stacked');
    expect(currentMap.container.parentElement).not.toContainElement(root);
    // The ring marks the place on the map whichever column the panel is in.
    expect(currentMap.container.parentElement).toContainElement(screen.getByTestId('map-selection-ring'));
    expect(stageParts.slot).not.toContainElement(screen.getByTestId('map-selection-ring'));
  });

  it('shows "Back to Ask" in the bar and no close button (the bookmark stays)', async () => {
    const onBackToAsk = vi.fn();
    const onClose = vi.fn();
    await mount({ stackNode: stageParts.slot, onBackToAsk, onClose });

    expect(within(screen.getByTestId('map-place-bar')).getByTestId('map-place-back')).toHaveTextContent('Back to Ask');
    expect(screen.queryByTestId('map-callout-close')).toBeNull();
    expect(within(screen.getByTestId('map-callout-head')).getByText('Bamburgh')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('map-place-back'));
    expect(onBackToAsk).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps the close button, and no Back, at the map\'s edge', async () => {
    await mount({});

    expect(screen.getByTestId('map-callout')).toHaveAttribute('data-placement', 'edge');
    expect(screen.getByTestId('map-callout-close')).toBeInTheDocument();
    expect(screen.queryByTestId('map-place-back')).toBeNull();
    expect(screen.queryByTestId('map-place-bar')).toBeNull();
  });

  it('Escape inside it is Back to Ask: the press is answered here and goes no further', async () => {
    const onBackToAsk = vi.fn();
    const above = vi.fn();
    await mount({ stackNode: stageParts.slot, onBackToAsk });
    // What would hear the same press further up: Ask's own listener on the dock, and the map view's on the document.
    stageParts.stage.addEventListener('keydown', above);
    document.addEventListener('keydown', above);

    const notPrevented = fireEvent.keyDown(screen.getByTestId('map-place-back'), { key: 'Escape' });

    expect(onBackToAsk).toHaveBeenCalledTimes(1);
    expect(notPrevented).toBe(false);
    expect(above).not.toHaveBeenCalled();
    document.removeEventListener('keydown', above);
  });

  it('an Escape another layer inside has already answered is not a second Back to Ask', async () => {
    const onBackToAsk = vi.fn();
    await mount({ stackNode: stageParts.slot, onBackToAsk });
    const back = screen.getByTestId('map-place-back');
    back.addEventListener('keydown', (e) => e.preventDefault());

    fireEvent.keyDown(back, { key: 'Escape' });

    expect(onBackToAsk).not.toHaveBeenCalled();
  });

  it('Escape at the map\'s edge is not the panel\'s: the map pane\'s own ladder answers it', async () => {
    const onBackToAsk = vi.fn();
    await mount({ onBackToAsk });

    fireEvent.keyDown(screen.getByTestId('map-callout-close'), { key: 'Escape' });

    expect(onBackToAsk).not.toHaveBeenCalled();
  });

  it('other keys are not Back to Ask', async () => {
    const onBackToAsk = vi.fn();
    await mount({ stackNode: stageParts.slot, onBackToAsk });

    fireEvent.keyDown(screen.getByTestId('map-place-back'), { key: 'Enter' });
    fireEvent.keyDown(screen.getByTestId('map-place-back'), { key: 'a' });

    expect(onBackToAsk).not.toHaveBeenCalled();
  });
});

describe('covering Ask', () => {
  it('covers Ask while stacked and uncovers it when the panel goes', async () => {
    const { unmount } = await mount({ stackNode: stageParts.slot });
    expect(cover.get()).toBe(true);

    unmount();
    expect(cover.get()).toBe(false);
  });

  it('does not cover Ask at the map\'s edge', async () => {
    await mount({});
    expect(cover.get()).toBe(false);
  });

  it('uncovers Ask when the panel moves back to the map\'s edge', async () => {
    const { rerender } = await mount({ stackNode: stageParts.slot });
    expect(cover.get()).toBe(true);

    await act(async () => { rerender(panel({})); });
    expect(cover.get()).toBe(false);
  });

  it('moves focus into the panel before Ask is covered when focus was in Ask\'s body', async () => {
    stageParts.field.focus();
    expect(document.activeElement).toBe(stageParts.field);
    const seenWhenCovered = [];
    cover.subscribe(() => seenWhenCovered.push(document.activeElement));

    await mount({ stackNode: stageParts.slot });

    expect(screen.getByTestId('map-place-back')).toHaveFocus();
    // The cover was set with focus already in the panel, never with it left on a field about to be inert.
    expect(seenWhenCovered).toEqual([screen.getByTestId('map-place-back')]);
  });

  it('leaves focus where it was when it was not in Ask (a click on a marker)', async () => {
    const marker = document.createElement('button');
    document.body.appendChild(marker);
    marker.focus();

    await mount({ stackNode: stageParts.slot });

    expect(marker).toHaveFocus();
  });
});

describe('one host, moved: Ask opening or closing under the panel does not remount it', () => {
  it('keeps the same DOM nodes, the scroll and the focus when it moves from the map\'s edge into Ask\'s slot', async () => {
    const { rerender } = await mount({});
    const root = screen.getByTestId('map-callout');
    const scroller = screen.getByTestId('map-callout-scroll');
    scroller.scrollTop = 120;
    screen.getByTestId('map-callout-zoom').focus();

    await act(async () => { rerender(panel({ stackNode: stageParts.slot })); });

    expect(screen.getByTestId('map-callout')).toBe(root);
    expect(stageParts.slot).toContainElement(root);
    expect(screen.getByTestId('map-callout-scroll').scrollTop).toBe(120);
    // The re-insert would have dropped focus; it is put back on the same control.
    expect(screen.getByTestId('map-callout-zoom')).toHaveFocus();
  });

  it('and back again when Ask closes', async () => {
    const { rerender } = await mount({ stackNode: stageParts.slot });
    const root = screen.getByTestId('map-callout');

    await act(async () => { rerender(panel({})); });

    expect(screen.getByTestId('map-callout')).toBe(root);
    expect(currentMap.container.parentElement).toContainElement(root);
    expect(root).toHaveAttribute('data-placement', 'edge');
  });

  it('takes its DOM with it when the place is deselected', async () => {
    const { rerender } = await mount({ stackNode: stageParts.slot });
    await act(async () => { rerender(panel({ stackNode: stageParts.slot, location: null })); });

    expect(screen.queryByTestId('map-callout')).toBeNull();
    expect(stageParts.slot.querySelector('.wf-place-host')?.childElementCount ?? 0).toBe(0);
  });

  it('swaps one place for another stacked, without leaving the slot or closing', async () => {
    const { rerender } = await mount({ stackNode: stageParts.slot });
    const root = screen.getByTestId('map-callout');

    await act(async () => { rerender(panel({ stackNode: stageParts.slot, location: OTHER })); });

    expect(screen.getByTestId('map-callout')).toBe(root);
    expect(within(screen.getByTestId('map-callout-head')).getByText('Saltburn-by-the-Sea')).toBeInTheDocument();
  });
});

describe('Pick n of N', () => {
  it('reads the pick and steps through the answer with the arrows', async () => {
    await mount({ stackNode: stageParts.slot, pickNav: NAV });

    expect(screen.getByTestId('map-place-pick-n')).toHaveTextContent('Pick 2 of 3');
    fireEvent.click(screen.getByTestId('map-place-pick-prev'));
    fireEvent.click(screen.getByTestId('map-place-pick-next'));
    expect(NAV.onStep.mock.calls).toEqual([[-1], [1]]);
  });

  it('dims the arrow at each end but keeps it focusable and inert (no wrapping, no focus lost to the page)', async () => {
    const { rerender } = await mount({
      stackNode: stageParts.slot, pickNav: { ...NAV, n: 1, canPrev: false },
    });
    const prev = screen.getByTestId('map-place-pick-prev');
    expect(prev).toHaveAttribute('aria-disabled', 'true');
    expect(prev).not.toBeDisabled();
    prev.focus();
    fireEvent.click(prev);
    expect(NAV.onStep).not.toHaveBeenCalled();
    expect(prev).toHaveFocus();
    expect(screen.getByTestId('map-place-pick-next')).not.toHaveAttribute('aria-disabled');

    await act(async () => {
      rerender(panel({ stackNode: stageParts.slot, pickNav: { ...NAV, n: 3, canNext: false } }));
    });
    const next = screen.getByTestId('map-place-pick-next');
    expect(next).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(next);
    expect(NAV.onStep).not.toHaveBeenCalled();
    expect(screen.getByTestId('map-place-pick-prev')).not.toHaveAttribute('aria-disabled');
  });

  it('announces the pick as it steps (a polite live region)', async () => {
    await mount({ stackNode: stageParts.slot, pickNav: NAV });

    expect(screen.getByTestId('map-place-pick-n')).toHaveAttribute('aria-live', 'polite');
  });

  it('names its arrows for assistive technology', async () => {
    await mount({ stackNode: stageParts.slot, pickNav: NAV });

    const group = screen.getByRole('group', { name: 'Ask picks' });
    expect(within(group).getByRole('button', { name: 'Previous pick' })).toBeInTheDocument();
    expect(within(group).getByRole('button', { name: 'Next pick' })).toBeInTheDocument();
  });

  it('shows beside Ask too (the panel at the map\'s edge, Ask visible), with the close button and no Back', async () => {
    await mount({ pickNav: NAV });

    expect(screen.getByTestId('map-place-pick-n')).toHaveTextContent('Pick 2 of 3');
    expect(screen.getByTestId('map-callout-close')).toBeInTheDocument();
    expect(screen.queryByTestId('map-place-back')).toBeNull();
  });

  it('is not drawn for a place that is not a pick', async () => {
    await mount({ stackNode: stageParts.slot, pickNav: null });

    expect(screen.queryByTestId('map-place-pick')).toBeNull();
  });
});

describe('the pan with Ask\'s column shared', () => {
  // The map is 1000px wide; a place at x=700 is under a 384px edge panel (clear area ends at 1000 - 384 - 60 = 556) but
  // nowhere near anything when the panel is over Ask instead.
  beforeEach(() => { currentMap.point = { x: 700, y: 300 }; });

  it('pans a place hidden under an edge panel', async () => {
    await mount({});
    expect(currentMap.panByCalls).toHaveLength(1);
  });

  it('does not pan the same place when the panel is stacked: nothing covers the map', async () => {
    await mount({ stackNode: stageParts.slot });
    expect(currentMap.panByCalls).toEqual([]);
  });

  it('still pans a place near the map\'s own edge while stacked', async () => {
    currentMap.point = { x: 990, y: 300 };
    await mount({ stackNode: stageParts.slot });
    expect(currentMap.panByCalls).toHaveLength(1);
    // The clear area is the whole map less the 60px margin, so the centre is x = 500.
    expect(currentMap.panByCalls[0][0]).toEqual([490, 0]);
  });

  it('edge to stacked never pans (the map keeps its whole width)', async () => {
    currentMap.point = { x: 300, y: 300 };
    const { rerender } = await mount({});
    expect(currentMap.panByCalls).toEqual([]);

    currentMap.point = { x: 700, y: 300 };
    await act(async () => { rerender(panel({ stackNode: stageParts.slot })); });
    await act(async () => { currentMap.fire('moveend'); });
    expect(currentMap.panByCalls).toEqual([]);
  });

  it('stacked to the map\'s edge pans once, after the dock\'s resize has settled', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const { rerender } = await mount({ stackNode: stageParts.slot });
    expect(currentMap.panByCalls).toEqual([]);

    await act(async () => { rerender(panel({})); });
    // The dock is still resizing: a resize event now does not pan.
    await act(async () => { currentMap.fire('resize'); });
    expect(currentMap.panByCalls).toEqual([]);

    await act(async () => { vi.advanceTimersByTime(400); });
    expect(currentMap.panByCalls).toHaveLength(1);
    // The panel is now over the map: the clear area ends at 1000 - 384 - 60 = 556, so its centre is x = 308.
    expect(currentMap.panByCalls[0][0]).toEqual([392, 0]);

    // And only once.
    await act(async () => { currentMap.fire('moveend'); });
    await act(async () => { vi.advanceTimersByTime(400); });
    expect(currentMap.panByCalls).toHaveLength(1);
  });
});
