/**
 * The words of "How it's moved" (forecast-moved-plan §4): every day-word boundary on the UK calendar, every sentence of the
 * plan's table, and when the first view's line is printed. The suite runs in UTC, so a BST instant written here is an
 * hour behind its UK wall clock.
 */
import { describe, it, expect } from 'vitest';
import {
  agreesWithCard, dayWord, firstViewLine, graphName, movedSentence, reasonLine,
} from '../utils/movedWords.js';

/** Monday 15 June 2026, 10:00 BST. */
const NOW = new Date('2026-06-15T09:00:00Z');
const rated = (at, stars) => ({ at, state: 'RATED', stars, tooChangeable: false });
const notRated = (at, tooChangeable = true) => ({ at, state: 'NOT_RATED', stars: null, tooChangeable });
const stood = (at) => ({ at, state: 'STOOD_DOWN', stars: null, tooChangeable: false });
const history = (points, move = null, reason = null) => ({ points, move, reason });
const sentence = (h, over = {}) => movedSentence({
  history: h, kind: 'sunrise', past: false, now: NOW, ...over,
});

describe('day words', () => {
  it.each([
    ['2026-06-15T04:59:00Z', NOW, 'last night'],
    ['2026-06-15T05:00:00Z', NOW, 'this morning'],
    ['2026-06-15T10:59:00Z', new Date('2026-06-15T20:00:00Z'), 'this morning'],
    ['2026-06-15T11:00:00Z', new Date('2026-06-15T20:00:00Z'), 'this afternoon'],
    ['2026-06-15T16:59:00Z', new Date('2026-06-15T20:00:00Z'), 'this afternoon'],
    ['2026-06-15T17:00:00Z', new Date('2026-06-15T20:00:00Z'), 'this evening'],
    ['2026-06-14T17:00:00Z', NOW, 'last night'],
    ['2026-06-14T16:59:00Z', NOW, 'yesterday'],
    // 00:30 BST today is still yesterday in UTC, and is today's last night.
    ['2026-06-14T23:30:00Z', NOW, 'last night'],
    ['2026-06-13T23:00:00Z', NOW, 'yesterday'],
    ['2026-06-13T22:59:00Z', NOW, 'Sat'],
  ])('%s reads %s', (at, now, word) => {
    expect(dayWord(at, now).word).toBe(word);
  });

  it('marks only a weekday as one', () => {
    expect(dayWord('2026-06-11T12:00:00Z', NOW)).toEqual({ word: 'Thu', weekday: true });
    expect(dayWord('2026-06-14T12:00:00Z', NOW)).toEqual({ word: 'yesterday', weekday: false });
  });
});

describe('the sentence', () => {
  it('a steady star says since when', () => {
    expect(sentence(history([rated('2026-06-11T12:00:00Z', 4), rated('2026-06-15T03:00:00Z', 4)])))
      .toBe('Steady at 4★ since Thu.');
  });

  it('a one-star move under a day old says it is common', () => {
    const h = history([rated('2026-06-12T12:00:00Z', 4), rated('2026-06-15T02:00:00Z', 3)],
      { from: 4, to: 3, at: '2026-06-15T02:00:00Z', acrossGap: false });
    expect(sentence(h)).toBe('3★ now, 4★ before. A one-star change is common.');
  });

  it.each([
    [4, 1, '2026-06-15T02:00:00Z', 'Dropped from 4★ to 1★ last night.'],
    [2, 4, '2026-06-13T11:00:00Z', 'Up from 2★ to 4★ on Sat.'],
  ])('a move from %s to %s of two or more names its direction and day', (from, to, at, words) => {
    const h = history([rated('2026-06-11T12:00:00Z', from), rated(at, to)], { from, to, at, acrossGap: false });
    expect(sentence(h)).toBe(words);
  });

  it('a one-star move a day or more old says since when', () => {
    const at = '2026-06-14T09:00:00Z';
    const h = history([rated('2026-06-12T12:00:00Z', 3), rated(at, 4)], { from: 3, to: 4, at, acrossGap: false });
    expect(sentence(h)).toBe('4★ since yesterday, after 3★ before.');
  });

  it('a move under a day old by one minute is still "now"', () => {
    const at = '2026-06-14T09:01:00Z';
    const h = history([rated('2026-06-12T12:00:00Z', 3), rated(at, 4)], { from: 3, to: 4, at, acrossGap: false });
    expect(sentence(h)).toBe('4★ now, 3★ before. A one-star change is common.');
  });

  it('one forecast has nothing to compare, and gives its time', () => {
    expect(sentence(history([rated('2026-06-14T20:10:00Z', 3)])))
      .toBe('First forecast for this sunrise, made at 21:10. Nothing to compare yet.');
  });

  it('a time a day or more old carries its day, so it is not read as tonight\'s', () => {
    expect(sentence(history([rated('2026-06-12T20:10:00Z', 3)]), { kind: 'sunset' }))
      .toBe('First forecast for this sunset, made at 21:10 on Fri. Nothing to compare yet.');
  });

  it('a last point not rated gives the reason only when the weather was too changeable', () => {
    const earlier = rated('2026-06-12T12:00:00Z', 4);
    expect(sentence(history([earlier, notRated('2026-06-15T01:00:00Z')])))
      .toBe('Not rated at 02:00: the weather is too changeable. 4★ before that.');
    expect(sentence(history([earlier, notRated('2026-06-15T01:00:00Z', false)])))
      .toBe('Not rated at 02:00. 4★ before that.');
  });

  it('a last point stood down says so, with the star before only where there was one', () => {
    expect(sentence(history([rated('2026-06-12T12:00:00Z', 4), stood('2026-06-15T01:00:00Z')])))
      .toBe('Stood down at 02:00: the weather looked poor. 4★ before that.');
    expect(sentence(history([stood('2026-06-15T01:00:00Z')])))
      .toBe('Stood down at 02:00: the weather looked poor.');
  });

  it('a first star after a gap names the gap', () => {
    const star = rated('2026-06-15T01:00:00Z', 3);
    expect(sentence(history([stood('2026-06-12T12:00:00Z'), star])))
      .toBe('Rated 3★ last night, after standing down before.');
    expect(sentence(history([notRated('2026-06-12T12:00:00Z'), star])))
      .toBe('Rated 3★ last night. Not rated just before that.');
    expect(sentence(history([stood('2026-06-11T12:00:00Z'), rated('2026-06-12T12:00:00Z', 3)])))
      .toBe('Rated 3★ on Fri, after standing down before.');
  });

  const thu = '2026-06-11T12:00:00Z';
  const fri = '2026-06-12T12:00:00Z';
  const sat = '2026-06-13T12:00:00Z';
  const night = '2026-06-15T01:00:00Z';
  const moveTo = (from, to) => ({ from, to, at: night, acrossGap: false });

  it.each([
    [
      '4 / stood down / 1', [rated(thu, 4), stood(fri), rated(night, 1)], { ...moveTo(4, 1), acrossGap: true },
      'Rated 1★ last night, after standing down before. It was 4★ before the gap.',
    ],
    [
      '4 / not rated / 3', [rated(thu, 4), notRated(fri), rated(night, 3)], { ...moveTo(4, 3), acrossGap: true },
      'Rated 3★ last night. Not rated just before that. It was 4★ before the gap.',
    ],
    [
      '4, 3, stood down, 3', [rated(thu, 4), rated(fri, 3), stood(sat), rated(night, 3)], moveTo(4, 3),
      'Rated 3★ last night, after standing down before. It was 3★ before the gap.',
    ],
    [
      '4, not rated, 4', [rated(thu, 4), notRated(fri), rated(night, 4)], null,
      'Rated 4★ last night. Not rated just before that. It was 4★ before the gap.',
    ],
    [
      'a run of two after a gap', [rated(thu, 4), stood(fri), rated(sat, 3), rated(night, 3)], null,
      'Rated 3★ on Sat, after standing down before. It was 4★ before the gap.',
    ],
    [
      'stood down, 4, 3', [stood(thu), rated(fri, 4), rated(night, 3)], moveTo(4, 3),
      '3★ now, 4★ before. A one-star change is common.',
    ],
    [
      'a leading stand-down then 3, 3', [stood(thu), rated(fri, 3), rated(night, 3)], null,
      'Rated 3★ on Fri, after standing down before.',
    ],
  ])('never talks across a gap: %s', (_name, points, move, words) => {
    expect(sentence(history(points, move))).toBe(words);
  });

  it('a past window that was too changeable says so in the past tense', () => {
    expect(sentence(history([rated(fri, 4), notRated(night)]), { past: true }))
      .toBe('Not rated at 02:00: the weather was too changeable. 4★ before that.');
  });

  it('a past window says how it ended, with the reader\'s own rating', () => {
    const at = '2026-06-14T18:00:00Z';
    const h = history([rated('2026-06-12T12:00:00Z', 4), rated(at, 3)], { from: 4, to: 3, at, acrossGap: false });
    expect(sentence(h, { past: true })).toBe('It ended at 3★, after 4★ before.');
    expect(sentence(h, { past: true, mine: 4 })).toBe('It ended at 3★, after 4★ before. You gave it 4★.');
  });

  it('a past window that never moved says only where it ended', () => {
    expect(sentence(history([rated('2026-06-12T12:00:00Z', 4)]), { past: true })).toBe('It ended at 4★.');
  });

  it('a past window that ended without a rating says so, with the reader\'s rating', () => {
    expect(sentence(history([stood('2026-06-15T01:00:00Z')]), { past: true, mine: 2 }))
      .toBe('Stood down at 02:00: the weather looked poor. You gave it 2★.');
  });

  it('a live window never says what the reader gave', () => {
    expect(sentence(history([rated('2026-06-12T12:00:00Z', 4), rated('2026-06-15T01:00:00Z', 4)]), { mine: 5 }))
      .toBe('Steady at 4★ since Fri.');
  });
});

describe('the first view\'s line', () => {
  const at = '2026-06-15T02:00:00Z';
  const move = (over = {}) => ({ from: 4, to: 3, at, acrossGap: false, ...over });
  const moved = (over, points = [rated(at, 3)]) => history(points, move(over));

  it('names the old star and when it left', () => {
    expect(firstViewLine(moved(), { past: false, now: NOW })).toBe('4★ until last night');
  });

  it('reads the same for a move up', () => {
    expect(firstViewLine(history([rated(at, 4)], { from: 2, to: 4, at, acrossGap: false }), { past: false, now: NOW }))
      .toBe('2★ until last night');
  });

  it.each([
    ['no move', history([rated(at, 3)]), false],
    ['a move across a gap', moved({ acrossGap: true }), false],
    ['a last point that is not a rating', moved({}, [stood(at)]), false],
    ['a past window', moved(), true],
    ['a move exactly a day old', moved({ at: '2026-06-14T09:00:00Z' }), false],
    ['no history', null, false],
  ])('is not printed for %s', (_name, h, past) => {
    expect(firstViewLine(h, { past, now: NOW })).toBeNull();
  });

  it('is still printed one minute short of a day', () => {
    expect(firstViewLine(moved({ at: '2026-06-14T09:01:00Z' }), { past: false, now: NOW })).toBe('4★ until yesterday');
  });
});

describe('agreement with the card', () => {
  it.each([
    [[rated('x', 3)], 3, true],
    [[rated('x', 4)], 3, false],
    [[rated('x', 4)], null, false],
    [[stood('x')], null, true],
    [[notRated('x')], 3, false],
    [[], 3, true],
  ])('last point %j against %s is %s', (points, cardStars, agrees) => {
    expect(agreesWithCard({ points }, cardStars)).toBe(agrees);
  });
});

describe('the reason and the graph\'s name', () => {
  const MOVE = { from: 3, to: 1, at: '2026-06-15T05:10:00Z', acrossGap: false };
  const two = [rated('2026-06-14T12:00:00Z', 3), rated('2026-06-15T05:10:00Z', 1)];
  const MORE = 'more low cloud expected on the horizon';

  it('prints the served reason once, with one full stop', () => {
    expect(reasonLine(history(two, MOVE, MORE))).toBe('Why: more low cloud expected on the horizon.');
    expect(reasonLine(history(two, MOVE, 'less low cloud expected on the horizon.')))
      .toBe('Why: less low cloud expected on the horizon.');
    expect(reasonLine(history(two, MOVE, null))).toBeNull();
  });

  it('prints no reason where the sentence describes no move', () => {
    expect(reasonLine(history([...two, notRated('2026-06-15T08:00:00Z')], MOVE, MORE))).toBeNull();
    expect(reasonLine(history([...two, stood('2026-06-15T08:00:00Z')], MOVE, MORE))).toBeNull();
    expect(reasonLine(history(two, null, MORE))).toBeNull();
    expect(reasonLine(history([two[1]], MOVE, MORE))).toBeNull();
  });

  it('prints no reason under a live rating that has only come back after a gap', () => {
    const back = history([two[0], stood('2026-06-15T01:00:00Z'), two[1]], MOVE, MORE);
    expect(reasonLine(back)).toBeNull();
    expect(reasonLine(back, { past: true })).toBe('Why: more low cloud expected on the horizon.');
  });

  it('says every point in words, and the reader\'s rating', () => {
    const h = history([
      rated('2026-06-11T20:00:00Z', 4), notRated('2026-06-12T01:00:00Z'), stood('2026-06-14T05:00:00Z'),
      rated('2026-06-15T05:10:00Z', 1),
    ]);
    expect(graphName(h, { now: NOW, mine: 4 })).toBe('Rating at each forecast: 4★ on Thu at 21:00, '
      + 'not rated on Fri at 02:00, stood down yesterday at 06:00, 1★ this morning at 06:10. You gave it 4★.');
  });
});
