import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  returnTideButtonFocus, toolbarRoomStyle, getNextEventType, keepsSelectionOverAsk,
} from '../utils/mapViewHelpers.js';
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
    expect(getNextEventType([at(['LANDSCAPE'], `${TODAY}T10:00:00`)], '2026-01-16')).toBe('SUNSET');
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
