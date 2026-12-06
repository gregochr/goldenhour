import { describe, it, expect } from 'vitest';
import {
  actionRoute,
  dayChipHandoff,
  dayChipHasSub,
  dayChipName,
  dayChipPeak,
  dayChipsLeadId,
  dayChipsLeadText,
  dayChipsNoteText,
  doorKind,
  entryClassName,
  entryPanelId,
  factSeparator,
  hasFactsBlock,
  isTideRunEntry,
  tideDeltaText,
} from '../components/windowComingUpEntryModel.js';

const chip = (over = {}) => ({
  date: '2026-11-08',
  dow: 'Sun',
  day: '8',
  monthWord: null,
  dateLabel: 'Sun 8 Nov',
  today: false,
  gone: false,
  peak: false,
  marks: null,
  shoulder: false,
  live: true,
  ...over,
});

describe('isTideRunEntry', () => {
  it('is true for a spring-tide host', () => {
    expect(isTideRunEntry({ type: 'spring-tide' })).toBe(true);
  });

  it('is true for a king-tide host', () => {
    expect(isTideRunEntry({ type: 'king-tide' })).toBe(true);
  });

  it('is true for a supermoon whose coincidence line names a tide run', () => {
    expect(isTideRunEntry({ type: 'supermoon', coincidence: [{ type: 'x' }, { type: 'king-tide' }] })).toBe(true);
  });

  it('is false for another type with no coincidence', () => {
    expect(isTideRunEntry({ type: 'aurora', coincidence: null })).toBe(false);
  });

  it('is false for another type whose coincidence lines are not tide runs', () => {
    expect(isTideRunEntry({ type: 'supermoon', coincidence: [{ type: 'aurora' }] })).toBe(false);
  });
});

describe('tideDeltaText', () => {
  it('prefixes a plus on a positive delta', () => {
    expect(tideDeltaText({ delta: 1.94 })).toBe('+1.9 m vs avg');
  });

  it('uses a true minus on a negative delta', () => {
    expect(tideDeltaText({ delta: -0.46 })).toBe('−0.5 m vs avg');
  });

  it('has no sign on a zero delta', () => {
    expect(tideDeltaText({ delta: 0 })).toBe('0.0 m vs avg');
  });

  it('is null without a tide', () => {
    expect(tideDeltaText(null)).toBeNull();
  });

  it('is null when the delta is not a number', () => {
    expect(tideDeltaText({ delta: '1.9' })).toBeNull();
  });
});

describe('DOM ids', () => {
  it('builds the panel id from an entry id, replacing every character outside letters, digits, underscore and hyphen', () => {
    expect(entryPanelId('spring-tide:2026-10-09:2026-10-14')).toBe('spring-tide-2026-10-09-2026-10-14-panel');
  });

  it('builds the chip lead id from the same stem', () => {
    expect(dayChipsLeadId('a b:c_d')).toBe('a-b-c_d-days-lead');
  });
});

describe('entryClassName', () => {
  it('is the base alone for a plain entry', () => {
    expect(entryClassName({ isForecast: false, isNew: false }, false)).toBe('wf-cu-ent');
  });

  it('adds forecast, fresh and watched in that order', () => {
    expect(entryClassName({ isForecast: true, isNew: true }, true))
      .toBe('wf-cu-ent wf-cu-ent-fc wf-cu-ent-fresh wf-cu-ent-watched');
  });

  it('adds only the forecast modifier for a forecast entry', () => {
    expect(entryClassName({ isForecast: true, isNew: false }, false)).toBe('wf-cu-ent wf-cu-ent-fc');
  });

  it('adds only the watched modifier for a watched entry', () => {
    expect(entryClassName({ isForecast: false, isNew: false }, true)).toBe('wf-cu-ent wf-cu-ent-watched');
  });

  it('adds only the fresh modifier for a new entry', () => {
    expect(entryClassName({ isForecast: false, isNew: true }, false)).toBe('wf-cu-ent wf-cu-ent-fresh');
  });
});

describe('doorKind', () => {
  it('is chips when the entry carries day chips, ahead of everything else', () => {
    expect(doorKind({ dayChips: [chip()], actionWithheld: true, interactive: true })).toBe('chips');
  });

  it('is withheld when the action is withheld and there are no chips', () => {
    expect(doorKind({ dayChips: null, actionWithheld: true, interactive: true })).toBe('withheld');
  });

  it('is button for an interactive entry', () => {
    expect(doorKind({ dayChips: undefined, actionWithheld: false, interactive: true })).toBe('button');
  });

  it('is static for a non-interactive entry', () => {
    expect(doorKind({ interactive: false })).toBe('static');
  });
});

describe('actionRoute', () => {
  it('routes a plan action to This week with the served date', () => {
    expect(actionRoute({ title: 'T', action: { kind: 'plan', date: '2026-08-16' } }))
      .toEqual({ to: 'plan', date: '2026-08-16' });
  });

  it('routes coastal spots to the map with the seascape filter', () => {
    expect(actionRoute({ title: 'Spring tide run', action: { kind: 'coastal-spots', date: '2026-08-16' } }))
      .toEqual({
        to: 'map',
        handoff: { kind: 'further-ahead', filterAction: 'SEASCAPE', label: 'Spring tide run', date: '2026-08-16' },
      });
  });

  it('routes dark-sky spots to the map with the Bortle toggle', () => {
    expect(actionRoute({ title: 'New moon', action: { kind: 'dark-sky-spots', date: '2026-08-16' } }))
      .toEqual({
        to: 'map',
        handoff: { kind: 'further-ahead', darkSky: true, label: 'New moon', date: '2026-08-16' },
      });
  });

  it('is null for any other kind', () => {
    expect(actionRoute({ title: 'T', action: { kind: 'other', date: '2026-08-16' } })).toBeNull();
  });
});

describe('hasFactsBlock and factSeparator', () => {
  it('draws the block for a tide delta alone', () => {
    expect(hasFactsBlock('+1.9 m vs avg', { facts: [], lightRowsWithheld: false })).toBe(true);
  });

  it('draws the block for served facts alone', () => {
    expect(hasFactsBlock(null, { facts: [{}], lightRowsWithheld: false })).toBe(true);
  });

  it('draws the block for the Lite locked row alone', () => {
    expect(hasFactsBlock(null, { facts: [], lightRowsWithheld: true })).toBe(true);
  });

  it('skips the block when there is nothing to show', () => {
    expect(hasFactsBlock(null, { facts: [], lightRowsWithheld: undefined })).toBe(false);
  });

  it('separates the first fact from a lead delta', () => {
    expect(factSeparator('+1.9 m vs avg', 0)).toBe(' · ');
  });

  it('separates a later fact with no delta', () => {
    expect(factSeparator(null, 1)).toBe(' · ');
  });

  it('puts nothing before the first fact when there is no delta', () => {
    expect(factSeparator(null, 0)).toBeNull();
  });
});

describe('day chip row text', () => {
  it('has no note when every future day is live and there is no shoulder', () => {
    expect(dayChipsNoteText([chip(), chip({ date: 'b' })])).toBe('');
  });

  it('notes a dimmed future day', () => {
    expect(dayChipsNoteText([chip({ live: false })])).toBe('dimmed · no forecast yet');
  });

  it('does not note a day that has gone, even though it is dimmed', () => {
    expect(dayChipsNoteText([chip({ gone: true, live: false })])).toBe('');
  });

  it('notes a shoulder', () => {
    expect(dayChipsNoteText([chip({ shoulder: true })])).toBe('outlined · just short of spring');
  });

  it('joins both notes with an em dash, dimmed first', () => {
    expect(dayChipsNoteText([chip({ live: false }), chip({ shoulder: true })]))
      .toBe('dimmed · no forecast yet — outlined · just short of spring');
  });

  it('does not mutate the chips it reads', () => {
    const chips = [chip({ gone: true }), chip({ live: false })];
    const before = JSON.stringify(chips);
    dayChipsNoteText(chips);
    expect(JSON.stringify(chips)).toBe(before);
  });

  it('leads with the bare door name for a one-day entry', () => {
    expect(dayChipsLeadText('Coastal spots', 1)).toBe('Coastal spots');
  });

  it('leads with "by day" for a longer entry', () => {
    expect(dayChipsLeadText('Coastal spots', 2)).toBe('Coastal spots by day');
  });
});

describe('dayChipHandoff', () => {
  const entry = (kind) => ({ title: 'Spring tide run', action: { kind } });

  it('sends the seascape filter for coastal spots', () => {
    expect(dayChipHandoff(entry('coastal-spots'), chip())).toEqual({
      kind: 'further-ahead',
      filterAction: 'SEASCAPE',
      darkSky: false,
      label: 'Spring tide run · Sun 8 Nov',
      date: '2026-11-08',
    });
  });

  it('sends the Bortle toggle for dark-sky spots', () => {
    expect(dayChipHandoff(entry('dark-sky-spots'), chip())).toEqual({
      kind: 'further-ahead',
      filterAction: null,
      darkSky: true,
      label: 'Spring tide run · Sun 8 Nov',
      date: '2026-11-08',
    });
  });

  it('sends neither filter for a plan entry', () => {
    expect(dayChipHandoff(entry('plan'), chip())).toEqual({
      kind: 'further-ahead',
      filterAction: null,
      darkSky: false,
      label: 'Spring tide run · Sun 8 Nov',
      date: '2026-11-08',
    });
  });

  it('names a shoulder day in the label', () => {
    expect(dayChipHandoff(entry('plan'), chip({ shoulder: true })).label)
      .toBe('Spring tide run · Sun 8 Nov · just short of spring');
  });
});

describe('dayChipName', () => {
  it('names a live chip with the door noun and its date', () => {
    expect(dayChipName(chip(), 'coastal spots')).toBe('Show coastal spots for Sun 8 Nov');
  });

  it('says Today in place of the weekday on today\'s chip', () => {
    expect(dayChipName(chip({ today: true, dateLabel: 'Sat 7 Nov' }), 'sky')).toBe('Show sky for Today 7 Nov');
  });

  it('names an unmerged peak chip with ", peak day" after the date', () => {
    expect(dayChipName(chip({ peak: true, monthWord: 'Nov' }), 'sky')).toBe('Show sky for Sun 8 Nov, peak day');
  });

  it('moves the month after the peak when the chip draws no month word', () => {
    expect(dayChipName(chip({ peak: true, monthWord: null }), 'sky')).toBe('Show sky for Sun 8, peak day, Nov');
  });

  it('names each merged mark in order, with peak last as ", peak day"', () => {
    const marks = [{ label: 'full moon', family: 'lunar' }, { label: 'peak', family: 'lunar' }];
    expect(dayChipName(chip({ marks, monthWord: 'Nov' }), 'sky'))
      .toBe('Show sky for Sun 8 Nov, full moon, peak day');
  });

  it('keeps "peak" as a plain mark when it is not last', () => {
    const marks = [{ label: 'peak', family: 'lunar' }, { label: 'full moon', family: 'lunar' }];
    expect(dayChipName(chip({ marks, monthWord: 'Nov' }), 'sky'))
      .toBe('Show sky for Sun 8 Nov, peak, full moon');
  });

  it('adds the near-miss words to a shoulder', () => {
    expect(dayChipName(chip({ shoulder: true }), 'sky')).toBe('Show sky for Sun 8 Nov, just short of spring size');
  });

  it('says gone for a day that has gone', () => {
    expect(dayChipName(chip({ gone: true, live: false }), 'sky')).toBe('Sun 8 Nov — gone');
  });

  it('says no forecast yet for a dimmed future day', () => {
    expect(dayChipName(chip({ live: false }), 'sky')).toBe('Sun 8 Nov — no forecast yet');
  });
});

describe('dayChipPeak and dayChipHasSub', () => {
  it('reads the served peak flag for an unmerged chip and builds the third line from it', () => {
    expect(dayChipPeak(chip({ peak: true, monthWord: 'Nov' })))
      .toEqual({ peakMark: null, isPeak: true, third: 'Nov · peak' });
  });

  it('has an empty third line on an unmerged chip with neither month nor peak', () => {
    expect(dayChipPeak(chip())).toEqual({ peakMark: null, isPeak: false, third: '' });
  });

  it('finds the peak mark and its family on a merged chip, with no third line', () => {
    const peakMark = { label: 'peak', family: 'lunar' };
    expect(dayChipPeak(chip({ marks: [{ label: 'new', family: 'x' }, peakMark], peak: false })))
      .toEqual({ peakMark, isPeak: true, third: null });
  });

  it('is not a peak on a merged chip without a peak mark, whatever the unmerged flag says', () => {
    expect(dayChipPeak(chip({ marks: [{ label: 'new', family: 'x' }], peak: true })))
      .toEqual({ peakMark: undefined, isPeak: false, third: null });
  });

  it('draws the third line on an unmerged chip only when it has text', () => {
    expect(dayChipHasSub(chip(), 'Nov')).toBe(true);
    expect(dayChipHasSub(chip(), '')).toBe(false);
  });

  it('draws the third line on a merged chip with a month word', () => {
    expect(dayChipHasSub(chip({ marks: [], monthWord: 'Nov' }), null)).toBe(true);
  });

  it('draws the third line on a merged chip with marks and no month word', () => {
    expect(dayChipHasSub(chip({ marks: [{ label: 'x', family: 'y' }], monthWord: null }), null)).toBe(true);
  });

  it('draws no third line on a merged chip with neither marks nor month word', () => {
    expect(dayChipHasSub(chip({ marks: [], monthWord: null }), null)).toBe(false);
  });
});
