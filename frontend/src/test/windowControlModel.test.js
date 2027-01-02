/**
 * The window control's view-model steps (`components/map/windowControlModel.js`): one case per branch,
 * every expected value written out by hand.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  dayHeadingClass, drawsBigSeas, fitKeyOf, fitSignature, flashPhaseOf, groupByDate, isInsideOwnKeys,
  keyAction, kindClass, kindText, menuFitMode, menuOpenTarget, menuScrollTarget, nightPillName, nightRowWords, noStoredLineOf, overflows, pillPopupProps,
  prevDescribedBy, prevLabel, rowAt, rowTopicIcons, scoreCellKind, showEarlierGroup, splitDayGroups, statusText,
  stepLabel, stepName, stepTarget, topicSlotCount, verdictAt, verdictOfRow, windowPosition, withPropDefaults,
} from '../components/map/windowControlModel.js';
import { STANDOUT_WORD, VERDICT_WORDS } from '../utils/verdictWords.js';

const { WORTH_IT, MAYBE, STAND_DOWN } = VERDICT_WORDS;

const SUNRISE = { id: 'a', kind: 'solar', eventType: 'SUNRISE', date: '2026-09-02', label: 'Today SUNRISE' };
const SUNSET = { id: 'b', kind: 'solar', eventType: 'SUNSET', date: '2026-09-02', label: 'Today SUNSET' };
const PAST = { ...SUNRISE, id: 'p', past: true };
const ASTRO = {
  id: 'n', kind: 'night', eventType: 'ASTRO', date: '2026-09-03', label: 'Tomorrow', dayLabel: 'Tue 3', time: '23:10', bestRating: 3,
};

describe('fresh-load tables', () => {
  it('keeps the kind words, one by one', async () => {
    // The tables are module-level, so a fresh import is what reads them as written.
    vi.resetModules();
    const fresh = await import('../components/map/windowControlModel.js');
    expect(Object.keys(fresh.KIND_TEXT)).toEqual(['SUNRISE', 'SUNSET', 'ASTRO', 'AURORA', 'HIGH_WATER']);
    expect(fresh.KIND_TEXT.SUNRISE).toBe('Sunrise');
    expect(fresh.KIND_TEXT.SUNSET).toBe('Sunset');
    expect(fresh.KIND_TEXT.ASTRO).toBe('Dark sky');
    expect(fresh.KIND_TEXT.AURORA).toBe('Aurora');
    expect(fresh.KIND_TEXT.HIGH_WATER).toBe('High water');
  });

  it('keeps the topic glyphs, one by one', async () => {
    vi.resetModules();
    const fresh = await import('../components/map/windowControlModel.js');
    expect(Object.keys(fresh.CHANNEL_ICON)).toEqual(['tide', 'aurora', 'nlc', 'snow', 'eclipse', 'plain']);
    expect(fresh.CHANNEL_ICON.tide).toBe('\u{1F30A}');
    expect(fresh.CHANNEL_ICON.aurora).toBe('\u{1F30C}');
    expect(fresh.CHANNEL_ICON.nlc).toBe('✨');
    expect(fresh.CHANNEL_ICON.snow).toBe('❄️');
    expect(fresh.CHANNEL_ICON.eclipse).toBe('●');
    expect(fresh.CHANNEL_ICON.plain).toBe('•');
  });

  it('keeps the scroll pad at six pixels', async () => {
    vi.resetModules();
    const fresh = await import('../components/map/windowControlModel.js');
    expect(fresh.MENU_SCROLL_PAD_PX).toBe(6);
  });

  it('keeps the flash and fade timings at 700 and 500 ms', async () => {
    vi.resetModules();
    const fresh = await import('../components/map/useWindowControl.js');
    expect(fresh.FLASH_MS).toBe(700);
    expect(fresh.FADE_MS).toBe(500);
  });
});

describe('kindText', () => {
  it('names a known event type with its table word', () => {
    expect(kindText({ eventType: 'HIGH_WATER' })).toBe('High water');
  });

  it('falls back to the raw event type for one the table lacks', () => {
    expect(kindText({ eventType: 'MYSTERY' })).toBe('MYSTERY');
  });
});

describe('kindClass', () => {
  it.each([
    [{ kind: 'solar', eventType: 'SUNRISE' }, 'am'],
    [{ kind: 'solar', eventType: 'SUNSET' }, 'pm'],
    [{ kind: 'hw', eventType: 'HIGH_WATER' }, 'hw'],
  ])('maps %j to %s', (row, expected) => {
    expect(kindClass(row)).toBe(expected);
  });
});

describe('rowAt and verdictOfRow and verdictAt', () => {
  const events = [SUNRISE, PAST, SUNSET];
  const tier = { tier: 'WORTH_IT' };
  const verdicts = new Map([['a', tier], ['p', { tier: 'MAYBE' }], ['b', null]]);

  it('returns the row at an in-range index', () => {
    expect(rowAt(events, 2)).toBe(SUNSET);
  });

  it('returns null below zero and at the list length', () => {
    expect(rowAt(events, -1)).toBeNull();
    expect(rowAt(events, 3)).toBeNull();
  });

  it('returns the first row at index zero', () => {
    expect(rowAt(events, 0)).toBe(SUNRISE);
  });

  it('gives a served row its verdict', () => {
    expect(verdictOfRow(SUNRISE, verdicts)).toBe(tier);
  });

  it('gives a past row no verdict even when the map holds one', () => {
    expect(verdictOfRow(PAST, verdicts)).toBeNull();
  });

  it('gives a row whose entry is null no verdict', () => {
    expect(verdictOfRow(SUNSET, verdicts)).toBeNull();
  });

  it('gives a row missing from the map no verdict', () => {
    expect(verdictOfRow(ASTRO, verdicts)).toBeNull();
  });

  it('gives no verdict without a map, or without a row', () => {
    expect(verdictOfRow(SUNRISE, null)).toBeNull();
    expect(verdictOfRow(SUNRISE, undefined)).toBeNull();
    expect(verdictOfRow(null, verdicts)).toBeNull();
  });

  it('reads the verdict through the index', () => {
    expect(verdictAt(events, verdicts, 0)).toBe(tier);
    expect(verdictAt(events, verdicts, 1)).toBeNull();
    expect(verdictAt(events, verdicts, 9)).toBeNull();
  });
});

describe('flashPhaseOf', () => {
  it('is lit while the key has not been spent', () => {
    expect(flashPhaseOf(3, 2, 2)).toBe('true');
  });

  it('is fading once the flash is spent and the fade is not', () => {
    expect(flashPhaseOf(3, 3, 2)).toBe('fading');
  });

  it('is undefined once both are spent', () => {
    expect(flashPhaseOf(3, 3, 3)).toBeUndefined();
  });

  it('never flashes on a zero key', () => {
    expect(flashPhaseOf(0, 5, 5)).toBeUndefined();
    expect(flashPhaseOf(0, 1, 1)).toBeUndefined();
  });

  it('fades on a nonzero key whose fade key differs while the flash key matches', () => {
    expect(flashPhaseOf(1, 1, 0)).toBe('fading');
  });
});

describe('nightPillName', () => {
  it('names a night row with kind, day, time and its best rating’s word', () => {
    expect(nightPillName(ASTRO, false)).toBe(`Dark sky, Tue 3, 23:10, best ${MAYBE}`);
  });

  it('says Poor for a one', () => {
    expect(nightPillName({ ...ASTRO, bestRating: 1 }, false)).toBe(`Dark sky, Tue 3, 23:10, best ${STAND_DOWN}`);
  });

  it('says a 5 on an aurora night is a Standout, and on an astro night is not (N10)', () => {
    expect(nightPillName({ ...ASTRO, eventType: 'AURORA', bestRating: 5 }, false))
      .toBe(`Aurora, Tue 3, 23:10, best ${WORTH_IT}, ${STANDOUT_WORD}`);
    expect(nightPillName({ ...ASTRO, bestRating: 5 }, false)).toBe(`Dark sky, Tue 3, 23:10, best ${WORTH_IT}`);
  });

  it('says a night with no best rating is not scored yet', () => {
    expect(nightPillName({ ...ASTRO, bestRating: undefined }, false)).toBe('Dark sky, Tue 3, 23:10, not scored yet');
  });

  it('leaves the not-scored words out of a shaped body', () => {
    expect(nightPillName({ ...ASTRO, bestRating: null }, true)).toBe('Dark sky, Tue 3, 23:10');
  });

  it('keeps the best word on a shaped body', () => {
    expect(nightPillName({ ...ASTRO, bestRating: 2 }, true)).toBe(`Dark sky, Tue 3, 23:10, best ${STAND_DOWN}`);
  });

  it('falls back to the label when there is no day label, and omits an empty time', () => {
    expect(nightPillName({ ...ASTRO, dayLabel: undefined, time: '', bestRating: 4 }, false)).toBe(`Dark sky, Tomorrow, best ${WORTH_IT}`);
  });

  it('keeps an empty-string day label as its own value, not the label', () => {
    expect(nightPillName({ ...ASTRO, dayLabel: '', time: undefined, bestRating: 4 }, false)).toBe(`Dark sky, best ${WORTH_IT}`);
  });

  it('names the aurora kind, and an unknown event type by itself', () => {
    expect(nightPillName({ ...ASTRO, eventType: 'AURORA' }, false)).toBe(`Aurora, Tue 3, 23:10, best ${MAYBE}`);
    expect(nightPillName({ ...ASTRO, eventType: 'ODDITY' }, false)).toBe(`ODDITY, Tue 3, 23:10, best ${MAYBE}`);
  });

  it('gives a solar, a high-water, a past and an absent row no night name', () => {
    expect(nightPillName(SUNRISE, false)).toBeUndefined();
    expect(nightPillName({ ...ASTRO, kind: 'hw' }, false)).toBeUndefined();
    expect(nightPillName({ ...ASTRO, past: true }, false)).toBeUndefined();
    expect(nightPillName(null, false)).toBeUndefined();
  });

  it('names a night row whose past flag is merely truthy but not true', () => {
    expect(nightPillName({ ...ASTRO, past: 1 }, false)).toBe(`Dark sky, Tue 3, 23:10, best ${MAYBE}`);
  });

  it('treats a zero best rating as a figure, not as unscored', () => {
    expect(nightPillName({ ...ASTRO, bestRating: 0 }, false)).toBe(`Dark sky, Tue 3, 23:10, best ${STAND_DOWN}`);
  });
});

describe('stepLabel and stepName', () => {
  const events = [SUNRISE, PAST, SUNSET, ASTRO];
  const verdicts = new Map([
    ['a', { tier: 'WORTH_IT' }],
    ['b', { tier: 'MAYBE', scope: { tierMinutes: 45 } }],
    ['n', { tier: 'STAND_DOWN' }],
  ]);

  it('is the bare base without a verdict', () => {
    expect(stepLabel('Next event', null)).toBe('Next event');
  });

  it('carries the verdict word', () => {
    expect(stepLabel('Next event', { tier: 'WORTH_IT' })).toBe(`Next event, ${VERDICT_WORDS.WORTH_IT}`);
  });

  it('carries the scope after the word, spoken in full', () => {
    expect(stepLabel('Next event', { tier: 'MAYBE', scope: { tierMinutes: 45 } })).toBe(`Next event, ${VERDICT_WORDS.MAYBE}, within 45 min`);
  });

  it('is the bare base for a tier with no word', () => {
    expect(stepLabel('Next event', { tier: 'NOPE' })).toBe('Next event');
  });

  it('is the bare base when the stepper is disabled', () => {
    expect(stepName('Next event', 0, true, events, verdicts)).toBe('Next event');
  });

  it('says past for a past neighbour', () => {
    expect(stepName('Previous event', 1, false, events, verdicts)).toBe('Previous event, past');
  });

  it('carries the neighbour verdict', () => {
    expect(stepName('Next event', 0, false, events, verdicts)).toBe(`Next event, ${VERDICT_WORDS.WORTH_IT}`);
    expect(stepName('Next event', 2, false, events, verdicts)).toBe(`Next event, ${VERDICT_WORDS.MAYBE}, within 45 min`);
    expect(stepName('Next event', 3, false, events, verdicts)).toBe(`Next event, ${VERDICT_WORDS.STAND_DOWN}`);
  });

  it('is the bare base for an index outside the list', () => {
    expect(stepName('Next event', 4, false, events, verdicts)).toBe('Next event');
    expect(stepName('Previous event', -1, false, events, verdicts)).toBe('Previous event');
  });
});

describe('windowPosition', () => {
  const rows = [SUNRISE, SUNSET, ASTRO];
  const base = {
    events: rows, activeIndex: 1, canLoadOlder: false, onLoadOlderDay: null, olderDayLabel: null, olderDayLoadingLabel: null,
  };
  const fetchable = { canLoadOlder: true, onLoadOlderDay: () => {}, olderDayLabel: 'Thu 13' };

  it('is mid-list: both steppers live, nothing to load', () => {
    expect(windowPosition(base)).toEqual({
      active: SUNSET, loadable: false, loading: false, atStart: false, atEnd: false, onlyOneWindow: false, prevLoads: false,
    });
  });

  it('is at the start on the oldest window when nothing can be fetched', () => {
    expect(windowPosition({ ...base, activeIndex: 0 })).toEqual({
      active: SUNRISE, loadable: false, loading: false, atStart: true, atEnd: false, onlyOneWindow: false, prevLoads: false,
    });
  });

  it('is at the end on the last window', () => {
    expect(windowPosition({ ...base, activeIndex: 2 })).toEqual({
      active: ASTRO, loadable: false, loading: false, atStart: false, atEnd: true, onlyOneWindow: false, prevLoads: false,
    });
  });

  it('is not at the start on the oldest window when a day can be fetched, and `‹` loads', () => {
    expect(windowPosition({ ...base, ...fetchable, activeIndex: 0 })).toEqual({
      active: SUNRISE, loadable: true, loading: false, atStart: false, atEnd: false, onlyOneWindow: false, prevLoads: true,
    });
  });

  it('is not loadable without the callback or without the label', () => {
    expect(windowPosition({ ...base, ...fetchable, onLoadOlderDay: null }).loadable).toBe(false);
    expect(windowPosition({ ...base, ...fetchable, olderDayLabel: '' }).loadable).toBe(false);
    expect(windowPosition({ ...base, ...fetchable, canLoadOlder: false }).loadable).toBe(false);
  });

  it('is loading while a day is being fetched: both ends disabled, no load on `‹`', () => {
    expect(windowPosition({ ...base, ...fetchable, activeIndex: 0, olderDayLoadingLabel: 'Thu 13' })).toEqual({
      active: SUNRISE, loadable: true, loading: true, atStart: true, atEnd: true, onlyOneWindow: false, prevLoads: false,
    });
  });

  it('has no active row and both ends disabled when the index matches nothing', () => {
    expect(windowPosition({ ...base, activeIndex: -1 })).toEqual({
      active: null, loadable: false, loading: false, atStart: true, atEnd: true, onlyOneWindow: false, prevLoads: false,
    });
    expect(windowPosition({ ...base, activeIndex: 3 }).active).toBeNull();
  });

  it('has no prevLoads without an active row even when a day can be fetched', () => {
    expect(windowPosition({ ...base, ...fetchable, activeIndex: -1 }).prevLoads).toBe(false);
  });

  it('is one window only when the list holds one and nothing can load', () => {
    expect(windowPosition({ ...base, events: [SUNRISE], activeIndex: 0 })).toEqual({
      active: SUNRISE, loadable: false, loading: false, atStart: true, atEnd: true, onlyOneWindow: true, prevLoads: false,
    });
    expect(windowPosition({ ...base, ...fetchable, events: [SUNRISE], activeIndex: 0 }).onlyOneWindow).toBe(false);
    expect(windowPosition({ ...base, events: [SUNRISE], activeIndex: 0, olderDayLoadingLabel: 'Thu 13' }).onlyOneWindow).toBe(false);
  });
});

describe('stepTarget', () => {
  it('lands on the neighbour in range', () => {
    expect(stepTarget(1, 1, 3)).toBe(2);
    expect(stepTarget(1, -1, 3)).toBe(0);
  });

  it('is null when stepping off either end', () => {
    expect(stepTarget(0, -1, 3)).toBeNull();
    expect(stepTarget(2, 1, 3)).toBeNull();
  });

  it('lands on the last index exactly', () => {
    expect(stepTarget(1, 1, 3)).toBe(2);
    expect(stepTarget(0, 1, 1)).toBeNull();
  });
});

describe('isInsideOwnKeys and keyAction', () => {
  const inDoor = { closest: vi.fn(() => ({})) };
  const outside = { closest: vi.fn(() => null) };

  it('is inside a door when closest finds one, asking for all the door classes', () => {
    inDoor.closest.mockClear();
    expect(isInsideOwnKeys(inDoor)).toBe(true);
    expect(inDoor.closest).toHaveBeenCalledWith('.wf-sun-night, .wf-win-guide, .wf-pulldown');
  });

  it('is not inside a door when closest finds none, or the target cannot ask', () => {
    expect(isInsideOwnKeys(outside)).toBe(false);
    expect(isInsideOwnKeys({})).toBe(false);
    expect(isInsideOwnKeys(null)).toBe(false);
    expect(isInsideOwnKeys(undefined)).toBe(false);
  });

  it('maps the arrows to prev and next', () => {
    expect(keyAction('ArrowLeft', outside, false)).toBe('prev');
    expect(keyAction('ArrowRight', outside, false)).toBe('next');
  });

  it('leaves the arrows to a door that owns its own keys', () => {
    expect(keyAction('ArrowLeft', inDoor, true)).toBeNull();
    expect(keyAction('ArrowRight', inDoor, true)).toBeNull();
  });

  it('closes on Escape only while open, even from inside a door', () => {
    expect(keyAction('Escape', outside, true)).toBe('close');
    expect(keyAction('Escape', inDoor, true)).toBe('close');
    expect(keyAction('Escape', outside, false)).toBeNull();
  });

  it('does not ask the target about a key that is not an arrow', () => {
    const spy = { closest: vi.fn(() => ({})) };
    expect(keyAction('Escape', spy, true)).toBe('close');
    expect(keyAction('a', spy, true)).toBeNull();
    expect(spy.closest).not.toHaveBeenCalled();
  });

  it('ignores every other key', () => {
    ['Home', 'End', 'Enter', 'Tab', ' '].forEach((key) => {
      expect(keyAction(key, outside, true)).toBeNull();
    });
  });
});

describe('statusText', () => {
  it('announces the fetch in flight with an ellipsis', () => {
    expect(statusText(true, 'Thu 13', 'No stored forecast for Fri 16')).toBe('Loading Thu 13…');
  });

  it('says the empty-day line otherwise', () => {
    expect(statusText(false, 'Thu 13', 'No stored forecast for Fri 16')).toBe('No stored forecast for Fri 16');
  });

  it('is empty with neither', () => {
    expect(statusText(false, null, null)).toBe('');
    expect(statusText(false, null, undefined)).toBe('');
  });

  it('keeps an empty-string line as is', () => {
    expect(statusText(false, null, '')).toBe('');
  });
});

describe('prevLabel and prevDescribedBy', () => {
  const events = [SUNRISE, SUNSET];
  const verdicts = new Map([['a', { tier: 'WORTH_IT' }]]);

  it('names the fetch when `‹` loads', () => {
    expect(prevLabel({
      prevLoads: true, olderDayLabel: 'Thu 13', activeIndex: 0, atStart: false, events, verdicts,
    })).toBe('Load Thu 13');
  });

  it('names the neighbour otherwise', () => {
    expect(prevLabel({
      prevLoads: false, olderDayLabel: 'Thu 13', activeIndex: 1, atStart: false, events, verdicts,
    })).toBe(`Previous event, ${VERDICT_WORDS.WORTH_IT}`);
  });

  it('is the bare base when disabled', () => {
    expect(prevLabel({
      prevLoads: false, olderDayLabel: null, activeIndex: 0, atStart: true, events, verdicts,
    })).toBe('Previous event');
  });

  it('points at the status line at the floor with an empty-day line and no fetch', () => {
    expect(prevDescribedBy({ atStart: true, noStoredLine: 'No stored', loading: false, onlyOneWindow: false })).toBe('wf-win-status');
  });

  it('points at the one-window reason when that is the only reason', () => {
    expect(prevDescribedBy({ atStart: true, noStoredLine: null, loading: false, onlyOneWindow: true })).toBe('wf-win-only');
    expect(prevDescribedBy({ atStart: true, noStoredLine: 'No stored', loading: true, onlyOneWindow: true })).toBe('wf-win-only');
    expect(prevDescribedBy({ atStart: false, noStoredLine: 'No stored', loading: false, onlyOneWindow: true })).toBe('wf-win-only');
  });

  it('points at nothing when neither applies', () => {
    expect(prevDescribedBy({ atStart: false, noStoredLine: null, loading: false, onlyOneWindow: false })).toBeUndefined();
    expect(prevDescribedBy({ atStart: true, noStoredLine: 'No stored', loading: true, onlyOneWindow: false })).toBeUndefined();
  });
});

describe('pillPopupProps', () => {
  it('hands over the phone override as the popup semantics, in order', () => {
    const onPress = () => {};
    const props = pillPopupProps({ expanded: true, controlsId: 'peek', onPress }, false, () => {});
    expect(Object.keys(props)).toEqual(['aria-expanded', 'aria-controls', 'onClick']);
    expect(props['aria-expanded']).toBe(true);
    expect(props['aria-controls']).toBe('peek');
    expect(props.onClick).toBe(onPress);
  });

  it('claims the listbox with the dropdown own open state, in order', () => {
    const props = pillPopupProps(null, true, () => {});
    expect(Object.keys(props)).toEqual(['aria-haspopup', 'aria-expanded', 'aria-controls', 'onClick']);
    expect(props['aria-haspopup']).toBe('listbox');
    expect(props['aria-expanded']).toBe(true);
    expect(props['aria-controls']).toBe('wf-win-listbox');
  });

  it('toggles through a functional update', () => {
    const setOpen = vi.fn();
    pillPopupProps(undefined, false, setOpen).onClick();
    const updater = setOpen.mock.calls[0][0];
    expect(updater(true)).toBe(false);
    expect(updater(false)).toBe(true);
  });
});

describe('fitSignature and fitKeyOf', () => {
  const verdict = {
    tier: 'WORTH_IT', regionName: 'Northumberland', sharingCount: 2, scope: { tierMinutes: 45 },
  };

  it('joins tier, region, scope, pick, thin count, loading and scope flag with tildes', () => {
    const sig = fitSignature({
      activeVerdict: verdict,
      scopeIsArea: true,
      active: { id: 'a', pickKind: 'best' },
      thinCounts: new Map([['a', 6]]),
      loading: false,
    });
    expect(sig).toBe('WORTH_IT~Northumberland +2~within 45m~best~6~false~true');
  });

  it('leaves the verdict slots empty without a verdict', () => {
    expect(fitSignature({
      activeVerdict: null, scopeIsArea: false, active: null, thinCounts: null, loading: true,
    })).toBe('~~~~~true~false');
  });

  it('words an unscoped all-in-scope verdict by the scope flag', () => {
    expect(fitSignature({
      activeVerdict: { tier: 'MAYBE', allInScope: true }, scopeIsArea: true, active: { id: 'a' }, thinCounts: undefined, loading: false,
    })).toBe('MAYBE~everywhere in your area~~~~false~true');
  });

  it('words an all-in-scope verdict shortly when the scope segment is not "My area"', () => {
    expect(fitSignature({
      activeVerdict: { tier: 'MAYBE', allInScope: true }, scopeIsArea: false, active: { id: 'a' }, thinCounts: undefined, loading: false,
    })).toBe('MAYBE~everywhere~~~~false~false');
  });

  it('is null without a better line', () => {
    expect(fitKeyOf({
      betterNext: null, active: { id: 'a' }, controlWidth: 504, fontsReady: true, fitSig: 's',
    })).toBeNull();
  });

  it('joins window, sentence, width, fonts and signature with bars', () => {
    expect(fitKeyOf({
      betterNext: { text: 'Tonight is better' }, active: { id: 'a' }, controlWidth: 504, fontsReady: true, fitSig: 's',
    })).toBe('a|Tonight is better|504|true|s');
  });

  it('writes an unmeasured width and an absent window as they read', () => {
    expect(fitKeyOf({
      betterNext: { text: 'T' }, active: null, controlWidth: null, fontsReady: false, fitSig: 's',
    })).toBe('undefined|T|null|false|s');
  });
});

describe('overflows', () => {
  it('is false for no node', () => {
    expect(overflows(null)).toBe(false);
    expect(overflows(undefined)).toBe(false);
  });

  it('forgives the one pixel of rounding', () => {
    expect(overflows({ scrollWidth: 101, clientWidth: 100 })).toBe(false);
  });

  it('is true beyond it', () => {
    expect(overflows({ scrollWidth: 102, clientWidth: 100 })).toBe(true);
  });

  it('is false for a node that fits', () => {
    expect(overflows({ scrollWidth: 80, clientWidth: 100 })).toBe(false);
  });
});

describe('menuScrollTarget', () => {
  it('scrolls down just far enough, plus the pad, when the row is below the fold', () => {
    expect(menuScrollTarget({
      top: 400, bottom: 440, scrollTop: 0, clientHeight: 420,
    })).toBe(26);
  });

  it('scrolls up to the row, minus the pad, when it is above the fold', () => {
    expect(menuScrollTarget({
      top: 100, bottom: 140, scrollTop: 300, clientHeight: 420,
    })).toBe(94);
  });

  it('never scrolls above zero', () => {
    expect(menuScrollTarget({
      top: 2, bottom: 42, scrollTop: 30, clientHeight: 420,
    })).toBe(0);
  });

  it('leaves the menu alone when the row is in view', () => {
    expect(menuScrollTarget({
      top: 100, bottom: 140, scrollTop: 50, clientHeight: 420,
    })).toBeNull();
  });

  it('leaves it alone when the row ends exactly at the fold and starts exactly at the top', () => {
    expect(menuScrollTarget({
      top: 0, bottom: 420, scrollTop: 0, clientHeight: 420,
    })).toBeNull();
  });
});

describe('menuOpenTarget', () => {
  const at = (over) => menuOpenTarget({
    headingTop: 300, rowBottom: 390, clientHeight: 200, firstGroup: false, ...over,
  });

  it('puts the active row day heading at the top when the row fits under it', () => {
    expect(at({})).toBe(300);
    expect(at({ rowBottom: 500 })).toBe(300);
  });

  it('scrolls just enough more, plus the pad, when a tall day group would leave the row below the fold', () => {
    expect(at({ rowBottom: 501 })).toBe(307);
  });

  it('opens at zero for the first group, keeping what is above the listbox in view', () => {
    expect(at({ headingTop: 80, rowBottom: 180, firstGroup: true })).toBe(0);
    expect(at({ headingTop: 80, rowBottom: 200, firstGroup: true })).toBe(0);
  });

  it('opens the first group on its heading when at zero the row would be out of view', () => {
    expect(at({ headingTop: 80, rowBottom: 201, firstGroup: true })).toBe(80);
  });

  it('opens a tall first group far enough down to show the row', () => {
    expect(at({ headingTop: 80, rowBottom: 400, firstGroup: true })).toBe(206);
  });
});

describe('menuFitMode', () => {
  it('is split when the room holds the head, about three rows (144) and the box padding (8)', () => {
    expect(menuFitMode({ maxHeight: 420, headHeight: 40 })).toBe('split');
    expect(menuFitMode({ maxHeight: 192, headHeight: 40 })).toBe('split');
  });

  it('is short one pixel below that, and for a tall head', () => {
    expect(menuFitMode({ maxHeight: 191, headHeight: 40 })).toBe('short');
    expect(menuFitMode({ maxHeight: 300, headHeight: 160 })).toBe('short');
  });

  it('is split with no head at all while the room is at least the body floor', () => {
    expect(menuFitMode({ maxHeight: 152, headHeight: 0 })).toBe('split');
    expect(menuFitMode({ maxHeight: 100, headHeight: 0 })).toBe('short');
  });

  it('is split where the room cannot be read (no layout reads NaN)', () => {
    expect(menuFitMode({ maxHeight: Number.NaN, headHeight: 0 })).toBe('split');
  });
});

describe('groupByDate and splitDayGroups', () => {
  const d1a = { id: '1', date: '2026-09-01' };
  const d1b = { id: '2', date: '2026-09-01' };
  const d2 = { id: '3', date: '2026-09-02' };

  it('groups consecutive rows by date, in order', () => {
    expect(groupByDate([d1a, d1b, d2])).toEqual([
      { date: '2026-09-01', rows: [d1a, d1b] },
      { date: '2026-09-02', rows: [d2] },
    ]);
  });

  it('starts a new group when a date returns after another', () => {
    expect(groupByDate([d1a, d2, d1b]).map((g) => g.rows.map((r) => r.id))).toEqual([['1'], ['3'], ['2']]);
  });

  it('is empty for no rows', () => {
    expect(groupByDate([])).toEqual([]);
  });

  it('splits past rows from the rest, keeping one date in both', () => {
    const pastToday = { id: 'p', date: '2026-09-02', past: true };
    const split = splitDayGroups([pastToday, d2, { id: 'q', date: '2026-09-03', past: false }, { id: 'r', date: '2026-09-03', past: 1 }]);
    expect(split.earlierGroups).toEqual([{ date: '2026-09-02', rows: [pastToday] }]);
    expect(split.laterGroups.map((g) => [g.date, g.rows.map((r) => r.id)])).toEqual([
      ['2026-09-02', ['3']],
      ['2026-09-03', ['q', 'r']],
    ]);
  });
});

describe('showEarlierGroup and dayHeadingClass', () => {
  it('draws the EARLIER header for a past group, a day to fetch, or an empty-day line', () => {
    expect(showEarlierGroup([{ date: 'x', rows: [] }], false, null)).toBe(true);
    expect(showEarlierGroup([], true, null)).toBe(true);
    expect(showEarlierGroup([], false, 'No stored forecast for Fri 16')).toBe(true);
  });

  it('withholds it with none of the three', () => {
    expect(showEarlierGroup([], false, null)).toBe(false);
    expect(showEarlierGroup([], false, '')).toBe(false);
  });

  it('gives the first future day under an EARLIER group the extra class', () => {
    expect(dayHeadingClass(0, 1)).toBe('wf-win-day wf-win-day-after-earlier');
  });

  it('gives every other day the plain class', () => {
    expect(dayHeadingClass(0, 0)).toBe('wf-win-day');
    expect(dayHeadingClass(1, 2)).toBe('wf-win-day');
  });
});

describe('rowTopicIcons', () => {
  it('gives one glyph per channel, in badge order', () => {
    expect(rowTopicIcons([{ type: 'KING_TIDE' }, { type: 'AURORA' }, { type: 'SPRING_TIDE' }, { type: 'NLC' }, { type: 'SNOW' }]))
      .toEqual(['\u{1F30A}', '\u{1F30C}', '✨', '❄️']);
  });

  it('draws the eclipse and an unknown channel as dots of their own kind', () => {
    expect(rowTopicIcons([{ type: 'ECLIPSE' }, { type: 'WHATEVER' }, { type: undefined }, null])).toEqual(['●', '•']);
  });

  it('is empty for no badges', () => {
    expect(rowTopicIcons(undefined)).toEqual([]);
    expect(rowTopicIcons(null)).toEqual([]);
    expect(rowTopicIcons([])).toEqual([]);
  });
});

describe('topicSlotCount', () => {
  const group = (...rows) => ({ date: '2026-09-02', rows });
  const TIDE_SNOW = [{ type: 'SPRING_TIDE' }, { type: 'SNOW' }];

  it('counts the widest row, with the big-seas wave as one icon', () => {
    expect(topicSlotCount([
      group({ badges: [{ type: 'SNOW' }] }, { badges: TIDE_SNOW, bigSeasAligned: true }),
      group({ badges: TIDE_SNOW }),
    ])).toBe(3);
  });

  it('counts a channel once, however many badges share it', () => {
    expect(topicSlotCount([group({ badges: [{ type: 'KING_TIDE' }, { type: 'SPRING_TIDE' }] })])).toBe(1);
  });

  it('counts the High-water row\'s own wave', () => {
    expect(topicSlotCount([group({ kind: 'hw', badges: [] })])).toBe(1);
  });

  it('ignores a past row, which draws no icons', () => {
    expect(topicSlotCount([group({ past: true, badges: TIDE_SNOW, bigSeasAligned: true })])).toBe(0);
  });

  it('is zero for no rows', () => {
    expect(topicSlotCount([])).toBe(0);
  });
});

describe('drawsBigSeas and scoreCellKind', () => {
  it('draws the bolt for a served alignment or for the High-water row', () => {
    expect(drawsBigSeas({ bigSeasAligned: true, kind: 'solar' })).toBe(true);
    expect(drawsBigSeas({ bigSeasAligned: false, kind: 'hw' })).toBe(true);
  });

  it('withholds it otherwise', () => {
    expect(drawsBigSeas({ bigSeasAligned: false, kind: 'solar' })).toBe(false);
    expect(drawsBigSeas({ kind: 'night' })).toBe(false);
  });

  it('shows the stars for a scored row, whatever else is true', () => {
    expect(scoreCellKind({ scored: true, kind: 'solar' }, true, null)).toBe('scored');
  });

  it('shows the dash for an unscored row on an unshaped body', () => {
    expect(scoreCellKind({ scored: false, kind: 'solar' }, false, { tier: 'MAYBE' })).toBe('unscored');
  });

  it('draws nothing on a shaped body for a solar window that has a verdict', () => {
    expect(scoreCellKind({ scored: false, kind: 'solar' }, true, { tier: 'MAYBE' })).toBe('blank');
  });

  it('keeps the dash on a shaped body for a solar window with no verdict, and for the High-water row', () => {
    expect(scoreCellKind({ scored: false, kind: 'solar' }, true, null)).toBe('unscored');
    expect(scoreCellKind({ scored: false, kind: 'hw' }, true, { tier: 'MAYBE' })).toBe('unscored');
  });
});

describe('noStoredLineOf', () => {
  it('is null without an empty day', () => {
    expect(noStoredLineOf(null)).toBeNull();
    expect(noStoredLineOf(undefined)).toBeNull();
    expect(noStoredLineOf('')).toBeNull();
  });

  it('wraps a day label in the quiet sentence', () => {
    expect(noStoredLineOf('Fri 16')).toBe('No stored forecast for Fri 16');
  });
});

describe('withPropDefaults', () => {
  const required = { events: [], activeIndex: 0, onSelect: () => {} };

  it('fills every absent prop with its default', () => {
    expect(withPropDefaults(required)).toEqual({
      ...required,
      onOpenChange: null,
      verdicts: null,
      scopeIsArea: true,
      onOpenWindowPanel: null,
      pillRef: null,
      pillOverride: null,
      registerStep: null,
      canLoadOlder: false,
      olderDayLabel: null,
      olderDayLoadingLabel: null,
      onLoadOlderDay: null,
      emptyOlderDayLabel: null,
      ratedCounts: null,
      thinCounts: null,
      todayStr: null,
      nightNav: null,
      betterNext: null,
      shaped: false,
      flashKey: 0,
      pulldown: null,
    });
  });

  it('applies a default to an explicit undefined', () => {
    expect(withPropDefaults({ ...required, scopeIsArea: undefined, flashKey: undefined }).scopeIsArea).toBe(true);
    expect(withPropDefaults({ ...required, flashKey: undefined }).flashKey).toBe(0);
  });

  it('keeps a null, a false and a zero the caller passed', () => {
    const out = withPropDefaults({
      ...required, scopeIsArea: null, shaped: true, canLoadOlder: true, flashKey: 3, olderDayLabel: '',
    });
    expect(out.scopeIsArea).toBeNull();
    expect(out.shaped).toBe(true);
    expect(out.canLoadOlder).toBe(true);
    expect(out.flashKey).toBe(3);
    expect(out.olderDayLabel).toBe('');
  });

  it('leaves open undefined so a controlled caller can be told from an uncontrolled one', () => {
    expect(withPropDefaults(required).open).toBeUndefined();
    expect(withPropDefaults({ ...required, open: false }).open).toBe(false);
  });

  it('does not mutate the props it was handed', () => {
    const props = { ...required };
    withPropDefaults(props);
    expect(Object.keys(props)).toEqual(['events', 'activeIndex', 'onSelect']);
  });
});

describe('nightRowWords', () => {
  const row = { date: '2026-09-03', scored: true, verdict: 'WORTH_IT', eventType: 'AURORA' };

  it('says Tonight for today, the layer and the served verdict', () => {
    expect(nightRowWords(row, null, '2026-09-03')).toBe('Tonight · Aurora · Worth it');
  });

  it('says the weekday and date later, with the shower name the server gave', () => {
    const shower = { ...row, eventType: 'ASTRO', nightEvent: { kind: 'METEOR' }, verdict: 'MAYBE' };
    expect(nightRowWords({ ...shower, date: '2026-09-06' }, 'Perseids', '2026-09-03')).toBe('Sun 6 · Perseids · Maybe');
    expect(nightRowWords({ ...shower, date: '2026-09-06' }, null, '2026-09-03')).toBe('Sun 6 · Meteors · Maybe');
  });

  it('says an unscored night is not scored yet, and nothing else about it', () => {
    expect(nightRowWords({ ...row, date: '2026-09-05', eventType: 'ASTRO', scored: false }, null, '2026-09-03'))
      .toBe('Sat 5 · Not scored yet');
  });
});
