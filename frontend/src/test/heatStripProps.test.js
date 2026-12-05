import { describe, expect, it, vi } from 'vitest';
import { withStripDefaults } from '../utils/heatStripProps.js';
import { NO_QUIET_OPEN } from '../utils/quietDays.js';

const REQUIRED = { cards: [], spots: [], todayStr: '2026-08-04' };

describe('withStripDefaults', () => {
  it('fills every optional prop a caller left out', () => {
    const resolved = withStripDefaults(REQUIRED);
    expect(resolved).toEqual({
      ...REQUIRED,
      origin: null,
      colourMode: null,
      homeCoords: null,
      highlightKeys: null,
      picksLocked: false,
      groundSets: null,
      picks: null,
      comingUpEntries: null,
      renderedEntryIds: null,
      openableKeys: null,
      forecastDates: null,
      quietOpen: NO_QUIET_OPEN,
      light: null,
    });
    expect(resolved.quietOpen).toBe(NO_QUIET_OPEN);
  });

  it('leaves the handlers undefined when they are not given', () => {
    const resolved = withStripDefaults(REQUIRED);
    ['onLaneEntryIds', 'onShowOnMap', 'onOpenLaneOnMap', 'onOpenWatched', 'onQuietToggle', 'onOpenWindow',
      'onSearchRegion'].forEach((name) => expect(resolved[name]).toBeUndefined());
  });

  it('takes a prop that is given, whatever it holds', () => {
    const origin = { name: 'Leeds', baseName: 'Leeds' };
    const quietOpen = new Set(['2026-08-05']);
    const resolved = withStripDefaults({
      ...REQUIRED, origin, quietOpen, picksLocked: true, colourMode: 'verdict', light: { sunrise: '05:20' },
    });
    expect(resolved.origin).toBe(origin);
    expect(resolved.quietOpen).toBe(quietOpen);
    expect(resolved.picksLocked).toBe(true);
    expect(resolved.colourMode).toBe('verdict');
    expect(resolved.light).toEqual({ sunrise: '05:20' });
  });

  it('keeps an explicit null a null, as a destructuring default would', () => {
    const resolved = withStripDefaults({ ...REQUIRED, quietOpen: null, picksLocked: null, origin: null });
    expect(resolved.quietOpen).toBeNull();
    expect(resolved.picksLocked).toBeNull();
    expect(resolved.origin).toBeNull();
  });

  it('keeps a falsy value a falsy value', () => {
    const resolved = withStripDefaults({ ...REQUIRED, picksLocked: false, colourMode: '' });
    expect(resolved.picksLocked).toBe(false);
    expect(resolved.colourMode).toBe('');
  });

  it('defaults a prop passed as undefined', () => {
    expect(withStripDefaults({ ...REQUIRED, origin: undefined, quietOpen: undefined }).origin).toBeNull();
    expect(withStripDefaults({ ...REQUIRED, quietOpen: undefined }).quietOpen).toBe(NO_QUIET_OPEN);
  });

  it('passes the handlers and the required props through by identity', () => {
    const onOpenWindow = vi.fn();
    const onQuietToggle = vi.fn();
    const cards = [{ key: 'a' }];
    const resolved = withStripDefaults({ ...REQUIRED, cards, onOpenWindow, onQuietToggle });
    expect(resolved.onOpenWindow).toBe(onOpenWindow);
    expect(resolved.onQuietToggle).toBe(onQuietToggle);
    expect(resolved.cards).toBe(cards);
  });

  it('does not change the object it was handed', () => {
    const props = { ...REQUIRED };
    withStripDefaults(props);
    expect(props).toEqual(REQUIRED);
  });

  it('keeps a prop it has no default for', () => {
    expect(withStripDefaults({ ...REQUIRED, runAge: '6h ago', hotTopics: [1] })).toMatchObject({
      runAge: '6h ago', hotTopics: [1],
    });
  });
});
