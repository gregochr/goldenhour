import React, { StrictMode } from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { render, renderHook, act } from '@testing-library/react';
import L from 'leaflet';

let testMap;
vi.mock('react-leaflet', () => ({ useMap: () => testMap }));

import AskCameraController, { SETTLE_REFIT_MS } from '../components/map/AskCameraController.jsx';
import FitBoundsController from '../components/map/camera/FitBoundsController.jsx';
import HeatBoundsController from '../components/map/camera/HeatBoundsController.jsx';
import MapPlacePanel from '../components/map/MapPlacePanel.jsx';
import { VIEW_TAKEN_EVENT } from '../components/map/camera/cameraGeometry.js';
import { useMapCamera } from '../hooks/useMapCamera.js';
import { placePanelWidth } from '../utils/mapCallout.js';
import { LOCATION, SUNSET_EVENT } from './placePanelKit.jsx';

/**
 * Ask's camera on a REAL Leaflet map — jsdom has no layout, so the frame's size is stated through
 * `clientWidth`/`clientHeight` (all `getSize()` reads), and the maths under test is Leaflet's own.
 * The 400px-tall frame is the point of the file: it is where an unclamped pad turns the zoom into
 * `NaN`, and a `NaN` zoom is a move to nowhere with no error to say so.
 */

import { installViewport, resetViewport } from './askViewport.js';

const LEAFLET_FRAME = { width: 800, height: 400 };
/** A zoom near the door's own box, so its animated fit is within Leaflet's animation threshold. */
const DOOR_ZOOM_FROM = 10;
const TWO_PICKS = [{ lat: 54.49, lng: -0.61 }, { lat: 55.0, lng: -1.4 }];

/** A real map in a frame of the given size, with the viewport somewhere over the north of England. */
function makeMap({ width, height } = LEAFLET_FRAME) {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { value: width, configurable: true });
  Object.defineProperty(el, 'clientHeight', { value: height, configurable: true });
  document.body.appendChild(el);
  const map = L.map(el, {
    zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false, zoomSnap: 0,
  });
  map.setView([54.5, -1.5], 7, { animate: false });
  return map;
}

function mockReducedMotion(reduced) {
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: reduced && query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  }));
}

const controller = (props = {}) => (
  <AskCameraController
    active
    answerId={1}
    points={TWO_PICKS}
    selection={null}
    {...props}
  />
);

let originalMatchMedia;
beforeEach(() => {
  originalMatchMedia = window.matchMedia;
  mockReducedMotion(false);
  testMap = makeMap();
});
afterEach(() => {
  vi.useRealTimers();
  window.matchMedia = originalMatchMedia;
  testMap.remove();
  testMap = undefined;
});

describe('the padding is clamped to the frame', () => {
  it('never hands Leaflet more padding than 60% of a 400px-tall frame, with a 490px covering surface', () => {
    const flyToBounds = vi.spyOn(testMap, 'flyToBounds');

    render(controller({ inset: { top: 0, right: 0, bottom: 490, left: 0 } }));

    expect(flyToBounds).toHaveBeenCalledTimes(1);
    const [bounds, options] = flyToBounds.mock.calls[0];
    const [, top] = options.paddingTopLeft;
    const [, bottom] = options.paddingBottomRight;
    expect(top + bottom).toBeLessThanOrEqual(LEAFLET_FRAME.height * 0.6 + 1e-9);
    expect(Number.isFinite(testMap._getBoundsCenterZoom(bounds, options).zoom)).toBe(true);
  });

  // ⚠️ The plan says an over-large pad gives a NaN zoom. Measured against Leaflet 1.9: the scale goes
  // negative and `getScaleZoom` turns the NaN into Infinity, which `maxZoom` then caps — so the fit
  // lands at zoom 10, quietly, with the picks OUTSIDE the frame. A `Number.isFinite` check would pass
  // on the broken version; "every pick is inside the viewport afterwards" is what fails.
  it('leaves every pick inside a 400px-tall frame after the fit, with a 490px covering surface', () => {
    mockReducedMotion(true); // applies synchronously, so the viewport can be read straight away

    render(controller({ inset: { top: 0, right: 0, bottom: 490, left: 0 } }));

    const view = testMap.getBounds();
    expect(view.contains([54.49, -0.61])).toBe(true);
    expect(view.contains([55.0, -1.4])).toBe(true);
  });

  it('clamps the horizontal axis the same way on a narrow frame', () => {
    testMap.remove();
    testMap = makeMap({ width: 300, height: 600 });
    const flyToBounds = vi.spyOn(testMap, 'flyToBounds');

    render(controller({ inset: { top: 0, right: 380, bottom: 0, left: 0 } }));

    const [bounds, options] = flyToBounds.mock.calls[0];
    expect(Number.isFinite(testMap._getBoundsCenterZoom(bounds, options).zoom)).toBe(true);
    const [left] = options.paddingTopLeft;
    const [right] = options.paddingBottomRight;
    expect(left + right).toBeLessThanOrEqual(300 * 0.6 + 1e-9);
  });
});

describe('the fit', () => {
  it('flies to the bounds of the picks, no closer than zoom 10, with only the chrome clearance on a bare desktop map', () => {
    const flyToBounds = vi.spyOn(testMap, 'flyToBounds');

    render(controller());

    const [bounds, options] = flyToBounds.mock.calls[0];
    expect(bounds.contains([54.49, -0.61])).toBe(true);
    expect(bounds.contains([55.0, -1.4])).toBe(true);
    expect(options.maxZoom).toBe(10);
    // Zero beyond the base: the dock narrows the frame, nothing covers it.
    expect(options.paddingTopLeft).toEqual([60, 80]);
    expect(options.paddingBottomRight).toEqual([60, 60]);
  });

  it('clears the whole chrome group when the big-seas line makes it taller (top = published height + 44)', () => {
    // `BigSeasLine` publishes the group's height on the frame; here the map's own parent stands in.
    const frame = document.createElement('div');
    frame.style.setProperty('--wf-chrome-tl-h', '101px');
    frame.appendChild(testMap.getContainer());
    const flyToBounds = vi.spyOn(testMap, 'flyToBounds');

    render(controller());

    const options = flyToBounds.mock.calls[0][1];
    expect(options.paddingTopLeft).toEqual([60, 145]);
    expect(options.paddingBottomRight).toEqual([60, 60]);
  });

  it('never zooms past 10 for a single pick', () => {
    const flyToBounds = vi.spyOn(testMap, 'flyToBounds');

    render(controller({ points: [TWO_PICKS[0]] }));

    const [bounds, options] = flyToBounds.mock.calls[0];
    expect(testMap._getBoundsCenterZoom(bounds, options).zoom).toBe(10);
  });

  it('fits once per answer — not on every render', () => {
    const flyToBounds = vi.spyOn(testMap, 'flyToBounds');
    const view = render(controller());

    view.rerender(controller());
    view.rerender(controller({ points: [...TWO_PICKS] }));

    expect(flyToBounds).toHaveBeenCalledTimes(1);
  });

  it('fits again for a NEW answer', () => {
    const flyToBounds = vi.spyOn(testMap, 'flyToBounds');
    const view = render(controller());

    view.rerender(controller({ answerId: 2 }));

    expect(flyToBounds).toHaveBeenCalledTimes(2);
  });

  it('does not fit again when an earlier answer is put back (the id is unchanged across a refusal)', () => {
    const flyToBounds = vi.spyOn(testMap, 'flyToBounds');
    const view = render(controller());
    // A refused question: the conversation goes busy (no answer, no picks)...
    view.rerender(controller({ answerId: null, points: [] }));
    // ...and the earlier answer comes back with the SAME id.
    view.rerender(controller({ answerId: 1 }));

    expect(flyToBounds).toHaveBeenCalledTimes(1);
  });

  it('moves nothing for an answer with no picks, and nothing when the answer is cleared', () => {
    const flyToBounds = vi.spyOn(testMap, 'flyToBounds');
    const view = render(controller({ points: [] }));
    expect(flyToBounds).not.toHaveBeenCalled();

    view.rerender(controller());
    flyToBounds.mockClear();
    const centre = testMap.getCenter();
    view.rerender(controller({ answerId: null, points: [] }));

    expect(flyToBounds).not.toHaveBeenCalled();
    expect(testMap.getCenter()).toEqual(centre);
  });

  it('holds while inactive and fits when it turns active (the map shown, the sheet closed)', () => {
    const flyToBounds = vi.spyOn(testMap, 'flyToBounds');
    const view = render(controller({ active: false }));
    expect(flyToBounds).not.toHaveBeenCalled();

    view.rerender(controller({ active: true }));

    expect(flyToBounds).toHaveBeenCalledTimes(1);
  });

  it('asks Leaflet to re-measure the frame first', () => {
    const order = [];
    vi.spyOn(testMap, 'invalidateSize').mockImplementation(() => { order.push('invalidate'); return testMap; });
    vi.spyOn(testMap, 'flyToBounds').mockImplementation(() => { order.push('fly'); return testMap; });

    render(controller());

    expect(order).toEqual(['invalidate', 'fly']);
  });

  it('jumps without animating under prefers-reduced-motion', () => {
    mockReducedMotion(true);
    const flyToBounds = vi.spyOn(testMap, 'flyToBounds');
    const fitBounds = vi.spyOn(testMap, 'fitBounds');

    render(controller());

    expect(flyToBounds).not.toHaveBeenCalled();
    expect(fitBounds).toHaveBeenCalledTimes(1);
    expect(fitBounds.mock.calls[0][1].animate).toBe(false);
    expect(Number.isFinite(testMap.getZoom())).toBe(true);
  });
});

describe('selecting a pick', () => {
  const SELECTED = {
    rank: 2, lat: 55.0, lng: -1.4, nonce: 1,
  };

  it('flies to it at zoom 10.5, centred on it on a bare desktop map', () => {
    const flyTo = vi.spyOn(testMap, 'flyTo');
    const view = render(controller());
    flyTo.mockClear(); // `flyToBounds` flies through `flyTo` itself

    view.rerender(controller({ selection: SELECTED }));

    expect(flyTo).toHaveBeenCalledTimes(1);
    const [centre, zoom] = flyTo.mock.calls[0];
    expect(zoom).toBe(10.5);
    expect(centre.lat).toBeCloseTo(55.0, 4);
    expect(centre.lng).toBeCloseTo(-1.4, 4);
  });

  it('offsets the centre by half of a covering surface so the pick clears it', () => {
    const flyTo = vi.spyOn(testMap, 'flyTo');
    const view = render(controller({ inset: { top: 0, right: 300, bottom: 0, left: 0 } }));
    flyTo.mockClear();

    view.rerender(controller({
      selection: SELECTED, inset: { top: 0, right: 300, bottom: 0, left: 0 },
    }));

    const [centre, zoom] = flyTo.mock.calls[0];
    // The centre sits east of the pick, so the pick lands west of the middle of the frame.
    expect(centre.lng).toBeGreaterThan(-1.4);
    const pickPoint = testMap.project([55.0, -1.4], zoom);
    const centrePoint = testMap.project(centre, zoom);
    expect(centrePoint.x - pickPoint.x).toBeCloseTo(150, 0);
  });

  // A phone chip opens its callout in place (phone-pick-callout-plan.md): the camera stays where the reader
  // has it. The choice is still SPENT, and nothing earlier is left to re-apply.
  it('a choice marked still moves nothing, is spent, and leaves nothing for a later inset change to re-apply', () => {
    const flyTo = vi.spyOn(testMap, 'flyTo');
    const setView = vi.spyOn(testMap, 'setView');
    const view = render(controller());
    view.rerender(controller({ selection: { ...SELECTED, nonce: 1 } }));
    flyTo.mockClear();
    setView.mockClear();
    view.rerender(controller({ selection: { ...SELECTED, nonce: 2, still: true } }));
    view.rerender(controller({ selection: { ...SELECTED, nonce: 2, still: true }, inset: { top: 0, right: 0, bottom: 112, left: 0 } }));
    view.rerender(controller({ selection: { ...SELECTED, nonce: 2 } }));

    expect(flyTo).not.toHaveBeenCalled();
    expect(setView).not.toHaveBeenCalled();
  });

  it('a choice that is not still flies, as every choice did before', () => {
    const flyTo = vi.spyOn(testMap, 'flyTo');
    const view = render(controller());
    flyTo.mockClear();

    view.rerender(controller({ selection: { ...SELECTED, still: false } }));

    expect(flyTo).toHaveBeenCalledTimes(1);
  });

  it('flies again when the SAME pick is chosen again (a new nonce)', () => {
    const flyTo = vi.spyOn(testMap, 'flyTo');
    const view = render(controller());
    view.rerender(controller({ selection: SELECTED }));
    flyTo.mockClear();

    view.rerender(controller({ selection: { ...SELECTED, nonce: 2 } }));

    expect(flyTo).toHaveBeenCalledTimes(1);
  });

  it('does not fly again on a re-render with the same nonce', () => {
    const flyTo = vi.spyOn(testMap, 'flyTo');
    const view = render(controller());
    view.rerender(controller({ selection: SELECTED }));
    flyTo.mockClear();

    view.rerender(controller({ selection: { ...SELECTED } }));

    expect(flyTo).not.toHaveBeenCalled();
  });

  it('under reduced motion sets the view without animating', () => {
    mockReducedMotion(true);
    const flyTo = vi.spyOn(testMap, 'flyTo');
    const setView = vi.spyOn(testMap, 'setView');
    const view = render(controller());
    setView.mockClear();

    view.rerender(controller({ selection: SELECTED }));

    expect(flyTo).not.toHaveBeenCalled();
    expect(setView).toHaveBeenCalledTimes(1);
    expect(setView.mock.calls[0][1]).toBe(10.5);
    expect(setView.mock.calls[0][2]).toMatchObject({ animate: false });
  });

  it('a choice made while the map is hidden is covered by the fit that follows, not flown to twice', () => {
    const flyToBounds = vi.spyOn(testMap, 'flyToBounds');
    const flyTo = vi.spyOn(testMap, 'flyTo');
    const view = render(controller({ active: false, selection: SELECTED }));

    view.rerender(controller({ active: true, selection: SELECTED }));

    expect(flyToBounds).toHaveBeenCalledTimes(1);
    // `flyToBounds` flies through `flyTo`, once, to the fit's own zoom — never to the pick's 10.5.
    expect(flyTo).toHaveBeenCalledTimes(1);
    expect(flyTo.mock.calls[0][1]).not.toBe(10.5);
  });

  it('a choice made while the map is hidden DOES fly once the answer was already fitted', () => {
    const flyTo = vi.spyOn(testMap, 'flyTo');
    const view = render(controller());
    flyTo.mockClear();
    view.rerender(controller({ active: false }));
    view.rerender(controller({ active: false, selection: SELECTED }));
    expect(flyTo).not.toHaveBeenCalled();

    view.rerender(controller({ active: true, selection: SELECTED }));

    expect(flyTo).toHaveBeenCalledTimes(1);
  });
});

describe('the frame changes size under an answer (the dock opens or closes)', () => {
  it('fits the picks again, without animation, once the resizing has settled', () => {
    vi.useFakeTimers();
    const fitBounds = vi.spyOn(testMap, 'fitBounds');
    render(controller());
    fitBounds.mockClear();

    act(() => { testMap.fire('resize'); });
    act(() => { testMap.fire('resize'); });
    expect(fitBounds).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(SETTLE_REFIT_MS - 1); });
    expect(fitBounds).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });

    expect(fitBounds).toHaveBeenCalledTimes(1);
    expect(fitBounds.mock.calls[0][1].animate).toBe(false);
  });

  it('re-applies a selected pick rather than the whole fit', () => {
    vi.useFakeTimers();
    const setView = vi.spyOn(testMap, 'setView');
    const fitBounds = vi.spyOn(testMap, 'fitBounds');
    const view = render(controller());
    view.rerender(controller({
      selection: {
        rank: 1, lat: 54.49, lng: -0.61, nonce: 1,
      },
    }));
    setView.mockClear();
    fitBounds.mockClear();

    act(() => { testMap.fire('resize'); });
    act(() => { vi.advanceTimersByTime(SETTLE_REFIT_MS); });

    expect(fitBounds).not.toHaveBeenCalled();
    expect(setView).toHaveBeenCalledTimes(1);
    expect(setView.mock.calls[0][1]).toBe(10.5);
  });

  it('does not drag the camera back to cleared picks when the frame resizes afterwards', () => {
    vi.useFakeTimers();
    const fitBounds = vi.spyOn(testMap, 'fitBounds');
    const view = render(controller());
    view.rerender(controller({ answerId: null, points: [] }));
    fitBounds.mockClear();

    act(() => { testMap.fire('resize'); });
    act(() => { vi.advanceTimersByTime(SETTLE_REFIT_MS * 2); });

    expect(fitBounds).not.toHaveBeenCalled();
  });

  it('does nothing for a resize when the answer has been cleared and no move was ever made', () => {
    vi.useFakeTimers();
    const fitBounds = vi.spyOn(testMap, 'fitBounds');
    render(controller({ answerId: null, points: [] }));

    act(() => { testMap.fire('resize'); });
    act(() => { vi.advanceTimersByTime(SETTLE_REFIT_MS * 2); });

    expect(fitBounds).not.toHaveBeenCalled();
  });

  it('is not triggered by its own re-measure of the frame', () => {
    vi.useFakeTimers();
    vi.spyOn(testMap, 'invalidateSize').mockImplementation(() => {
      testMap.fire('resize');
      return testMap;
    });
    const fitBounds = vi.spyOn(testMap, 'fitBounds');

    render(controller());
    act(() => { vi.advanceTimersByTime(SETTLE_REFIT_MS * 2); });

    expect(fitBounds).not.toHaveBeenCalled();
  });

  it('⚠️ a reader\'s own pan ends the re-applying — a later resize does not drag the camera back', () => {
    vi.useFakeTimers();
    const fitBounds = vi.spyOn(testMap, 'fitBounds');
    render(controller());
    // The flight is over; the reader drags the map.
    act(() => { vi.advanceTimersByTime(2000); });
    act(() => { testMap.fire('dragstart'); });
    fitBounds.mockClear();

    act(() => { testMap.fire('resize'); });
    act(() => { vi.advanceTimersByTime(SETTLE_REFIT_MS); });

    expect(fitBounds).not.toHaveBeenCalled();
  });

  it('a reader\'s own zoom ends it too, but the camera\'s OWN flight (a zoomstart while it flies) does not', () => {
    vi.useFakeTimers();
    const fitBounds = vi.spyOn(testMap, 'fitBounds');
    render(controller());
    // Leaflet fires zoomstart for the controller's own flight, straight away.
    act(() => { testMap.fire('zoomstart'); });
    act(() => { testMap.fire('resize'); });
    act(() => { vi.advanceTimersByTime(SETTLE_REFIT_MS); });
    expect(fitBounds).toHaveBeenCalledTimes(1);

    // Well after it: a zoomstart is the reader's.
    act(() => { vi.advanceTimersByTime(3000); });
    act(() => { testMap.fire('zoomstart'); });
    fitBounds.mockClear();
    act(() => { testMap.fire('resize'); });
    act(() => { vi.advanceTimersByTime(SETTLE_REFIT_MS); });

    expect(fitBounds).not.toHaveBeenCalled();
  });

  // F4: a map touch minimises the answer, which changes the inset, which re-applies the move — so a drag
  // that begins INSIDE the camera's own 900ms (an answer fitted a moment ago) must still end the
  // re-applying, or the camera snaps the map back under the reader's finger.
  it('⚠️ a drag is the reader\'s even inside the camera\'s own move window: a later inset change re-applies nothing', () => {
    vi.useFakeTimers();
    const fitBounds = vi.spyOn(testMap, 'fitBounds');
    const COVER = (bottom) => ({
      top: 0, right: 0, bottom, left: 0,
    });
    const view = render(controller({ inset: COVER(470) }));
    // The fit was made a moment ago: its own window is still open. The reader drags the map...
    act(() => { vi.advanceTimersByTime(100); });
    act(() => { testMap.fire('dragstart'); });
    fitBounds.mockClear();

    // ...and the sheet comes down in answer to it.
    view.rerender(controller({ inset: COVER(112) }));

    expect(fitBounds).not.toHaveBeenCalled();
  });

  it('a NEW choice after a reader\'s move starts afresh', () => {
    vi.useFakeTimers();
    const setView = vi.spyOn(testMap, 'setView');
    const view = render(controller());
    act(() => { vi.advanceTimersByTime(2000); });
    act(() => { testMap.fire('dragstart'); });

    view.rerender(controller({
      selection: {
        lat: 55.0, lng: -1.4, nonce: 1,
      },
    }));
    act(() => { vi.advanceTimersByTime(2000); });
    setView.mockClear();
    act(() => { testMap.fire('resize'); });
    act(() => { vi.advanceTimersByTime(SETTLE_REFIT_MS); });

    expect(setView).toHaveBeenCalledTimes(1);
  });

  it('stops listening when it unmounts', () => {
    vi.useFakeTimers();
    const fitBounds = vi.spyOn(testMap, 'fitBounds');
    const view = render(controller());
    fitBounds.mockClear();
    act(() => { testMap.fire('resize'); });

    view.unmount();
    act(() => { vi.advanceTimersByTime(SETTLE_REFIT_MS * 2); });
    act(() => { testMap.fire('resize'); });
    act(() => { vi.advanceTimersByTime(SETTLE_REFIT_MS * 2); });

    expect(fitBounds).not.toHaveBeenCalled();
  });
});

describe('the inset changes under an answer (F4\'s peek sheet grows and shrinks, the frame does not)', () => {
  const COVER = (bottom) => ({
    top: 0, right: 0, bottom, left: 0,
  });

  it('fits again at once, without animation, with the new covering surface in the padding', () => {
    const fitBounds = vi.spyOn(testMap, 'fitBounds');
    const view = render(controller({ inset: COVER(0) }));
    fitBounds.mockClear();

    view.rerender(controller({ inset: COVER(200) }));

    expect(fitBounds).toHaveBeenCalledTimes(1);
    const options = fitBounds.mock.calls[0][1];
    expect(options.animate).toBe(false);
    // 60 base + 200 covered, within the 60% cap of a 400px frame (240): scaled, not dropped.
    expect(options.paddingBottomRight[1]).toBeGreaterThan(60);
  });

  it('is not a re-fit on mount, and not for an inset that is only a new OBJECT with the same figures', () => {
    const fitBounds = vi.spyOn(testMap, 'fitBounds');
    const view = render(controller({ inset: COVER(200) }));
    expect(fitBounds).not.toHaveBeenCalled();

    view.rerender(controller({ inset: COVER(200) }));

    expect(fitBounds).not.toHaveBeenCalled();
  });

  it('re-applies a chosen pick with the new offset rather than the whole fit', () => {
    const setView = vi.spyOn(testMap, 'setView');
    const fitBounds = vi.spyOn(testMap, 'fitBounds');
    const chosen = {
      lat: 54.49, lng: -0.61, nonce: 1,
    };
    const view = render(controller({ inset: COVER(0) }));
    view.rerender(controller({ inset: COVER(0), selection: chosen }));
    setView.mockClear();
    fitBounds.mockClear();

    view.rerender(controller({ inset: COVER(200), selection: chosen }));

    expect(fitBounds).not.toHaveBeenCalled();
    expect(setView).toHaveBeenCalledTimes(1);
    expect(setView.mock.calls[0][1]).toBe(10.5);
  });

  it('does nothing for a changed inset when there is no answer', () => {
    const fitBounds = vi.spyOn(testMap, 'fitBounds');
    const view = render(controller({ answerId: null, points: [], inset: COVER(0) }));

    view.rerender(controller({ answerId: null, points: [], inset: COVER(200) }));

    expect(fitBounds).not.toHaveBeenCalled();
  });

  it('applies a change made while the map was held, when it is released — once, not twice', () => {
    const fitBounds = vi.spyOn(testMap, 'fitBounds');
    const flyToBounds = vi.spyOn(testMap, 'flyToBounds');
    const view = render(controller({ active: false, inset: COVER(0) }));
    view.rerender(controller({ active: false, inset: COVER(200) }));

    view.rerender(controller({ active: true, inset: COVER(200) }));

    // The fit that was owed is made with the CURRENT inset; there is nothing left to re-apply.
    expect(flyToBounds).toHaveBeenCalledTimes(1);
    expect(fitBounds).not.toHaveBeenCalled();
  });
});

describe('the phone\'s place sheet as a second covering surface (one-place-card-plan.md section 4)', () => {
  const PEEK = {
    top: 0, right: 0, bottom: 74, left: 0,
  };
  const chosen = { lat: 54.49, lng: -0.61, nonce: 1 };

  it('never re-applies or moves the camera for the sheet opening', () => {
    const fitBounds = vi.spyOn(testMap, 'fitBounds');
    const setView = vi.spyOn(testMap, 'setView');
    const view = render(controller({ inset: PEEK }));
    view.rerender(controller({ inset: PEEK, selection: chosen }));
    fitBounds.mockClear();
    setView.mockClear();

    view.rerender(controller({ inset: PEEK, selection: chosen, placeCover: 300 }));

    expect(fitBounds).not.toHaveBeenCalled();
    expect(setView).not.toHaveBeenCalled();
  });

  it('puts a pick chosen with the sheet up higher in the frame than one chosen without it', () => {
    mockReducedMotion(true);
    const bare = render(controller({ inset: PEEK }));
    bare.rerender(controller({ inset: PEEK, selection: chosen }));
    const without = testMap.latLngToContainerPoint([chosen.lat, chosen.lng]).y;
    bare.unmount();

    const up = render(controller({ inset: PEEK, placeCover: 250 }));
    up.rerender(controller({ inset: PEEK, placeCover: 250, selection: chosen }));
    expect(testMap.latLngToContainerPoint([chosen.lat, chosen.lng]).y).toBeLessThan(without);
  });
});

describe('the place sheet\'s cover and the docked panel\'s room together', () => {
  const PEEK = {
    top: 0, right: 0, bottom: 74, left: 0,
  };
  const fitPad = (props) => {
    const fly = vi.spyOn(testMap, 'flyToBounds');
    const view = render(controller({ inset: PEEK, ...props }));
    const options = fly.mock.calls[0][1];
    view.unmount();
    fly.mockRestore();
    return { right: options.paddingBottomRight[0], bottom: options.paddingBottomRight[1] };
  };

  it('pads each edge for its own surface, alone and together', () => {
    const bare = fitPad({});
    const sheet = fitPad({ placeCover: 250 });
    const docked = fitPad({ placePanelOpen: true });
    const both = fitPad({ placeCover: 250, placePanelOpen: true });

    expect(sheet.bottom).toBeGreaterThan(bare.bottom);
    expect(sheet.right).toBe(bare.right);
    expect(docked.right).toBeGreaterThan(bare.right);
    expect(docked.bottom).toBe(bare.bottom);
    expect(both).toEqual({ right: docked.right, bottom: sheet.bottom });
  });

  it('does not re-apply when both appear after the move', () => {
    const view = render(controller({ inset: PEEK }));
    const fitBounds = vi.spyOn(testMap, 'fitBounds');
    const setView = vi.spyOn(testMap, 'setView');
    fitBounds.mockClear();
    setView.mockClear();

    view.rerender(controller({ inset: PEEK, placeCover: 300, placePanelOpen: true }));

    expect(fitBounds).not.toHaveBeenCalled();
    expect(setView).not.toHaveBeenCalled();
  });
});

// ── F4: the phone's peek sheet is the caller of both seams ─────────────────────────────────────────
describe('the peek sheet\'s figures on a 667px-tall phone frame (F4)', () => {
  const PHONE = { width: 375, height: 667 };
  const COVER = (bottom) => ({
    top: 0, right: 0, bottom, left: 0,
  });

  beforeEach(() => {
    testMap.remove();
    testMap = makeMap(PHONE);
  });

  // The sheet expanded (470) is taller than half the frame: unclamped, 60 + 470 of bottom padding and 80
  // above is 610 against a 667px frame — over the cap, and the clamp is what keeps the fit finite.
  it.each([470, 408, 112])('a %ipx covering surface never takes more than 60%% of the frame, and every pick lands inside it', (bottom) => {
    mockReducedMotion(true); // synchronous, so the viewport can be read straight away
    const fitBounds = vi.spyOn(testMap, 'fitBounds');

    render(controller({ inset: COVER(bottom) }));

    const options = fitBounds.mock.calls[0][1];
    expect(options.paddingTopLeft[1] + options.paddingBottomRight[1]).toBeLessThanOrEqual(PHONE.height * 0.6 + 1e-9);
    expect(Number.isFinite(testMap.getZoom())).toBe(true);
    const view = testMap.getBounds();
    expect(view.contains([54.49, -0.61])).toBe(true);
    expect(view.contains([55.0, -1.4])).toBe(true);
  });

  it('minimising the answer (470 → 112) re-fits the picks into the room that opens up, without animation', () => {
    const fitBounds = vi.spyOn(testMap, 'fitBounds');
    const view = render(controller({ inset: COVER(470) }));
    fitBounds.mockClear();

    view.rerender(controller({ inset: COVER(112) }));

    expect(fitBounds).toHaveBeenCalledTimes(1);
    const options = fitBounds.mock.calls[0][1];
    expect(options.animate).toBe(false);
    // 60 + 112 below (172), against the 667 frame: untouched by the cap.
    expect(options.paddingBottomRight[1]).toBe(172);
  });
});

// F4: the sheet minimises on `touchstart`, i.e. BEFORE a drag's first move. A camera move in that gap leaves
// Leaflet's Draggable holding the map pane's old position, so the drag begins from where the map no longer
// is. The re-apply for a changed inset therefore waits for the pointers to lift.
describe('an inset that changes under a finger waits for the finger (F4)', () => {
  const COVER = (bottom) => ({
    top: 0, right: 0, bottom, left: 0,
  });
  /** A pointer event, as a browser sends one: jsdom's generic Event with the id a PointerEvent carries. */
  const pointer = (type, pointerId = 1) => {
    const event = new Event(type, { bubbles: true });
    event.pointerId = pointerId;
    return event;
  };
  const press = (id) => act(() => { testMap.getContainer().dispatchEvent(pointer('pointerdown', id)); });
  const lift = (id, type = 'pointerup') => act(() => { document.dispatchEvent(pointer(type, id)); });

  it('does not re-apply while a pointer is down, and re-applies once on release (a tap)', () => {
    const fitBounds = vi.spyOn(testMap, 'fitBounds');
    const view = render(controller({ inset: COVER(470) }));
    fitBounds.mockClear();
    press();

    view.rerender(controller({ inset: COVER(112) }));
    expect(fitBounds).not.toHaveBeenCalled();
    lift();

    expect(fitBounds).toHaveBeenCalledTimes(1);
    expect(fitBounds.mock.calls[0][1].animate).toBe(false);
    // The 112px inset, in a 400px-tall frame: 80 above + 60 + 112 below = 252, over the 240 cap, so scaled.
    expect(fitBounds.mock.calls[0][1].paddingBottomRight[1]).toBeCloseTo((60 + 112) * (240 / 252), 5);
  });

  it('a drag that begins while it waits has taken the camera: nothing is re-applied on release', () => {
    const fitBounds = vi.spyOn(testMap, 'fitBounds');
    const view = render(controller({ inset: COVER(470) }));
    fitBounds.mockClear();
    press();
    view.rerender(controller({ inset: COVER(112) }));

    act(() => { testMap.fire('dragstart'); });
    lift();

    expect(fitBounds).not.toHaveBeenCalled();
  });

  it('waits for the LAST of two fingers', () => {
    const fitBounds = vi.spyOn(testMap, 'fitBounds');
    const view = render(controller({ inset: COVER(470) }));
    fitBounds.mockClear();
    press(1);
    press(2);
    view.rerender(controller({ inset: COVER(112) }));

    lift(1);
    expect(fitBounds).not.toHaveBeenCalled();
    lift(2);

    expect(fitBounds).toHaveBeenCalledTimes(1);
  });

  it('a cancelled pointer releases it too', () => {
    const fitBounds = vi.spyOn(testMap, 'fitBounds');
    const view = render(controller({ inset: COVER(470) }));
    fitBounds.mockClear();
    press();
    view.rerender(controller({ inset: COVER(112) }));

    lift(1, 'pointercancel');

    expect(fitBounds).toHaveBeenCalledTimes(1);
  });

  it('with no pointer down the change re-applies at once, as before', () => {
    const fitBounds = vi.spyOn(testMap, 'fitBounds');
    const view = render(controller({ inset: COVER(470) }));
    fitBounds.mockClear();

    view.rerender(controller({ inset: COVER(112) }));

    expect(fitBounds).toHaveBeenCalledTimes(1);
  });

  it('a release with nothing owed does nothing', () => {
    const fitBounds = vi.spyOn(testMap, 'fitBounds');
    render(controller({ inset: COVER(470) }));
    fitBounds.mockClear();

    press();
    lift();

    expect(fitBounds).not.toHaveBeenCalled();
  });

  it('stops listening when it unmounts', () => {
    const fitBounds = vi.spyOn(testMap, 'fitBounds');
    const view = render(controller({ inset: COVER(470) }));
    press();
    view.rerender(controller({ inset: COVER(112) }));
    fitBounds.mockClear();

    view.unmount();
    lift();

    expect(fitBounds).not.toHaveBeenCalled();
  });
});

describe('the 667px phone frame — what the camera leaves visible (F4)', () => {
  it('with the sheet minimised (112), every pick lands above it, not merely inside the frame', () => {
    testMap.remove();
    testMap = makeMap({ width: 375, height: 667 });
    mockReducedMotion(true);

    render(controller({ inset: { top: 0, right: 0, bottom: 112, left: 0 } }));

    for (const [lat, lng] of [[54.49, -0.61], [55.0, -1.4]]) {
      const { y } = testMap.latLngToContainerPoint([lat, lng]);
      expect(y, `${lat},${lng}`).toBeGreaterThan(0);
      expect(y, `${lat},${lng}`).toBeLessThan(667 - 112);
    }
  });
});

describe('the camera announces its own moves (F4: the peek sheet must tell them from a hand)', () => {
  it('tells its owner BEFORE the fit, with an instant in the future', () => {
    const order = [];
    const onOwnMove = vi.fn((until) => order.push(['own', until]));
    vi.spyOn(testMap, 'flyToBounds').mockImplementation(() => { order.push(['fly']); return testMap; });
    const before = Date.now();

    render(controller({ onOwnMove }));

    expect(order.map(([kind]) => kind)).toEqual(['own', 'fly']);
    expect(order[0][1]).toBeGreaterThan(before);
  });

  it('tells it before a chosen pick\'s flight and before a re-apply too', () => {
    const onOwnMove = vi.fn();
    const view = render(controller({ onOwnMove, inset: { top: 0, right: 0, bottom: 0, left: 0 } }));
    onOwnMove.mockClear();

    view.rerender(controller({
      onOwnMove, selection: { lat: 55.0, lng: -1.4, nonce: 1 }, inset: { top: 0, right: 0, bottom: 0, left: 0 },
    }));
    expect(onOwnMove).toHaveBeenCalledTimes(1);

    view.rerender(controller({
      onOwnMove, selection: { lat: 55.0, lng: -1.4, nonce: 1 }, inset: { top: 0, right: 0, bottom: 112, left: 0 },
    }));
    expect(onOwnMove).toHaveBeenCalledTimes(2);
  });

  it('does not announce a move that is not made: the map shown again with nothing owed stamps nothing', () => {
    const onOwnMove = vi.fn();
    const view = render(controller({ onOwnMove }));
    onOwnMove.mockClear();

    view.rerender(controller({ onOwnMove, active: false }));
    view.rerender(controller({ onOwnMove, active: true }));

    expect(onOwnMove).not.toHaveBeenCalled();
  });

  it('is optional — no owner, no call, and the same camera', () => {
    const flyToBounds = vi.spyOn(testMap, 'flyToBounds');

    render(controller());

    expect(flyToBounds).toHaveBeenCalledTimes(1);
  });
});

/** A frame with no box, as a browser reports a hidden view: every measure zero. */
function setBox(width, height) {
  const el = testMap.getContainer();
  Object.defineProperty(el, 'clientWidth', { value: width, configurable: true });
  Object.defineProperty(el, 'clientHeight', { value: height, configurable: true });
  Object.defineProperty(el, 'offsetWidth', { value: width, configurable: true });
  Object.defineProperty(el, 'offsetHeight', { value: height, configurable: true });
}

const PICK = {
  lat: 55.0, lng: -1.4, nonce: 2,
};

const BOXED = [LEAFLET_FRAME.width, LEAFLET_FRAME.height];

describe('a frame with no box', () => {
  const spies = () => ({
    fly: vi.spyOn(testMap, 'flyToBounds'),
    choose: vi.spyOn(testMap, 'flyTo'),
    fit: vi.spyOn(testMap, 'fitBounds'),
    invalidate: vi.spyOn(testMap, 'invalidateSize'),
  });

  /** An answer whose fit was refused, the map since given its box back. */
  const refused = () => {
    const spied = spies();
    const onOwnMove = vi.fn();
    setBox(0, 0);
    const { rerender } = render(controller({ onOwnMove }));
    setBox(...BOXED);
    return { ...spied, onOwnMove, rerender };
  };

  /** Held by `active`, then shown again. */
  const holdAndShow = (rerender, props = {}) => {
    rerender(controller({ ...props, active: false }));
    rerender(controller(props));
  };

  it('is not flown, however active the controller is told it is', () => {
    const { fly, invalidate, onOwnMove } = refused();

    expect(fly).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
    expect(onOwnMove).not.toHaveBeenCalled();
  });

  it('spends the fit it refused, so the next showing keeps its own view', () => {
    const { fly, rerender } = refused();

    holdAndShow(rerender);

    expect(fly).not.toHaveBeenCalled();
  });

  it('spends the choice it refused with the fit', () => {
    const { choose } = spies();
    setBox(0, 0);
    const { rerender } = render(controller({ selection: PICK }));
    setBox(...BOXED);

    holdAndShow(rerender, { selection: PICK });

    expect(choose).not.toHaveBeenCalled();
  });

  it('still flies to a later choice from the refused answer', () => {
    const { choose, rerender } = refused();

    rerender(controller({ selection: PICK }));

    expect(choose).toHaveBeenCalledTimes(1);
  });

  it('still fits a later answer', () => {
    const { fly, rerender } = refused();

    rerender(controller({ answerId: 2 }));

    expect(fly).toHaveBeenCalledTimes(1);
  });

  it('leaves nothing from an earlier move to re-apply once a later answer is refused', () => {
    vi.useFakeTimers();
    const { fit } = spies();
    const { rerender } = render(controller());
    setBox(0, 0);
    rerender(controller({ answerId: 2 }));
    setBox(...BOXED);

    act(() => { testMap.fire('resize'); });
    act(() => { vi.advanceTimersByTime(SETTLE_REFIT_MS); });

    expect(fit).not.toHaveBeenCalled();
  });

  it('skips a re-apply whose settle timer runs out on it', () => {
    vi.useFakeTimers();
    const { fit, invalidate } = spies();
    render(controller());
    invalidate.mockClear();
    act(() => { testMap.fire('resize'); });
    setBox(0, 0);

    act(() => { vi.advanceTimersByTime(SETTLE_REFIT_MS); });

    expect(fit).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
  });
});

// A night pick joins no card until the night is fetched, so its answer can reach the camera after a later door.
describe('an answer whose picks arrive after a later door', () => {
  it.each([
    ['had landed when the door was pressed, and is not fitted', 5, 0],
    ['landed after the door, and is fitted', 12, 1],
  ])('%s', (_label, answerId, fits) => {
    const flyToBounds = vi.spyOn(testMap, 'flyToBounds');
    const { rerender } = render(controller({ answerId, points: [], overtakenAnswerId: 9 }));

    rerender(controller({ answerId, overtakenAnswerId: 9 }));

    expect(flyToBounds).toHaveBeenCalledTimes(fits);
  });
});

describe('under StrictMode, which runs the mount effects twice', () => {
  it('keeps the fit made at mount, so a change of inset still applies it again', () => {
    const { rerender } = render(<StrictMode>{controller({ inset: { right: 0 } })}</StrictMode>);
    const fitBounds = vi.spyOn(testMap, 'fitBounds');

    rerender(<StrictMode>{controller({ inset: { right: 200 } })}</StrictMode>);

    expect(fitBounds).toHaveBeenCalledTimes(1);
  });
});

// The loading-map case: a card door's fit and the fit on the answer it was asked under, in one commit, over the docked
// panel holding the door's place. Real Leaflet and the real three components; only the frame's size is stated.
describe('a map door and the answer waiting for it, both on the first frame', () => {
  const FRAME = { width: 1000, height: 600 };
  /** Far south-west of the picks, so a pan back to it takes both of them off the map. */
  const PLACE = { ...LOCATION, id: 90, name: 'Door place', lat: 53.6, lon: -2.9 };
  const DOOR = {
    key: 'door:1', points: [[53.5, -3.0], [53.7, -2.8]], instant: true,
  };

  function Stage({
    door = null, answerId = null, place = null, frame = null, flyInFlightRef = undefined,
  }) {
    const camera = useMapCamera(place?.name ?? null);
    return (
      <>
        <FitBoundsController target={door} placePanelOpen={place != null} />
        {frame && (
          <HeatBoundsController
            bounds={frame.bounds}
            nonce={frame.nonce}
            placePanelOpen={place != null}
            onTakeView={frame.readerPick ? camera.stampViewTaken : null}
          />
        )}
        <AskCameraController
          active
          answerId={answerId}
          points={TWO_PICKS}
          selection={null}
          onTakeView={camera.stampViewTaken}
        />
        {place && (
          <MapPlacePanel
            location={place}
            event={SUNSET_EVENT}
            rating={4}
            ratingKnown
            viewTakenRef={camera.viewTakenRef}
            flyInFlightRef={flyInFlightRef}
          />
        )}
      </>
    );
  }

  const picksInView = () => TWO_PICKS.every((p) => testMap.getBounds().contains([p.lat, p.lng]));
  const later = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  beforeEach(() => {
    testMap.remove();
    testMap = makeMap(FRAME);
    const el = testMap.getContainer();
    Object.defineProperty(el, 'offsetWidth', { value: FRAME.width, configurable: true });
    Object.defineProperty(el, 'offsetHeight', { value: FRAME.height, configurable: true });
    mockReducedMotion(true);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  });

  it('leaves the picks framed: the door\'s announcement does not pan back to the door\'s place', async () => {
    render(<Stage door={DOOR} answerId={1} place={PLACE} />);
    const panBy = vi.spyOn(testMap, 'panBy');

    await later(1000);

    expect(panBy).not.toHaveBeenCalled();
    expect(picksInView()).toBe(true);
  });

  it('leaves no door zoom to finish after the answer\'s fit and write the door\'s view back', async () => {
    // jsdom has no CSS transitions, so Leaflet's animated zoom is switched on by hand: its end handler then runs on
    // the same 250ms timer as in a browser.
    testMap._zoomAnimated = true;
    testMap._createAnimProxy();
    testMap.setView([53.6, -2.9], DOOR_ZOOM_FROM, { animate: false });
    render(<Stage door={DOOR} answerId={1} />);

    await later(1000);

    expect(picksInView()).toBe(true);
  });

  it('still pans a door\'s place clear after its fit, when there is no answer', async () => {
    testMap.setView([53.6, -2.9], 9, { animate: false });
    const { rerender } = render(<Stage place={PLACE} />);
    const panBy = vi.spyOn(testMap, 'panBy');

    // The door's fit lands west of the place, leaving it out of the clear area.
    rerender(<Stage place={PLACE} door={{ key: 'door:2', points: [[53.55, -3.9], [53.65, -3.6]] }} />);
    await later(1000);

    expect(panBy).toHaveBeenCalled();
  });

  /** A region's box well south of the place, and the one the map already shows. */
  const AREA = { bounds: [[53.5, -3.0], [53.7, -2.8]], nonce: 0 };
  const REGION = [[51.0, -1.5], [51.4, -1.0]];

  it.each([
    ['the reader\'s own region pick leaves the map on the region', true, 0],
    ['a door\'s jump still pans its place back into view', false, 1],
  ])('%s', async (_label, readerPick, pans) => {
    const { rerender } = render(<Stage place={PLACE} frame={AREA} />);
    await later(1000);
    const panBy = vi.spyOn(testMap, 'panBy');

    rerender(<Stage place={PLACE} frame={{ bounds: REGION, nonce: 1, readerPick }} />);
    await later(1000);

    expect(panBy).toHaveBeenCalledTimes(pans);
  });

  it('does not pan a place whose pan a door\'s flight was still holding when the reader picked a region', async () => {
    const flight = { current: true };
    testMap.setView([53.6, -2.9], 9, { animate: false });
    const { rerender } = render(<Stage place={PLACE} frame={AREA} flyInFlightRef={flight} />);
    const panBy = vi.spyOn(testMap, 'panBy');

    flight.current = false;
    rerender(<Stage place={PLACE} frame={{ bounds: REGION, nonce: 1, readerPick: true }} flyInFlightRef={flight} />);
    await later(1000);

    expect(panBy).not.toHaveBeenCalled();
  });

  it('pans for a place selected after the answer took the view', async () => {
    const { rerender } = render(<Stage door={DOOR} answerId={1} place={PLACE} />);
    await later(1000);
    const panBy = vi.spyOn(testMap, 'panBy');

    rerender(<Stage door={DOOR} answerId={1} place={{ ...PLACE, id: 91, name: 'Next place', lat: 52.5 }} />);
    await later(1000);

    expect(panBy).toHaveBeenCalled();
  });

  it('pans again for the same place when a later door fits, the answer\'s hold having been used up', async () => {
    const { rerender } = render(<Stage door={DOOR} answerId={1} place={PLACE} />);
    await later(1000);
    const panBy = vi.spyOn(testMap, 'panBy');

    // A later door that lands west of the place, on a map already open.
    rerender(<Stage door={{ key: 'door:3', points: [[53.55, -3.9], [53.65, -3.6]] }} answerId={1} place={PLACE} />);
    await later(1000);

    expect(panBy).toHaveBeenCalled();
  });

  it('pans for the same place closed and opened again, when no panel counted the first opening', async () => {
    const { result, rerender } = renderHook(({ name }) => useMapCamera(name), { initialProps: { name: PLACE.name } });
    act(() => result.current.stampViewTaken());
    expect(result.current.viewTakenRef.current).toBe(PLACE.name);

    rerender({ name: null });
    rerender({ name: PLACE.name });

    expect(result.current.viewTakenRef.current).toBeNull();
  });
});

describe('telling the map the answer has taken the view', () => {
  const pick = {
    lat: 55.0, lng: -1.4, nonce: 1,
  };
  const count = (spy) => spy.mock.calls.length;

  it('says so for a fit and for a flown pick', () => {
    const onTakeView = vi.fn();
    const heard = vi.fn();
    testMap.on(VIEW_TAKEN_EVENT, heard);
    const { rerender } = render(controller({ onTakeView }));
    expect([count(onTakeView), count(heard)]).toEqual([1, 1]);

    rerender(controller({ onTakeView, selection: pick }));

    expect([count(onTakeView), count(heard)]).toEqual([2, 2]);
  });

  it('says nothing for a still choice, a passed-over answer, a frame with no box or a re-apply', () => {
    const onTakeView = vi.fn();
    const { rerender } = render(controller({ onTakeView, overtakenAnswerId: 1 }));
    rerender(controller({ onTakeView, overtakenAnswerId: 1, selection: { ...pick, still: true } }));
    expect(count(onTakeView)).toBe(0);

    testMap.remove();
    testMap = makeMap({ width: 0, height: 0 });
    render(controller({ onTakeView, answerId: 2 }));
    expect(count(onTakeView)).toBe(0);

    testMap.remove();
    testMap = makeMap();
    const fitted = render(controller({ onTakeView, answerId: 3, inset: { right: 0 } }));
    onTakeView.mockClear();
    fitted.rerender(controller({ onTakeView, answerId: 3, inset: { right: 200 } }));
    expect(count(onTakeView)).toBe(0);
  });
});

// The docked place panel covers the map's right edge: a fit that does not leave its width puts picks under it.
describe('the docked place panel', () => {
  const EAST_WEST = [{ lat: 54.6, lng: -3.0 }, { lat: 54.6, lng: -0.6 }];
  const xs = () => EAST_WEST.map((p) => testMap.latLngToContainerPoint([p.lat, p.lng]).x);
  const covered = () => LEAFLET_FRAME.width - placePanelWidth(LEAFLET_FRAME.width);
  beforeEach(() => { mockReducedMotion(true); });

  it('is left clear by the fit when it is up', () => {
    render(controller({ points: EAST_WEST, placePanelOpen: true }));
    expect(Math.max(...xs())).toBeLessThanOrEqual(covered());
  });

  it('costs nothing when it is not', () => {
    render(controller({ points: EAST_WEST, placePanelOpen: false }));
    expect(Math.max(...xs())).toBeGreaterThan(covered());
  });

  // A pin tap opens the panel: a re-apply there would take the map from the pin back to the picks.
  it('does not move the map by opening after the fit', () => {
    const view = render(controller({ points: EAST_WEST, placePanelOpen: false }));
    const before = testMap.getCenter();
    view.rerender(controller({ points: EAST_WEST, placePanelOpen: true }));
    expect(testMap.getCenter()).toEqual(before);
  });

  it('is read again when a settled resize re-applies the fit', () => {
    vi.useFakeTimers();
    const view = render(controller({ points: EAST_WEST, placePanelOpen: false }));
    view.rerender(controller({ points: EAST_WEST, placePanelOpen: true }));
    act(() => {
      testMap.fire('resize');
      vi.advanceTimersByTime(SETTLE_REFIT_MS);
    });
    expect(Math.max(...xs())).toBeLessThanOrEqual(covered());
  });

  it('is left clear when a settled resize re-applies a flight to one pick', () => {
    vi.useFakeTimers();
    const pick = { ...EAST_WEST[0], nonce: 1 };
    const view = render(controller({ points: EAST_WEST, placePanelOpen: false }));
    view.rerender(controller({ points: EAST_WEST, placePanelOpen: false, selection: pick }));
    view.rerender(controller({ points: EAST_WEST, placePanelOpen: true, selection: pick }));
    act(() => {
      testMap.fire('resize');
      vi.advanceTimersByTime(SETTLE_REFIT_MS);
    });
    expect(testMap.latLngToContainerPoint([pick.lat, pick.lng]).x).toBeCloseTo(covered() / 2, -1);
  });

  it('is left clear by a flight to one pick', () => {
    const pick = { ...EAST_WEST[0], nonce: 1 };
    const view = render(controller({ points: EAST_WEST, placePanelOpen: true }));
    view.rerender(controller({ points: EAST_WEST, placePanelOpen: true, selection: pick }));
    expect(testMap.latLngToContainerPoint([pick.lat, pick.lng]).x).toBeCloseTo(covered() / 2, -1);
  });
});

describe('a folding phone opened or closed', () => {
  it('drops the last move when a place is open, so the resize does not apply it again', () => {
    vi.useFakeTimers();
    const viewport = installViewport(382, 580);
    const fitBounds = vi.spyOn(testMap, 'fitBounds');
    const view = render(controller({ placeSelected: true }));
    act(() => viewport.resize(951, undefined, 585));
    view.rerender(controller({ placeSelected: true }));
    act(() => { testMap.fire('resize'); vi.advanceTimersByTime(SETTLE_REFIT_MS + 10); });
    expect(fitBounds).not.toHaveBeenCalled();
    resetViewport();
  });

  it('counts opening into the book as a change of shape', () => {
    vi.useFakeTimers();
    const viewport = installViewport(820, 600);
    const fitBounds = vi.spyOn(testMap, 'fitBounds');
    const view = render(controller({ placeSelected: true }));
    act(() => viewport.resize(951, undefined, 585));
    view.rerender(controller({ placeSelected: true }));
    act(() => { testMap.fire('resize'); vi.advanceTimersByTime(SETTLE_REFIT_MS + 10); });
    expect(fitBounds).not.toHaveBeenCalled();
    resetViewport();
  });

  it('applies it again after a resize when no place is open', () => {
    vi.useFakeTimers();
    const viewport = installViewport(382, 580);
    const fitBounds = vi.spyOn(testMap, 'fitBounds');
    const view = render(controller());
    act(() => viewport.resize(951, undefined, 585));
    view.rerender(controller());
    act(() => { testMap.fire('resize'); vi.advanceTimersByTime(SETTLE_REFIT_MS + 10); });
    expect(fitBounds).toHaveBeenCalledTimes(1);
    resetViewport();
  });
});
