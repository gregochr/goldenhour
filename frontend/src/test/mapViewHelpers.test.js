import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  returnTideButtonFocus, toolbarRoomStyle, getNextEventType, keepsSelectionOverAsk,
} from '../utils/mapViewHelpers.js';
import { setRewind } from '../utils/rewind.js';
import { placePanelWidth } from '../utils/mapCallout.js';

describe('returnTideButtonFocus', () => {
  let pane;
  beforeEach(() => {
    pane = document.body.appendChild(document.createElement('div'));
    pane.innerHTML = '<button data-testid="map-tide-button">Tide</button>'
      + '<div data-testid="wf-map-tide-panel"><button id="inside">in</button></div><button id="outside">out</button>';
  });
  afterEach(() => pane.remove());

  it('hands focus to the Tide button from inside the strip', () => {
    pane.querySelector('#inside').focus();
    returnTideButtonFocus(pane);
    expect(document.activeElement).toBe(pane.querySelector('[data-testid="map-tide-button"]'));
  });

  it('leaves focus that is outside the strip where it is', () => {
    pane.querySelector('#outside').focus();
    returnTideButtonFocus(pane);
    expect(document.activeElement).toBe(pane.querySelector('#outside'));
  });
});

describe('toolbarRoomStyle', () => {
  it('gives no style before the pane is measured', () => {
    expect(toolbarRoomStyle(0, false)).toBeUndefined();
  });

  it('gives the whole pane with no place panel', () => {
    expect(toolbarRoomStyle(1000, false)).toEqual({ '--wf-room-w': '1000px' });
  });

  it("takes the docked panel's width off the room", () => {
    expect(toolbarRoomStyle(1000, true)).toEqual({ '--wf-room-w': `${1000 - placePanelWidth(1000)}px` });
  });
});

describe('getNextEventType', () => {
  const TODAY = '2026-01-15';
  const at = (locationType, sunrise) => ({
    locationType, forecastsByDate: new Map([[TODAY, { sunrise: { solarEventTime: sunrise } }]]),
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${TODAY}T09:00:00Z`));
  });
  afterEach(() => vi.useRealTimers());

  it('is sunrise while today\'s sunrise is still ahead', () => {
    expect(getNextEventType([at(['LANDSCAPE'], `${TODAY}T10:00:00`)], TODAY)).toBe('SUNRISE');
  });

  it('is sunset once today\'s sunrise has gone', () => {
    expect(getNextEventType([at(['LANDSCAPE'], `${TODAY}T08:00:00`)], TODAY)).toBe('SUNSET');
  });

  it('is sunset on any other date', () => {
    const tomorrow = [{
      locationType: ['LANDSCAPE'],
      forecastsByDate: new Map([['2026-01-16', { sunrise: { solarEventTime: '2026-01-16T08:00:00' } }]]),
    }];
    expect(getNextEventType(tomorrow, '2026-01-16')).toBe('SUNSET');
  });

  it('reads past a wildlife-only place', () => {
    const places = [at(['WILDLIFE'], `${TODAY}T08:00:00`), at(['LANDSCAPE'], `${TODAY}T10:00:00`)];
    expect(getNextEventType(places, TODAY)).toBe('SUNRISE');
  });

  it('is sunset when no place has a sunrise time', () => {
    expect(getNextEventType([at(['LANDSCAPE'], undefined)], TODAY)).toBe('SUNSET');
  });
});

describe('keepsSelectionOverAsk', () => {
  const asked = {
    selected: 'Kelso', tappedSince: false, wantsCallout: true, askSectionOpen: false, place: 'Alnwick', freshStep: false,
  };

  it('keeps a place tapped since the choice', () => {
    expect(keepsSelectionOverAsk({ ...asked, tappedSince: true, wantsCallout: false })).toBe(true);
  });

  it('yields to a choice that wants no callout', () => {
    expect(keepsSelectionOverAsk({ ...asked, wantsCallout: false })).toBe(false);
  });

  it('keeps another selected place from a choice that wants its callout', () => {
    expect(keepsSelectionOverAsk(asked)).toBe(true);
  });

  it('keeps the reopened Ask section', () => {
    expect(keepsSelectionOverAsk({ ...asked, selected: null, askSectionOpen: true })).toBe(true);
  });

  it('lets a Pick step replace the place it is stepping from', () => {
    expect(keepsSelectionOverAsk({ ...asked, freshStep: true })).toBe(false);
  });

  it('lets the choice open with nothing selected', () => {
    expect(keepsSelectionOverAsk({ ...asked, selected: null })).toBe(false);
  });
});

describe("getNextEventType's own clock and places", () => {
  const place = (date, locationType, sunrise) => [{
    locationType, forecastsByDate: new Map([[date, { sunrise: { solarEventTime: sunrise } }]]),
  }];

  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
  afterEach(() => {
    setRewind(null);
    vi.useRealTimers();
  });

  it('takes today from the UK calendar just after a summer midnight', () => {
    vi.setSystemTime(new Date('2026-06-15T23:30:00Z'));
    expect(getNextEventType(place('2026-06-16', ['LANDSCAPE'], '2026-06-16T03:40:00'), '2026-06-16')).toBe('SUNRISE');
  });

  it('reads the rewound instant', () => {
    vi.setSystemTime(new Date('2026-01-20T12:00:00Z'));
    setRewind('2026-01-15T07:00:00Z');
    expect(getNextEventType(place('2026-01-15', ['LANDSCAPE'], '2026-01-15T08:20:00'), '2026-01-15')).toBe('SUNRISE');
  });

  it('reads a place that is wildlife as well as landscape', () => {
    vi.setSystemTime(new Date('2026-01-15T07:00:00Z'));
    const both = place('2026-01-15', ['LANDSCAPE', 'WILDLIFE'], '2026-01-15T08:20:00');
    expect(getNextEventType(both, '2026-01-15')).toBe('SUNRISE');
  });

  it('reads past a place with no types', () => {
    vi.setSystemTime(new Date('2026-01-15T09:00:00Z'));
    const places = [
      ...place('2026-01-15', [], '2026-01-15T08:20:00'),
      ...place('2026-01-15', ['LANDSCAPE'], '2026-01-15T10:00:00'),
    ];
    expect(getNextEventType(places, '2026-01-15')).toBe('SUNRISE');
  });
});
