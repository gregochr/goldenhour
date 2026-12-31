import { describe, it, expect } from 'vitest';
import {
  findWindowRow, interestedNights, layerFor, mergeSequences, nightRevision, nightRows, nightSegment, scoredNightDates,
  servedRunningNight, sunRows, switchTarget,
} from '../utils/mapSequences.js';
import { readInterests, hasNightInterest } from '../utils/nightInterests.js';
import { resolveRunningNight } from '../utils/mapDates.js';
import { auroraBlock, darkSkyBlock, night } from './nightFixtures.js';

const TODAY = '2026-12-31';
const METEOR = { kind: 'METEOR', label: 'Meteors', topicId: null };
const NIGHTS = [
  night('2026-12-31', { aurora: auroraBlock() }),
  night('2027-01-01'),
  night('2027-01-02', { nightEvent: METEOR }),
  night('2027-01-03', { darkSky: darkSkyBlock({ scored: false }) }),
];
const ENV = { todayStr: TODAY, forecastDates: [TODAY, '2027-01-01'], formatTimeUk: (v) => v.slice(11, 16) };
const solar = (date, eventType) => ({
  id: `solar:${date}:${eventType}`, kind: 'solar', eventType, date,
});

describe('nightRows', () => {
  const rows = nightRows({ nights: NIGHTS, ...ENV });

  it('makes one row per served night, id night:<date>, carrying the served verdict and best', () => {
    expect(rows.map((r) => r.id)).toEqual(['night:2026-12-31', 'night:2027-01-01', 'night:2027-01-02', 'night:2027-01-03']);
    expect(rows[1]).toMatchObject({
      kind: 'astro', eventType: 'ASTRO', verdict: 'MAYBE', bestRating: 3, scored: true, label: 'Tomorrow night', time: '18:00',
    });
    expect(rows[1].best).toEqual({ locationId: 1, name: 'Kielder', rating: 3 });
    expect(rows[1].inForecastDomain).toBe(true);
    expect(rows[2].inForecastDomain).toBe(false);
  });

  it('opens a night with aurora on the aurora layer unless Dark sky was chosen', () => {
    expect(rows[0]).toMatchObject({ kind: 'aur', eventType: 'AURORA', bestRating: 4, verdict: 'WORTH_IT' });
    const chosen = nightRows({ nights: NIGHTS, layerByDate: { [TODAY]: 'ASTRO' }, ...ENV });
    expect(chosen[0]).toMatchObject({ kind: 'astro', eventType: 'ASTRO', bestRating: 3 });
  });

  it('gives an unscored night no rating and no verdict', () => {
    expect(rows[3]).toMatchObject({ scored: false, bestRating: null, verdict: null });
  });

  it('falls back to dark sky when aurora was asked for and there is none', () => {
    expect(layerFor(NIGHTS[1], 'AURORA')).toBe('ASTRO');
    expect(layerFor(NIGHTS[0], 'AURORA')).toBe('AURORA');
    expect(findWindowRow(rows, 'AURORA', '2027-01-01', ENV)).toMatchObject({ eventType: 'ASTRO', date: '2027-01-01' });
  });

  it('matches a night by date whatever layer is asked for, and rebuilds it under that layer', () => {
    expect(findWindowRow(rows, 'ASTRO', TODAY, ENV)).toMatchObject({ kind: 'astro', bestRating: 3 });
    expect(findWindowRow(rows, 'ASTRO', '2027-02-01', ENV)).toBeNull();
    expect(findWindowRow([solar(TODAY, 'SUNSET')], 'SUNSET', TODAY, ENV)).toMatchObject({ kind: 'solar' });
  });
});

describe('interests', () => {
  it('reads an absent answer as events on, dark sky off', () => {
    expect(readInterests(undefined)).toEqual({ nightSkyEvents: true, darkSkyNights: false });
    expect(hasNightInterest({ nightSkyEvents: false, darkSkyNights: false })).toBe(false);
  });

  it('offers every night to a dark-sky reader, event nights to an events reader, none to neither', () => {
    expect(interestedNights(NIGHTS, { darkSkyNights: true })).toHaveLength(4);
    expect(interestedNights(NIGHTS, null).map((n) => n.date)).toEqual(['2026-12-31', '2027-01-02']);
    expect(interestedNights(NIGHTS, { nightSkyEvents: false, darkSkyNights: false })).toEqual([]);
  });
});

describe('sequences', () => {
  const sun = [solar(TODAY, 'SUNRISE'), solar(TODAY, 'SUNSET'), solar('2027-01-01', 'SUNRISE'), solar('2027-01-01', 'SUNSET')];
  const nights = nightRows({ nights: NIGHTS, ...ENV });

  it('keeps night rows out of the Sun rows, whatever is mixed in', () => {
    expect(sunRows(mergeSequences(sun, nights))).toEqual(sun);
  });

  it('interleaves each date\'s night after its sunset', () => {
    expect(mergeSequences(sun, nights).map((r) => r.id).slice(0, 4)).toEqual([
      `solar:${TODAY}:SUNRISE`, `solar:${TODAY}:SUNSET`, `night:${TODAY}`, 'solar:2027-01-01:SUNRISE',
    ]);
    expect(mergeSequences(sun, [])).toBe(sun);
  });

  it('switches to the night of the date shown, and back to the sun window left if the date has not moved', () => {
    expect(switchTarget({ mode: 'night', date: '2027-01-01', sun, nights }).id).toBe('night:2027-01-01');
    expect(switchTarget({ mode: 'night', date: '2027-05-01', sun, nights }).id).toBe('night:2027-01-03');
    expect(switchTarget({ mode: 'sun', date: TODAY, lastSunRow: sun[0], sun, nights }).id).toBe(sun[0].id);
    expect(switchTarget({ mode: 'sun', date: '2027-01-01', lastSunRow: sun[0], sun, nights }).id)
      .toBe('solar:2027-01-01:SUNSET');
    expect(switchTarget({ mode: 'sun', date: '2027-02-01', sun, nights }).id).toBe('solar:2027-01-01:SUNSET');
    expect(switchTarget({ mode: 'night', date: TODAY, sun, nights: [] })).toBeNull();
  });

  it('names the night segment by the served event of the date shown', () => {
    expect(nightSegment(NIGHTS, TODAY, TODAY)).toEqual({ label: 'Night · Aurora', name: 'Night, aurora forecast tonight', kind: 'AURORA' });
    expect(nightSegment(NIGHTS, '2027-01-02', TODAY).label).toBe('Night · Meteors');
    expect(nightSegment(NIGHTS, '2027-01-01', TODAY)).toEqual({ label: 'Night', name: 'Night', kind: null });
  });

  it.each([
    ['2027-01-01', 'Night, meteors forecast tomorrow night'],
    ['2027-01-03', 'Night, meteors forecast on Sunday night'],
    ['2026-12-30', 'Night, meteors forecast on Wednesday night'],
  ])('speaks the night of %s as a phrase', (date, name) => {
    expect(nightSegment([{ date, nightEvent: { kind: 'METEOR' } }], date, TODAY).name).toBe(name);
  });

  it('moves a night\'s revision with its entry or the briefing build', () => {
    expect(nightRevision(NIGHTS[0], 'a')).not.toBe(nightRevision(NIGHTS[0], 'b'));
    expect(nightRevision(NIGHTS[0], 'a')).toBe(nightRevision({ ...NIGHTS[0] }, 'a'));
    expect(scoredNightDates(NIGHTS, 'ASTRO')).toEqual(['2026-12-31', '2027-01-01', '2027-01-02']);
    expect(scoredNightDates(NIGHTS, 'AURORA')).toEqual([TODAY]);
  });
});

describe('the running night', () => {
  const data = { nights: [{ date: '2026-12-31' }], currentNightEndsAt: '2027-01-01T07:10:00Z' };

  it('is the first served night until its end, for every role (no aurora status)', () => {
    const served = servedRunningNight(data);
    expect(resolveRunningNight(served, null, new Date('2027-01-01T02:00:00Z'))).toBe('2026-12-31');
    expect(resolveRunningNight(served, null, new Date('2027-01-01T07:30:00Z'))).toBe('2027-01-01');
  });

  it('asks the aurora status until the nights answer', () => {
    expect(resolveRunningNight(servedRunningNight(null), null, new Date('2027-01-01T02:00:00Z'))).toBe('2027-01-01');
  });
});

describe('a served block\'s scored flag', () => {
  it('stands on its own, with or without a best place', () => {
    const [row] = nightRows({
      nights: [night('2027-01-02', { darkSky: { ...darkSkyBlock(), best: null } })],
      layerByDate: {}, todayStr: '2026-12-31', forecastDates: new Set(), formatTimeUk: () => '21:00',
    });
    expect(row).toMatchObject({ scored: true, bestRating: null });
  });
});

describe('a night\'s revision', () => {
  const base = night('2027-01-02', { darkSky: { scored: true, order: [2, 1], best: null, byTier: {} } });
  const darkSky = (over) => ({ ...base, darkSky: { ...base.darkSky, ...over } });

  it('ignores the reader\'s own figures and the order of the ids', () => {
    expect(nightRevision(darkSky({ best: { rating: 5 }, verdict: 'MAYBE', byTier: { 45: 1 }, order: [1, 2] })))
      .toBe(nightRevision(base));
  });

  it('moves with the scored places and the stamp', () => {
    expect(nightRevision(darkSky({ order: [1, 2, 3] }))).not.toBe(nightRevision(base));
    expect(nightRevision(base, 'later')).not.toBe(nightRevision(base));
  });
});
