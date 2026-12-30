/**
 * The phone's show-all fit keeps its places under the chrome at the top of the map (the weather warnings), fits once more
 * if the warnings arrive late, and never after the reader has touched anything.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';

let map;
vi.mock('react-leaflet', () => ({ useMap: () => map }));

import FitBoundsController from '../components/map/camera/FitBoundsController.jsx';
import { CHROME_REFIT_MS } from '../components/map/camera/useChromeRefit.js';
import { showAllFrame, topUnderChrome } from '../components/map/camera/cameraGeometry.js';
import MapScoredToast from '../components/map/MapScoredToast.jsx';
import { obstacleSelector } from '../utils/mapLabelPlacement.js';

const HEIGHT = 643;
const FRAME = showAllFrame(true, HEIGHT);
const TOP = FRAME.paddingTopLeft[1];
let chrome;

/** A map whose frame holds the chrome group, `foot` px tall from its top. */
function makeMap(foot) {
  const frame = document.createElement('div');
  const container = document.createElement('div');
  chrome = document.createElement('div');
  chrome.dataset.testid = 'wf-map-chrome-tl';
  frame.append(container, chrome);
  // jsdom lays nothing out, and a 0x0 container holds the fit.
  Object.defineProperty(container, 'clientWidth', { get: () => 390 });
  Object.defineProperty(container, 'clientHeight', { get: () => HEIGHT });
  Object.defineProperty(chrome, 'offsetHeight', { configurable: true, get: () => chrome.foot });
  chrome.foot = foot;
  return {
    getContainer: () => container,
    getSize: () => ({ x: 390, y: HEIGHT }),
    invalidateSize: vi.fn(),
    fitBounds: vi.fn(),
    fire: vi.fn(),
  };
}

const target = (over = {}) => ({
  points: [[55.6, -1.7], [54.4, -3.1]], key: 'door-1', ...FRAME, clearChrome: true, ...over,
});
const draw = (props) => render(<FitBoundsController target={target()} {...props} />);
const topOf = (call) => map.fitBounds.mock.calls[call][1].paddingTopLeft[1];

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); });
afterEach(() => { vi.useRealTimers(); });

describe('topUnderChrome', () => {
  it.each([
    ['no warning', 0, TOP],
    ['one warning', 87, 131],
    ['two warnings', 132, 176],
    ['chrome so tall the places would have no room', 600, HEIGHT - 110 - 90],
  ])('with %s', (_, chromeFoot, expected) => {
    expect(topUnderChrome({ top: TOP, bottom: 110, chromeFoot, frameHeight: HEIGHT })).toBe(expected);
  });

  it('leaves the fixed inset on an unmeasured frame', () => {
    expect(topUnderChrome({ top: TOP, bottom: 110, chromeFoot: 87, frameHeight: 0 })).toBe(TOP);
  });
});

describe('the fit', () => {
  it('puts the top inset under the chrome and leaves the foot as it was', () => {
    map = makeMap(132);
    draw();
    expect(topOf(0)).toBe(176);
    expect(map.fitBounds.mock.calls[0][1].paddingBottomRight).toEqual(FRAME.paddingBottomRight);
  });

  it('keeps the fixed inset for any other door, a desktop one included', () => {
    map = makeMap(132);
    draw({ target: target({ ...showAllFrame(false, HEIGHT), clearChrome: false }) });
    expect(topOf(0)).toBe(showAllFrame(false, HEIGHT).paddingTopLeft[1]);
  });

  it('fits once more when the warnings arrive late, and only once', () => {
    map = makeMap(0);
    const view = draw({ chromeNonce: 0 });
    expect(topOf(0)).toBe(TOP);
    chrome.foot = 87;
    view.rerender(<FitBoundsController target={target()} chromeNonce={1} />);
    expect(map.fitBounds).toHaveBeenCalledTimes(2);
    expect(topOf(1)).toBe(131);
    expect(map.fitBounds.mock.calls[1][1].animate).toBe(false);
    chrome.foot = 132;
    view.rerender(<FitBoundsController target={target()} chromeNonce={2} />);
    expect(map.fitBounds).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['a pan', () => fireEvent.pointerDown(document.body)],
    ['a wheel zoom', () => fireEvent.wheel(document.body)],
    ['a key', () => fireEvent.keyDown(document.body, { key: '+' })],
  ])('never fits again after %s', (_, act_) => {
    map = makeMap(0);
    const view = draw({ chromeNonce: 0 });
    act(() => { act_(); });
    chrome.foot = 87;
    view.rerender(<FitBoundsController target={target()} chromeNonce={1} />);
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a place has been selected', { placeSelected: true }],
    ['the map has gone from the screen', { active: false }],
  ])('never fits again once %s', (_, props) => {
    map = makeMap(0);
    const view = draw({ chromeNonce: 0 });
    view.rerender(<FitBoundsController target={target()} chromeNonce={0} {...props} />);
    chrome.foot = 87;
    view.rerender(<FitBoundsController target={target()} chromeNonce={1} />);
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
  });

  it('never fits again long after the door', () => {
    map = makeMap(0);
    const view = draw({ chromeNonce: 0 });
    vi.setSystemTime(Date.now() + CHROME_REFIT_MS + 1);
    chrome.foot = 87;
    view.rerender(<FitBoundsController target={target()} chromeNonce={1} />);
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
  });
});

describe('the faded scored toast', () => {
  const scores = new Map([['A|2026-05-10|SUNRISE|x', 1]]);
  const toast = (isMobile, onFadedChange) => render(
    <MapScoredToast
      isMobile={isMobile}
      briefingScores={scores}
      date="2026-05-10"
      eventType="SUNRISE"
      solarWindowOnScreen={() => true}
      onFadedChange={onFadedChange}
    />,
  );
  const obstacles = () => document.querySelectorAll(obstacleSelector()).length;

  it.each([
    ['a phone, where it stops blocking labels', true, 0, true],
    ['a desktop, where it stays', false, 1, false],
  ])('on %s', async (_, isMobile, left, faded) => {
    vi.useFakeTimers();
    const onFadedChange = vi.fn();
    toast(isMobile, onFadedChange);
    expect(obstacles()).toBe(1);
    await act(async () => { vi.advanceTimersByTime(3100); });
    expect(obstacles()).toBe(left);
    expect(onFadedChange.mock.calls.at(-1)[0]).toBe(faded);
  });
});
