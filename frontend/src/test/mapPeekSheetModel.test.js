import { describe, it, expect } from 'vitest';
import {
  applyDefaults, askShown, bestDotHex, buttonsShown, isHighWaterRow, laterCellKind, laterRowView,
  listDoorLabel, loadRowState, noStoredLineFor, pastDayHeading, peekButtonClass, peekSheetDefaults,
  rowDayLabel, sheetClass, showEarlierHeader, splitWindowRows, tideButtonGate, tidePulseClass,
  verdictScopeLines, verdictWord, windowsSectionDefaults,
} from '../components/map/mapPeekSheetModel.js';
import { rampFor } from '../utils/scoreRamp.js';
import { VERDICT_WORDS } from '../utils/verdictWords.js';

describe('peekSheetDefaults / windowsSectionDefaults', () => {
  it('stands each optional sheet prop in as null, false or the off ask mode', () => {
    expect(peekSheetDefaults()).toEqual({
      onPressTide: null, tideVisible: false, tidePulse: false, onTidePulseEnd: null,
      otherWindowContent: null, tideButtonContent: null,
      windowsBody: null, tideBody: null, layersBody: null,
      layersButtonRef: null, windowsButtonRef: null, tideButtonRef: null,
      onTideButtonFocus: null, onTideButtonBlur: null,
      askMode: 'off', askButton: null, ask: null, fallbackFocusRef: null,
    });
  });

  it('stands each optional Windows section prop in as null or false', () => {
    expect(windowsSectionDefaults()).toEqual({
      verdicts: null, activeId: null, onOpenDrilldown: null, listDoor: null,
      canLoadOlder: false, olderDayLabel: null, olderDayLoadingLabel: null, onLoadOlderDay: null,
      emptyOlderDayLabel: null,
      ratedCounts: null, topics: null, auroraDoor: null, shaped: false,
      auroraAlertNight: null, auroraAlertLevel: null,
    });
  });

  it('hands back a fresh object on every call', () => {
    expect(peekSheetDefaults()).not.toBe(peekSheetDefaults());
    expect(windowsSectionDefaults()).not.toBe(windowsSectionDefaults());
  });
});

describe('applyDefaults', () => {
  it('replaces an undefined prop with its default', () => {
    expect(applyDefaults({ askMode: undefined }, { askMode: 'off' })).toEqual({ askMode: 'off' });
  });

  it('replaces a missing prop with its default', () => {
    expect(applyDefaults({}, { askMode: 'off' })).toEqual({ askMode: 'off' });
  });

  it('keeps a null prop as null', () => {
    expect(applyDefaults({ askMode: null }, { askMode: 'off' })).toEqual({ askMode: null });
  });

  it('keeps a falsy value that is not undefined', () => {
    expect(applyDefaults({ n: 0, s: '', f: false }, { n: 5, s: 'x', f: true })).toEqual({ n: 0, s: '', f: false });
  });

  it('keeps props that have no default and does not change its input', () => {
    const props = { section: 'win', askMode: undefined };
    expect(applyDefaults(props, { askMode: 'off' })).toEqual({ section: 'win', askMode: 'off' });
    expect(props).toEqual({ section: 'win', askMode: undefined });
  });
});

describe('ask mode gates', () => {
  it('draws the button row in every mode except minimised', () => {
    expect(['off', 'collapsed', 'expanded', 'section'].map(buttonsShown)).toEqual([true, true, true, true]);
    expect(buttonsShown('minimised')).toBe(false);
  });

  it('draws the Ask button and body in every mode except off', () => {
    expect(['collapsed', 'expanded', 'minimised', 'section'].map(askShown)).toEqual([true, true, true, true]);
    expect(askShown('off')).toBe(false);
  });
});

describe('tideButtonGate', () => {
  const press = () => {};

  it('hands back the handler when the gate is true and a handler exists', () => {
    expect(tideButtonGate(true, press)).toBe(press);
  });

  it('hands back the gate when it is false', () => {
    expect(tideButtonGate(false, press)).toBe(false);
  });

  it('hands back the missing handler when the gate is true and there is none', () => {
    expect(tideButtonGate(true, null)).toBeNull();
  });
});

describe('class names', () => {
  it('adds the open class only when a section is open', () => {
    expect(sheetClass(true)).toBe('wf-map-peek wf-map-peek-open');
    expect(sheetClass(false)).toBe('wf-map-peek');
  });

  it('adds the on class to a button whose section is open', () => {
    expect(peekButtonClass('wf-map-peek-btn', true)).toBe('wf-map-peek-btn wf-map-peek-btn-on');
    expect(peekButtonClass('wf-map-peek-btn', false)).toBe('wf-map-peek-btn');
  });

  it('draws the extra fragment after the on class', () => {
    expect(peekButtonClass('b', true, ' x')).toBe('b wf-map-peek-btn-on x');
    expect(peekButtonClass('b', false, ' x')).toBe('b x');
  });

  it('adds the pulse fragment only while pulsing', () => {
    expect(tidePulseClass(true)).toBe(' wf-map-peek-btn-pulse');
    expect(tidePulseClass(false)).toBe('');
  });
});

describe('row labels', () => {
  it('prefers the day label', () => {
    expect(rowDayLabel({ dayLabel: 'Thu 13', label: 'Tonight' })).toBe('Thu 13');
  });

  it('falls back to the label when the day label is missing', () => {
    expect(rowDayLabel({ label: 'Tonight' })).toBe('Tonight');
    expect(rowDayLabel({ dayLabel: null, label: 'Tonight' })).toBe('Tonight');
  });

  it('keeps an empty day label rather than falling back', () => {
    expect(rowDayLabel({ dayLabel: '', label: 'Tonight' })).toBe('');
  });

  it('names a past day by its first row day label, else its date', () => {
    expect(pastDayHeading({ date: '2026-12-01', rows: [{ dayLabel: 'Tue 1' }, { dayLabel: 'x' }] })).toBe('Tue 1');
    expect(pastDayHeading({ date: '2026-12-01', rows: [{ dayLabel: undefined }] })).toBe('2026-12-01');
  });

  it('recognises only the High-water kind', () => {
    expect(isHighWaterRow({ kind: 'hw' })).toBe(true);
    expect(isHighWaterRow({ kind: 'solar' })).toBe(false);
    expect(isHighWaterRow({})).toBe(false);
  });
});

describe('splitWindowRows', () => {
  it('puts rows flagged past (exactly true) in the earlier group and the rest in the flat list, in order', () => {
    const a = { id: 'a', past: true, date: 'd1' };
    const b = { id: 'b' };
    const c = { id: 'c', past: false };
    const d = { id: 'd', past: 'yes' };
    const result = splitWindowRows([a, b, c, d]);
    expect(result.pastRows).toEqual([a]);
    expect(result.laterRows).toEqual([b, c, d]);
  });

  it('groups consecutive past rows of one date into one day', () => {
    const a = { id: 'a', past: true, date: 'd1' };
    const b = { id: 'b', past: true, date: 'd1' };
    const c = { id: 'c', past: true, date: 'd2' };
    expect(splitWindowRows([a, b, c]).pastDays).toEqual([
      { date: 'd1', rows: [a, b] },
      { date: 'd2', rows: [c] },
    ]);
  });

  it('starts a new day when a date returns after another', () => {
    const rows = [
      { id: 'a', past: true, date: 'd1' }, { id: 'b', past: true, date: 'd2' }, { id: 'c', past: true, date: 'd1' },
    ];
    expect(splitWindowRows(rows).pastDays.map((day) => [day.date, day.rows.map((r) => r.id)]))
      .toEqual([['d1', ['a']], ['d2', ['b']], ['d1', ['c']]]);
  });

  it('returns three empty groups for no rows', () => {
    expect(splitWindowRows([])).toEqual({ pastRows: [], laterRows: [], pastDays: [] });
  });
});

describe('loadRowState', () => {
  const base = {
    canLoadOlder: true, onLoadOlderDay: () => {}, olderDayLabel: 'Thu 13', olderDayLoadingLabel: null,
  };

  it('is loadable when allowed, with a handler and a label', () => {
    expect(loadRowState(base)).toEqual({ loadable: true, loading: false });
  });

  it('is not loadable when not allowed', () => {
    expect(loadRowState({ ...base, canLoadOlder: false }).loadable).toBe(false);
  });

  it('is not loadable without a handler', () => {
    expect(loadRowState({ ...base, onLoadOlderDay: null }).loadable).toBe(false);
  });

  it('is not loadable without a label', () => {
    expect(loadRowState({ ...base, olderDayLabel: '' }).loadable).toBe(false);
  });

  it('is loading while a day label is being fetched', () => {
    expect(loadRowState({ ...base, olderDayLoadingLabel: 'Thu 13' }).loading).toBe(true);
  });

  it('is not loading for an empty loading label', () => {
    expect(loadRowState({ ...base, olderDayLoadingLabel: '' }).loading).toBe(false);
  });
});

describe('earlier header and the no-stored line', () => {
  it('words the no-stored line for a day', () => {
    expect(noStoredLineFor('Fri 16')).toBe('No stored forecast for Fri 16');
  });

  it('has no no-stored line for an empty or missing day', () => {
    expect(noStoredLineFor('')).toBeNull();
    expect(noStoredLineFor(null)).toBeNull();
    expect(noStoredLineFor(undefined)).toBeNull();
  });

  it('shows the header for past rows alone', () => {
    expect(showEarlierHeader(2, false, null)).toBe(true);
  });

  it('shows the header for a Load row alone', () => {
    expect(showEarlierHeader(0, true, null)).toBe(true);
  });

  it('shows the header for a no-stored line alone', () => {
    expect(showEarlierHeader(0, false, 'No stored forecast for Fri 16')).toBe(true);
  });

  it('hides the header when there is nothing earlier', () => {
    expect(showEarlierHeader(0, false, null)).toBe(false);
  });
});

describe('verdictScopeLines', () => {
  it('is null without verdicts', () => {
    expect(verdictScopeLines(null)).toBeNull();
  });

  it('is null when a verdict carries no scope', () => {
    expect(verdictScopeLines(new Map([['a', { tier: 'MAYBE' }]]))).toBeNull();
  });

  it('prints the short form and speaks the long form of the shared drive tier', () => {
    const verdicts = new Map([['a', { tier: 'MAYBE', scope: { tierMinutes: 90 } }]]);
    expect(verdictScopeLines(verdicts)).toEqual({
      printed: 'Verdicts within 1h30',
      spoken: 'Verdicts within 1h 30min',
    });
  });

  it('is null when the scope has no minutes', () => {
    expect(verdictScopeLines(new Map([['a', { tier: 'MAYBE', scope: {} }]]))).toBeNull();
  });
});

describe('laterRowView', () => {
  const verdict = { tier: 'MAYBE' };
  const verdicts = new Map([['s1', verdict], ['n1', { tier: 'WORTH_IT' }]]);

  it('gives a solar row its own verdict', () => {
    expect(laterRowView({ id: 's1', kind: 'solar' }, verdicts)).toEqual({ night: false, verdict });
    expect(laterRowView({ id: 's1', kind: 'solar' }, verdicts).verdict).toBe(verdict);
  });

  it('gives a solar row without a verdict null', () => {
    expect(laterRowView({ id: 'zz', kind: 'solar' }, verdicts)).toEqual({ night: false, verdict: null });
  });

  it('gives a solar row null when there are no verdicts at all', () => {
    expect(laterRowView({ id: 's1', kind: 'solar' }, null)).toEqual({ night: false, verdict: null });
    expect(laterRowView({ id: 's1', kind: 'solar' }, undefined)).toEqual({ night: false, verdict: null });
  });

  it('gives a night row no verdict even where the map holds one', () => {
    expect(laterRowView({ id: 'n1', kind: 'astro' }, verdicts)).toEqual({ night: true, verdict: null });
    expect(laterRowView({ id: 'n1', kind: 'aur' }, verdicts)).toEqual({ night: true, verdict: null });
  });

  it('treats the High-water row as neither night nor solar', () => {
    expect(laterRowView({ id: 'h', kind: 'hw' }, verdicts)).toEqual({ night: false, verdict: null });
  });
});

describe('laterCellKind', () => {
  const scored = { kind: 'astro', scored: true, bestRating: 3 };

  it('is best for a scored night row with a rating', () => {
    expect(laterCellKind(scored, true, null, false)).toBe('best');
    expect(laterCellKind(scored, true, null, true)).toBe('best');
  });

  it('is best for a zero rating, which is a rating', () => {
    expect(laterCellKind({ ...scored, bestRating: 0 }, true, null, false)).toBe('best');
  });

  it('is a dash for a night row that is not scored', () => {
    expect(laterCellKind({ ...scored, scored: false }, true, null, false)).toBe('dash');
  });

  it('is a dash for a scored night row with a null rating', () => {
    expect(laterCellKind({ ...scored, bestRating: null }, true, null, false)).toBe('dash');
  });

  it('draws nothing for an unscored night row in a shaped body', () => {
    expect(laterCellKind({ ...scored, scored: false }, true, null, true)).toBe('none');
  });

  it('is hw for the High-water row', () => {
    expect(laterCellKind({ kind: 'hw' }, false, null, false)).toBe('hw');
  });

  it('is verdict for a solar row with a verdict', () => {
    expect(laterCellKind({ kind: 'solar' }, false, { tier: 'MAYBE' }, false)).toBe('verdict');
  });

  it('is a dash for a solar row without a verdict, shaped or not', () => {
    expect(laterCellKind({ kind: 'solar' }, false, null, false)).toBe('dash');
    expect(laterCellKind({ kind: 'solar' }, false, null, true)).toBe('dash');
  });
});

describe('colours and words', () => {
  it('uses the score ramp for a night row that is not aurora', () => {
    expect(bestDotHex({ kind: 'astro', bestRating: 4 }, rampFor('dark'))).toBe(rampFor('dark').hex(4));
    expect(bestDotHex({ kind: 'astro', bestRating: 4 }, rampFor('dark'))).not.toBe(rampFor('dark').hex(3));
    expect(bestDotHex({ kind: 'astro', bestRating: 1 }, rampFor('dark'))).toBe('#2B3A4B');
  });

  it('uses the aurora ramp for an aurora row', () => {
    expect(bestDotHex({ kind: 'aur', bestRating: 4 }, rampFor('dark'))).toBe('#23E3B2');
    expect(bestDotHex({ kind: 'aur', bestRating: 1 }, rampFor('dark'))).toBe('#3A4670');
  });

  it('words each verdict tier', () => {
    expect(verdictWord('WORTH_IT')).toBe(VERDICT_WORDS.WORTH_IT);
    expect(verdictWord('MAYBE')).toBe(VERDICT_WORDS.MAYBE);
    expect(verdictWord('STAND_DOWN')).toBe(VERDICT_WORDS.STAND_DOWN);
  });

  it('words an unknown or missing tier as the not-scored word', () => {
    expect(verdictWord('NOPE')).toBe('Not scored');
    expect(verdictWord(undefined)).toBe('Not scored');
  });
});

describe('listDoorLabel', () => {
  it('names one spot in the singular', () => {
    expect(listDoorLabel({ count: 1 })).toBe('See all 1 spot');
  });

  it('names several spots in the plural', () => {
    expect(listDoorLabel({ count: 17 })).toBe('See all 17 spots');
  });

  it('offers to open the list when there is no count', () => {
    expect(listDoorLabel({ count: 0 })).toBe('Open the list');
  });
});
