import { describe, it, expect } from 'vitest';
import {
  addedWords, headlineFor, placesWords, planButtonWords, planEventName, planTitle, stripLines,
} from '../utils/tripPlanWords.js';
import { changeLines } from '../utils/tripPlanPageWords.js';

const NOW = new Date('2026-05-10T05:00:00Z');
const TODAY = '2026-05-09';

/** One served place: fresh, rated, unchanged unless told otherwise. */
function place(locationId, name, stars, over = {}) {
  return {
    locationId,
    name,
    state: 'RATED',
    stars,
    tooChangeable: false,
    before: stars == null ? null : { state: 'RATED', stars },
    reason: null,
    latestAt: '2026-05-10T03:30:00Z',
    fresh: true,
    history: { points: [] },
    ...over,
  };
}

function update(places, over = {}) {
  return {
    date: '2026-05-10',
    type: 'SUNRISE',
    baselineAt: '2026-05-09T20:00:00Z',
    baselinePassed: true,
    latestForecastAt: '2026-05-10T03:30:00Z',
    places,
    best: places.length ? [places[0].locationId] : [],
    bestBefore: places.length ? [places[0].locationId] : [],
    ...over,
  };
}

const headline = (u, opened = true) => headlineFor({ update: u, opened, now: NOW });

describe('names', () => {
  it('names the event, counts places and words the toast', () => {
    expect(planEventName({ date: '2026-05-10', type: 'SUNRISE' }, TODAY)).toBe('Tomorrow sunrise');
    expect(placesWords(1)).toBe('1 place');
    expect(placesWords(3)).toBe('3 places');
    expect(addedWords(true, '2026-05-10', 'SUNSET', TODAY)).toBe("Added to your plan for tomorrow's sunset.");
    expect(addedWords(false, '2026-05-10', 'SUNSET', TODAY)).toBe("Removed from your plan for tomorrow's sunset.");
  });

  it('takes the possessive only for today and tomorrow', () => {
    expect(planTitle({ date: '2026-05-09', type: 'SUNSET' }, TODAY)).toBe("Today's sunset plan");
    expect(planTitle({ date: '2026-05-12', type: 'SUNRISE' }, TODAY)).toBe('Tue 12 sunrise plan');
    expect(addedWords(true, '2026-05-12', 'SUNRISE', TODAY)).toBe('Added to your plan for Tue 12 sunrise.');
  });

  it('starts the button name with the visible word', () => {
    expect(planButtonWords(false, 'Sample Tor', '2026-05-10', 'SUNRISE', TODAY))
      .toStrictEqual({ visible: 'Plan', name: 'Plan Sample Tor for tomorrow\'s sunrise' });
    expect(planButtonWords(true, 'Sample Tor', '2026-05-10', 'SUNRISE', TODAY))
      .toStrictEqual({ visible: 'Planned', name: "Planned: Sample Tor for tomorrow's sunrise. Remove from the plan." });
  });
});

describe('headlineFor, several places', () => {
  const a = () => place(1, 'Sample Tor', 4);
  const b = () => place(2, 'Invented Pool', 3);

  it('says the best so far before the opening time', () => {
    expect(headline(update([a(), b()]), false))
      .toStrictEqual({ headline: 'Sample Tor looks best so far, 4★.', sub: null, bestId: null });
  });

  it('says no change overnight when every place is fresh and reads the same', () => {
    expect(headline(update([a(), b()])))
      .toStrictEqual({ headline: 'No change in ratings overnight.', sub: 'Sample Tor still looks best, 4★.',
      strip: 'No change in ratings overnight. Sample Tor still looks best, 4★.', bestId: 1 });
  });

  it('says since this morning for a sunset', () => {
    expect(headline(update([a(), b()], { type: 'SUNSET' })).headline).toBe('No change in ratings since this morning.');
  });

  it('says still or now looks best by whether it led before', () => {
    const moved = place(2, 'Invented Pool', 3, { before: { state: 'RATED', stars: 2 } });
    expect(headline(update([a(), moved])).headline).toBe('Sample Tor still looks best, 4★.');
    expect(headline(update([a(), moved], { bestBefore: [2] })).headline).toBe('Sample Tor now looks best, 4★.');
  });

  it('says looks best when there is nothing to compare with', () => {
    const none = place(1, 'Sample Tor', 4, { before: null });
    expect(headline(update([none, b()], { bestBefore: [] })).headline).toBe('Sample Tor looks best, 4★.');
  });

  it('names the last forecast when no place has a newer one', () => {
    const stale = [place(1, 'Sample Tor', 4, { fresh: false }), place(2, 'Invented Pool', 3, { fresh: false })];
    expect(headline(update(stale))).toStrictEqual({
      headline: 'No new forecast since 04:30.', sub: 'Sample Tor looked best then, 4★.', bestId: 1,
    });
  });

  it('counts a pair as neither', () => {
    const unrated = (id) => place(id, 'x', null, { state: 'NOT_RATED', before: null });
    expect(headline(update([unrated(1), unrated(2)], { best: [] })).headline).toBe('Neither place has a rating.');
    expect(headline(update([place(1, 'A', 2), place(2, 'B', 2)], { best: [1, 2] })).sub)
      .toBe('A and B are highest rated, at 2★.');
  });

  it('leads every row with the last forecast time when no place is fresh', () => {
    const stale = (id, name, stars, over = {}) => place(id, name, stars, { fresh: false, ...over });
    expect(headline(update([stale(1, 'A', 4), stale(2, 'B', 4)], { best: [1, 2] })))
      .toStrictEqual({ headline: 'No new forecast since 04:30.', sub: 'A and B both look best, at 4★.', bestId: null });
    expect(headline(update([stale(1, 'A', 2), stale(2, 'B', 1)])).sub)
      .toBe('Neither place looks promising. A is highest rated, at 2★.');
    const unrated = (id) => stale(id, 'x', null, { state: 'NOT_RATED', before: null });
    expect(headline(update([unrated(1), unrated(2)], { best: [] })))
      .toStrictEqual({ headline: 'No new forecast since 04:30.', sub: 'Neither place has a rating.', bestId: null });
  });

  it('gives no best for a tie, all poor or none rated', () => {
    expect(headline(update([a(), place(2, 'Invented Pool', 4)], { best: [1, 2] })))
      .toStrictEqual({ headline: 'Sample Tor and Invented Pool both look best, at 4★.', sub: null, bestId: null });
    expect(headline(update([a(), place(2, 'Invented Pool', 4), place(3, 'Made Up Point', 4)], { best: [1, 2, 3] })).headline)
      .toBe('Three places look best, at 4★.');
    expect(headline(update([place(1, 'Sample Tor', 2), place(2, 'Invented Pool', 1)])))
      .toStrictEqual({
        headline: 'Neither place looks promising.', sub: 'Sample Tor is highest rated, at 2★.', bestId: null,
      });
    const unrated = (id) => place(id, 'x', null, { state: 'NOT_RATED', before: null });
    expect(headline(update([unrated(1), unrated(2), unrated(3)], { best: [] })).headline)
      .toBe('None of your three has a rating.');
  });
});

describe('headlineFor, one place', () => {
  const one = (p, over) => headline(update([p], over));

  it('is its own line, with the move or no change', () => {
    expect(one(place(1, 'Sample Tor', 4)))
      .toStrictEqual({ headline: 'Sample Tor: still 4★. No change in rating overnight.', sub: null, bestId: 1 });
    expect(one(place(1, 'Sample Tor', 4), { type: 'SUNSET' }).headline)
      .toBe('Sample Tor: still 4★. No change in rating since this morning.');
    expect(one(place(1, 'Sample Tor', 4, { before: { state: 'RATED', stars: 3 } })).headline)
      .toBe('Sample Tor: 4★, previously 3★.');
    expect(one(place(1, 'Sample Tor', 2, { before: { state: 'RATED', stars: 3 } })))
      .toStrictEqual({ headline: 'Sample Tor: 2★, previously 3★.', sub: null, bestId: null });
  });

  it('compares nothing and offers no drive before the opening time', () => {
    const early = (p) => headline(update([p]), false);
    expect(early(place(1, 'Sample Tor', 4))).toStrictEqual({ headline: 'Sample Tor: 4★.', sub: null, bestId: null });
    expect(early(place(1, 'Sample Tor', 4, { before: { state: 'RATED', stars: 3 } })).headline).toBe('Sample Tor: 4★.');
    expect(early(place(1, 'Sample Tor', null, { state: 'STOOD_DOWN' })).headline).toBe('Sample Tor: stood down.');
  });

  it('claims nothing without a baseline or a newer forecast', () => {
    expect(one(place(1, 'Sample Tor', 4, { before: null })).headline).toBe('Sample Tor: 4★.');
    expect(one(place(1, 'Sample Tor', 4, { fresh: false }), { baselinePassed: false }).headline).toBe('Sample Tor: 4★.');
    expect(one(place(1, 'Sample Tor', 4, { fresh: false })).headline)
      .toBe('Sample Tor: 4★. No new forecast since 04:30.');
    expect(one(place(1, 'Sample Tor', 4, { before: { state: 'STOOD_DOWN', stars: 4 } })).headline)
      .toBe('Sample Tor: 4★.');
    expect(one(place(1, 'Sample Tor', null, { state: 'NOT_RATED' })).headline).toBe('Sample Tor: not rated.');
    expect(one(place(1, 'Sample Tor', null, { state: 'STOOD_DOWN', before: { state: 'RATED', stars: 4 } })).headline)
      .toBe('Sample Tor: stood down. The weather looked poor. Previously 4★.');
  });
});

describe('changeLines', () => {
  const texts = (places, over) => changeLines(update(places, over), NOW).map((l) => l.text);

  it('has none for a single available place', () => {
    expect(texts([place(1, 'Sample Tor', 4)])).toStrictEqual([]);
  });

  it('says an unavailable lone place in its headline, not twice', () => {
    const gone = place(1, 'Sample Tor', null, { state: 'UNAVAILABLE' });
    expect(texts([gone])).toStrictEqual([]);
    expect(headline(update([gone], { best: [] })))
      .toStrictEqual({ headline: 'Sample Tor is no longer available.', sub: null, bestId: null });
    expect(texts([gone, place(2, 'Invented Pool', 3)])[0]).toBe('Sample Tor is no longer available.');
  });

  it('puts what changed first, then what did not', () => {
    expect(texts([
      place(1, 'Sample Tor', 4),
      place(2, 'Invented Pool', 3, { before: { state: 'RATED', stars: 4 }, reason: 'More low cloud expected.' }),
    ])).toStrictEqual([
      'Invented Pool: 3★, previously 4★. More low cloud expected.',
      'Sample Tor: still 4★.',
    ]);
  });

  it('words each change of state', () => {
    const was = { before: { state: 'RATED', stars: 3 } };
    expect(texts([
      place(1, 'A', 4, was),
      place(2, 'B', null, { state: 'STOOD_DOWN', ...was }),
      place(3, 'C', null, { state: 'NOT_RATED', tooChangeable: true, ...was }),
      place(4, 'D', null, { state: 'NOT_RATED', ...was }),
    ])).toStrictEqual([
      'A: 4★, previously 3★.',
      'B: stood down. The weather looked poor. Previously 3★.',
      'C: not rated. The weather was too changeable.',
      'D: not rated. Previously 3★.',
    ]);
    expect(texts([place(1, 'A', 4, { before: { state: 'NOT_RATED', stars: null } }), place(2, 'B', 4)]))
      .toContain('A: now rated 4★.');
  });

  it('names a place with no newer forecast only when another has one', () => {
    const stale = place(2, 'B', 3, { fresh: false });
    expect(texts([place(1, 'A', 4), stale])).toStrictEqual(['A: still 4★.', 'B: 3★. No new forecast since 04:30.']);
    expect(texts([place(1, 'A', 4, { fresh: false }), stale])).toStrictEqual([]);
  });

  it('says nothing for a fresh place with no baseline', () => {
    expect(texts([place(1, 'A', 4, { before: null }), place(2, null, 3)])).toStrictEqual(['A place: still 3★.']);
  });
});

describe('stripLines', () => {
  const plan = { date: '2026-05-10', type: 'SUNRISE', locationIds: [1, 2, 3] };
  const next = { date: '2026-05-09', type: 'SUNSET', locationIds: [4] };
  const base = {
    plan, next: null, today: TODAY, opened: false, headline: null,
    openFrom: Date.parse('2026-05-10T04:10:00Z'), latest: null,
  };

  it('names the plan and when the update is from, until it opens', () => {
    expect(stripLines(base)).toStrictEqual({
      line1: "Tomorrow's sunrise plan · 3 places", line2: 'Opens by itself from about 05:10',
    });
    expect(stripLines({ ...base, openFrom: null }).line2).toBe('See how your places compare');
    const one = { ...base.plan, locationIds: [1] };
    expect(stripLines({ ...base, plan: one, openFrom: null }).line2).toBe('See the latest forecast');
    expect(stripLines({ ...base, next }).line2).toBe("Opens by itself from about 05:10 · and today's sunset");
  });

  it('names the day of a time that is not the event day', () => {
    expect(stripLines({ ...base, openFrom: Date.parse('2026-05-09T19:40:00Z') }).line2)
      .toBe('Opens by itself from about 20:40 (Sat)');
  });

  it('leads with the headline once open', () => {
    const open = { ...base, opened: true, headline: 'No change in ratings overnight.', latest: '04:30' };
    expect(stripLines(open)).toStrictEqual({
      line1: 'No change in ratings overnight.', line2: "Tomorrow's sunrise plan · latest forecast 04:30",
    });
    expect(stripLines({ ...open, latest: null }).line2).toBe("Tomorrow's sunrise plan");
    expect(stripLines({ ...open, next }).line2).toBe("Tomorrow's sunrise plan · latest forecast 04:30 · and today's sunset");
  });
});
