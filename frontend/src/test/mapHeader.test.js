import { describe, it, expect } from 'vitest';
import { buildHeaderFacts } from '../utils/mapHeader.js';
import { EVENT_KIND } from '../utils/mapEvents.js';
import { bestReachLine } from '../utils/bestReachLine.js';

const DATE = '2026-01-15';
const SUNSET = {
  kind: EVENT_KIND.SOLAR, date: DATE, eventType: 'SUNSET', label: 'Tonight sunset',
};
const SCORE = {
  goldenHourStart: `${DATE}T15:00:00`,
  goldenHourEnd: `${DATE}T16:00:00`,
  blueHourStart: `${DATE}T16:30:00`,
  blueHourEnd: `${DATE}T17:00:00`,
};
const indexFor = (id) => ({ byId: new Map([[`${id}|${DATE}|SUNSET`, SCORE]]), byName: new Map() });
const BEST = { locationId: 2, locationName: 'Alnwick', rating: 4 };
const CARD = { verdictLabel: 'Worth it', confidence: 'high', bestReach: BEST };

const facts = (over = {}) => buildHeaderFacts({
  activeMapEvent: SUNSET,
  headerCard: CARD,
  mapTodayStr: DATE,
  selectedLoc: null,
  scoreIndex: indexFor(2),
  ...over,
});

describe('the header title', () => {
  it('names the event on screen', () => {
    expect(facts().headerTitle).toBe('Tonight sunset');
  });

  it('dates a title that says a day word', () => {
    expect(facts().headerTitleDate).toBe('Thu 15');
  });

  it('carries the card verdict', () => {
    expect([facts().headerVerdict, facts().headerConfidence]).toEqual(['Worth it', 'high']);
  });

  it('is empty with no event', () => {
    const got = facts({ activeMapEvent: null, headerCard: null });
    expect([got.headerTitle, got.headerVerdict, got.headerConfidence]).toEqual([null, null, null]);
  });
});

describe('the header light', () => {
  it("reads the best place's row with no place selected", () => {
    expect(facts().headerLightNow.map((w) => w.label)).toEqual(['golden', 'blue']);
  });

  it('names the place it reads', () => {
    expect(facts().headerLightPlace).toBe('Alnwick');
  });

  it('prefers the selected place', () => {
    const got = facts({ selectedLoc: { id: 7, name: 'Kelso' }, scoreIndex: indexFor(7) });
    expect(got.headerLightPlace).toBe('Kelso');
  });

  it('is absent for a night', () => {
    // The night has a row of its own, so only its kind can withhold the light.
    const scoreIndex = { byId: new Map([[`2|${DATE}|ASTRO`, SCORE]]), byName: new Map() };
    const got = facts({ activeMapEvent: { ...SUNSET, kind: EVENT_KIND.ASTRO, eventType: 'ASTRO' }, scoreIndex });
    expect([got.headerLightNow, got.headerLightPlace]).toEqual([null, null]);
  });

  it('is absent with no place to read', () => {
    expect(facts({ headerCard: null }).headerLightNow).toBeNull();
  });

  it('is absent for a place with no score row', () => {
    expect(facts({ scoreIndex: indexFor(99) }).headerLightNow).toBeNull();
  });

  it('keys on the words of both windows', () => {
    const [first, second] = facts().headerLightNow;
    expect(facts().headerLightKey).toBe(`golden|${first.range}|blue|${second.range}`);
  });

  it.each([
    ['the selected best place by id', { id: 2, name: 'Elsewhere' }, BEST, true],
    ['another place by id', { id: 7, name: 'Alnwick' }, BEST, false],
    ['the selected best place by name', { id: 2, name: 'Alnwick' }, { locationName: 'Alnwick' }, true],
    ['another place by name', { id: 2, name: 'Kelso' }, { locationName: 'Alnwick' }, false],
  ])('knows %s', (label, selectedLoc, bestReach, expected) => {
    const got = facts({ selectedLoc, headerCard: { ...CARD, bestReach }, scoreIndex: indexFor(selectedLoc.id) });
    expect(got.headerLightAtBest).toBe(expected);
  });

  it('is never called the best with no place selected', () => {
    expect(facts().headerLightAtBest).toBe(false);
  });
});

describe('the header best fact', () => {
  it("is the card's own Best line, with no word where the place's matches the window's", () => {
    const got = facts();
    expect([got.bestText, got.bestSpoken]).toEqual(['best: Alnwick', 'best: Alnwick']);
  });

  it.each([
    ['names a Standout', 5, 'Worth it', 'best: Alnwick (Standout)', 'best: Alnwick, Worth it, Standout'],
    ['says a word the window does not wear', 4, 'Maybe', 'best: Alnwick (Worth it)', 'best: Alnwick, Worth it'],
  ])('%s, after the name', (_label, rating, verdictLabel, line, spoken) => {
    const got = facts({ headerCard: { ...CARD, verdictLabel, bestReach: { ...BEST, rating } } });
    expect([got.bestText, got.bestSpoken]).toEqual([line, spoken]);
  });

  it('keeps the rest of the spoken line after the head', () => {
    const got = facts({
      headerCard: { ...CARD, bestReach: { ...BEST, rating: 5, regionName: 'Northumberland', driveMinutes: 45 } },
    });
    expect(got.bestSpoken).toBe('best: Alnwick, Worth it, Standout, Northumberland, 45 min');
  });

  it('keeps the stars on a past window', () => {
    const got = facts({ activeMapEvent: { ...SUNSET, past: true } });
    expect([got.bestText, got.bestSpoken]).toEqual(['best 4★ Alnwick', 'best Alnwick, 4 stars']);
  });

  it('says why no place is named', () => {
    const got = facts({ headerCard: { verdictLabel: 'Worth it', bestReachWithheld: true, reachMeasured: false } });
    expect(got.bestText).toBe('best: no clear pick');
  });

  it('is nothing for a card with no best place', () => {
    expect(facts({ headerCard: { verdictLabel: 'Poor' } }).bestText).toBeNull();
  });

  it('is marked withheld where the guard kept a pick back', () => {
    const got = facts({ headerCard: { bestReachWithheld: true } });
    expect([got.bestWithheld, got.bestText]).toEqual([true, `best: ${bestReachLine({ bestReachWithheld: true }).value}`]);
  });

  it.each([
    ['a measured drive with a tier', { reachMeasured: true, reachLimitMinutes: 45 }, '45 min'],
    ['an unmeasured drive', { reachMeasured: false, reachLimitMinutes: 45 }, null],
    ['no tier', { reachMeasured: true, reachLimitMinutes: null }, null],
  ])('states the reach for %s', (label, over, expected) => {
    expect(facts({ headerCard: { ...CARD, ...over } }).bestWithin).toBe(expected);
  });
});
