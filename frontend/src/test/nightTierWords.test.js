import { describe, it, expect } from 'vitest';
import { nightPillName, nightRowWords } from '../components/map/windowControlModel.js';
import { buildHeaderFacts } from '../utils/mapHeader.js';
import { nightLabel } from '../utils/mapEvents.js';
import { auroraBlock, darkSkyBlock, night } from './nightFixtures.js';

const DATE = '2026-12-31';
const row = (over = {}) => ({
  kind: 'astro', date: DATE, label: 'Tonight', dayLabel: 'Tonight', eventType: 'ASTRO', scored: true, bestRating: null, ...over,
});

describe('a night\'s spoken and listed words', () => {
  it('never calls a scored night with no best "not scored"', () => {
    expect(nightPillName(row(), false)).not.toMatch(/not scored/);
    expect(nightPillName(row({ scored: false }), false)).toMatch(/not scored yet/);
  });

  it('says an unrated aurora layer is not rated yet', () => {
    const aurora = row({ kind: 'aur', eventType: 'AURORA', scored: false });
    expect(nightPillName(aurora, false)).toMatch(/not rated yet/);
    expect(nightRowWords(aurora, null, DATE)).toBe('Tonight · Aurora · Not rated yet');
  });
});

describe('the header of a night', () => {
  const facts = (activeRow, tierId) => buildHeaderFacts({
    activeMapEvent: activeRow, headerCard: null, mapTodayStr: DATE, selectedLoc: null, scoreIndex: null, tierId,
  });

  it('carries the drive scope only where the tier\'s entry was read', () => {
    const darkSky = { ...darkSkyBlock(), byTier: { 45: { verdict: 'MAYBE', best: { locationId: 1, name: 'Near', rating: 3 } } } };
    const served = { ...row(), night: night(DATE, { darkSky }) };
    expect(facts(served, '45').bestWithin).toBe('45 min');
    expect(facts(served, 'any').bestWithin).toBeNull();
  });

  it('makes no claim about places while the aurora is not rated', () => {
    const served = {
      ...row({ kind: 'aur', eventType: 'AURORA', scored: false }),
      night: night(DATE, { aurora: { ...auroraBlock(), scored: false } }),
    };
    expect(facts(served, 'any')).toMatchObject({ headerVerdict: 'Not rated yet', bestText: null, bestWithheld: false });
  });
});

describe('the title of a night past tomorrow', () => {
  it.each([
    ['2027-01-03', 'Sunday night', 'Sun 3'],
    ['2027-01-01', 'Tomorrow night', 'Fri 1'],
    ['2026-12-31', 'Tonight', 'Thu 31'],
    ['2026-12-30', 'Wednesday night', 'Wed 30'],
  ])('names %s "%s" with its date beside it', (date, title, beside) => {
    const label = nightLabel(date, DATE);
    expect(label).toBe(title);
    const facts = buildHeaderFacts({
      activeMapEvent: row({ date, label }), headerCard: null, mapTodayStr: DATE, selectedLoc: null, scoreIndex: null,
    });
    expect(facts.headerTitle).toBe(title);
    expect(facts.headerTitleDate).toBe(beside);
  });
});
