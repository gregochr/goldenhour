import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { buildReachFacts } from '../utils/mapReachFacts.js';
import { buildTideStripView } from '../utils/mapTideStripView.js';
import { getNextEventType, keepsSelectionOverAsk, returnTideButtonFocus } from '../utils/mapViewHelpers.js';

describe('the map view\'s empty lists', () => {
  let constants;
  beforeEach(async () => {
    vi.resetModules();
    constants = await import('../utils/mapViewConstants.js');
  });

  // Shared frozen-in-practice defaults: a list that is not empty would show on screen as data.
  it.each([
    'NO_STOOD_PLACES', 'EMPTY_ROWS', 'EMPTY_DATES', 'NO_BIG_SEAS', 'NO_HOT_TOPICS', 'NO_TOPIC_TYPES',
    'NO_TOPIC_CHIPS', 'NO_LOCKED_TOPIC_TYPES', 'NO_HW_TICKS', 'NO_ASK_PICKS', 'NO_PAST_WINDOWS',
  ])('%s is empty', (name) => {
    expect(constants[name]).toEqual([]);
  });

  it('names the two tide topic types', () => {
    expect(constants.TIDE_TOPIC_TYPES).toEqual(['SPRING_TIDE', 'KING_TIDE']);
  });
});

describe('returnTideButtonFocus', () => {
  afterEach(() => { document.body.innerHTML = ''; });

  const mount = (html) => {
    document.body.innerHTML = `<div id="pane">${html}</div>`;
    return document.getElementById('pane');
  };

  it('does nothing without a pane or without the tide panel', () => {
    expect(() => returnTideButtonFocus(null)).not.toThrow();
    expect(() => returnTideButtonFocus(mount(''))).not.toThrow();
  });

  it('gives focus back to the Tide button, without scrolling, when the panel held it', () => {
    const pane = mount('<button data-testid="map-tide-button">Tide</button>'
      + '<div data-testid="wf-map-tide-panel"><button id="in">x</button></div>');
    const button = pane.querySelector('[data-testid="map-tide-button"]');
    const focus = vi.spyOn(button, 'focus');
    pane.querySelector('#in').focus();
    returnTideButtonFocus(pane);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it('copes with a panel that holds focus and no Tide button to return it to', () => {
    const pane = mount('<div data-testid="wf-map-tide-panel"><button id="in">x</button></div>');
    pane.querySelector('#in').focus();
    expect(() => returnTideButtonFocus(pane)).not.toThrow();
  });
});

describe('getNextEventType', () => {
  const DATE = '2026-10-23';
  const at = (sunrise) => ({
    locationType: ['LANDSCAPE'],
    forecastsByDate: new Map([[DATE, { sunrise: sunrise ? { solarEventTime: sunrise } : null }]]),
  });

  beforeEach(() => vi.useFakeTimers({ now: new Date('2026-10-23T06:00:00Z') }));
  afterEach(() => vi.useRealTimers());

  it('looks past a place with no sunrise to the next one', () => {
    expect(getNextEventType([at(null), at(`${DATE}T07:00:00`)], DATE)).toBe('SUNRISE');
  });

  it('is sunset from the moment of sunrise', () => {
    expect(getNextEventType([at(`${DATE}T06:00:00`)], DATE)).toBe('SUNSET');
  });
});

describe('keepsSelectionOverAsk', () => {
  it('lets the answer through when nothing is selected', () => {
    expect(keepsSelectionOverAsk({
      selected: null, tappedSince: false, wantsCallout: true, askSectionOpen: false, place: 'A', freshStep: false,
    })).toBe(false);
  });
});

describe('buildReachFacts', () => {
  const facts = (over) => buildReachFacts({ driveOverride: null, reachById: null, origin: null, homeCoords: null, ...over });

  it('has no measured reach for an empty drive entry', () => {
    expect(facts({ reachById: new Map([[1, undefined]]), homeCoords: { lat: 1, lon: 2 } }).mapReachMeasured).toBe(false);
  });

  it.each([
    ['both', { lat: 1, lon: 2 }, true],
    ['no longitude', { lat: 1 }, false],
    ['no latitude', { lon: 2 }, false],
    ['nothing', null, false],
  ])('has home coordinates only with %s', (name, homeCoords, expected) => {
    expect(facts({ homeCoords }).hasHomeCoords).toBe(expected);
  });
});

describe('buildTideStripView', () => {
  it('gives no sibling times when no window is open', () => {
    const view = buildTideStripView({ activeMapEvent: undefined, labelSpots: [], mapEvents: [], activeEvIndex: -1 });
    expect([view.tideStripSunriseTime, view.tideStripSunsetTime]).toEqual([null, null]);
  });
});
