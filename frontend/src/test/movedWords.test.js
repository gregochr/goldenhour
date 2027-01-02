/**
 * The words of "How it's changed" (forecast-moved-plan §4): every day-word boundary on the UK calendar, every sentence of the
 * plan's table, and when the first view's line is printed. The suite runs in UTC, so a BST instant written here is an
 * hour behind its UK wall clock.
 */
import { describe, it, expect } from 'vitest';
import { dayWord } from '../utils/dayWords.js';
import { graphName } from '../utils/movedGraph.js';
import {
  agreesWithCard, firstViewLine, movedSentence, reasonLine, wordMove,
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
  it('a steady word says since when, whatever the stars did inside it', () => {
    expect(sentence(history([rated('2026-06-11T12:00:00Z', 4), rated('2026-06-15T03:00:00Z', 4)])))
      .toBe('Steady at “Worth it” since Thu.');
    expect(sentence(history([rated('2026-06-11T12:00:00Z', 5), rated('2026-06-15T03:00:00Z', 4)])))
      .toBe('Steady at “Worth it” since Thu.');
    expect(sentence(history([rated('2026-06-11T12:00:00Z', 1), rated('2026-06-15T03:00:00Z', 2)])))
      .toBe('Steady at “Poor” since Thu.');
  });

  it.each([
    [4, 3, 'Maybe, slipped slightly since last night.'],
    [3, 4, 'Worth it, improved slightly since last night.'],
    [3, 2, 'Poor, slipped slightly since last night.'],
  ])('a one-star change of word (%s to %s) under a day old is told gently', (from, to, words) => {
    expect(sentence(history([rated('2026-06-12T12:00:00Z', from), rated('2026-06-15T02:00:00Z', to)]))).toBe(words);
  });

  it('keeps the change of word a later star move would hide (R9)', () => {
    const h = history([
      rated('2026-06-12T12:00:00Z', 3), rated('2026-06-13T11:00:00Z', 5), rated('2026-06-15T02:00:00Z', 4),
    ], { from: 5, to: 4, at: '2026-06-15T02:00:00Z', acrossGap: false });
    expect(sentence(h)).toBe('Up from Maybe to Worth it on Sat.');
  });

  it.each([
    [4, 1, '2026-06-15T02:00:00Z', 'Down from Worth it to Poor last night.'],
    [2, 4, '2026-06-13T11:00:00Z', 'Up from Poor to Worth it on Sat.'],
  ])('a move from %s to %s of two or more names its direction and day', (from, to, at, words) => {
    const h = history([rated('2026-06-11T12:00:00Z', from), rated(at, to)], { from, to, at, acrossGap: false });
    expect(sentence(h)).toBe(words);
  });

  it('a one-star move a day or more old says since when', () => {
    const at = '2026-06-14T09:00:00Z';
    const h = history([rated('2026-06-12T12:00:00Z', 3), rated(at, 4)], { from: 3, to: 4, at, acrossGap: false });
    expect(sentence(h)).toBe('Worth it since yesterday, previously Maybe.');
  });

  it('a move under a day old by one minute is still "now"', () => {
    const at = '2026-06-14T09:01:00Z';
    const h = history([rated('2026-06-12T12:00:00Z', 3), rated(at, 4)], { from: 3, to: 4, at, acrossGap: false });
    expect(sentence(h)).toBe('Worth it, improved slightly since yesterday.');
  });

  it('one forecast has nothing to compare, and gives its time', () => {
    expect(sentence(history([rated('2026-06-14T20:10:00Z', 3)])))
      .toBe('First forecast for this sunrise, made at 21:10 yesterday. Nothing to compare yet.');
  });

  it('a time a day or more old carries its day, so it is not read as tonight\'s', () => {
    expect(sentence(history([rated('2026-06-12T20:10:00Z', 3)]), { kind: 'sunset' }))
      .toBe('First forecast for this sunset, made at 21:10 on Fri. Nothing to compare yet.');
  });

  it('a last point not rated gives the reason only when the weather was too changeable', () => {
    const earlier = rated('2026-06-12T12:00:00Z', 4);
    expect(sentence(history([earlier, notRated('2026-06-15T01:00:00Z')])))
      .toBe('Not rated at 02:00 today: the weather was too changeable. Worth it before that.');
    expect(sentence(history([earlier, notRated('2026-06-15T01:00:00Z', false)])))
      .toBe('Not rated at 02:00 today. Worth it before that.');
  });

  it('a last point ruled out reads Poor since then, with the word before only where there was one', () => {
    expect(sentence(history([rated('2026-06-12T12:00:00Z', 4), stood('2026-06-15T01:00:00Z')])))
      .toBe('Poor since 02:00 today: ruled out by the weather. Previously Worth it.');
    expect(sentence(history([stood('2026-06-15T01:00:00Z')])))
      .toBe('Poor since 02:00 today: ruled out by the weather.');
  });

  it('dates "Poor since" from the start of the unbroken run of Poor, rated or ruled out', () => {
    const run = [rated('2026-06-12T12:00:00Z', 4), rated('2026-06-14T17:00:00Z', 2), stood('2026-06-15T01:00:00Z')];
    expect(sentence(history(run)))
      .toBe('Poor since 18:00 yesterday: ruled out by the weather. Previously Worth it.');
    expect(sentence(history([rated('2026-06-14T17:00:00Z', 1), stood('2026-06-15T01:00:00Z')])))
      .toBe('Poor since 18:00 yesterday: ruled out by the weather.');
  });

  it('a first star after a gap names the gap, and a ruled-out forecast is not one', () => {
    const star = rated('2026-06-15T01:00:00Z', 3);
    expect(sentence(history([notRated('2026-06-12T12:00:00Z'), star])))
      .toBe('Rated Maybe last night, after a period without a rating.');
    expect(sentence(history([stood('2026-06-12T12:00:00Z'), star])))
      .toBe('Maybe, improved slightly since last night.');
  });

  const thu = '2026-06-11T12:00:00Z';
  const fri = '2026-06-12T12:00:00Z';
  const sat = '2026-06-13T12:00:00Z';
  const night = '2026-06-15T01:00:00Z';
  const moveTo = (from, to) => ({ from, to, at: night, acrossGap: false });

  it.each([
    [
      '4 / not rated / 1', [rated(thu, 4), notRated(fri), rated(night, 1)], { ...moveTo(4, 1), acrossGap: true },
      'Rated Poor last night, after a period without a rating. Previously Worth it.',
    ],
    [
      '4 / not rated / 3', [rated(thu, 4), notRated(fri), rated(night, 3)], { ...moveTo(4, 3), acrossGap: true },
      'Rated Maybe last night, after a period without a rating. Previously Worth it.',
    ],
    [
      '4, 3, not rated, 3', [rated(thu, 4), rated(fri, 3), notRated(sat), rated(night, 3)], moveTo(4, 3),
      'Rated Maybe last night, after a period without a rating. Previously Maybe.',
    ],
    [
      '4, not rated, 4', [rated(thu, 4), notRated(fri), rated(night, 4)], null,
      'Rated Worth it last night, after a period without a rating. Previously Worth it.',
    ],
    [
      'a run of two after a gap', [rated(thu, 4), notRated(fri), rated(sat, 3), rated(night, 3)], null,
      'Rated Maybe on Sat, after a period without a rating. Previously Worth it.',
    ],
    [
      'not rated, 4, 3', [notRated(thu), rated(fri, 4), rated(night, 3)], moveTo(4, 3),
      'Maybe, slipped slightly since last night.',
    ],
    [
      'a leading gap then 3, 3', [notRated(thu), rated(fri, 3), rated(night, 3)], null,
      'Rated Maybe on Fri, after a period without a rating.',
    ],
  ])('never talks across a gap: %s', (_name, points, move, words) => {
    expect(sentence(history(points, move))).toBe(words);
  });

  it('a past window that was too changeable says so', () => {
    expect(sentence(history([rated(fri, 4), notRated(night)]), { past: true }))
      .toBe('Not rated at 02:00 today: the weather was too changeable. 4★ before that.');
  });

  it('a past window says how it ended, with the reader\'s own rating', () => {
    const at = '2026-06-14T18:00:00Z';
    const h = history([rated('2026-06-12T12:00:00Z', 4), rated(at, 3)], { from: 4, to: 3, at, acrossGap: false });
    expect(sentence(h, { past: true })).toBe('The final forecast was 3★, previously 4★.');
    expect(sentence(h, { past: true, mine: 4 })).toBe('The final forecast was 3★, previously 4★. You gave it 4★.');
  });

  it('a past window that never moved says only where it ended', () => {
    expect(sentence(history([rated('2026-06-12T12:00:00Z', 4)]), { past: true })).toBe('The final forecast was 4★.');
  });

  it('a past window that ended ruled out says so, with the stars before it and the reader\'s rating', () => {
    expect(sentence(history([stood('2026-06-15T01:00:00Z')]), { past: true, mine: 2 }))
      .toBe('Ruled out by the weather at 02:00 today. You gave it 2★.');
    expect(sentence(history([rated('2026-06-12T12:00:00Z', 4), stood('2026-06-15T01:00:00Z')]), { past: true }))
      .toBe('Ruled out by the weather at 02:00 today. 4★ before that.');
  });

  it('a live window never says what the reader gave', () => {
    expect(sentence(history([rated('2026-06-12T12:00:00Z', 4), rated('2026-06-15T01:00:00Z', 4)]), { mine: 5 }))
      .toBe('Steady at “Worth it” since Fri.');
  });
});

describe('the first view\'s line', () => {
  const at = '2026-06-15T02:00:00Z';
  const moved = (from, to, when = at) => history([rated('2026-06-12T12:00:00Z', from), rated(when, to)]);
  const line = (h, past = false) => firstViewLine(h, { past, now: NOW });

  it.each([
    [4, 3, 'slipped slightly since last night'],
    [3, 4, 'improved slightly since last night'],
    [4, 2, 'Worth it until last night'],
    [2, 4, 'Poor until last night'],
  ])('tells a change of word from %s to %s', (from, to, words) => {
    expect(line(moved(from, to))).toBe(words);
  });

  it.each([
    ['a star move inside one word', moved(4, 5), false],
    ['no move', history([rated(at, 3)]), false],
    ['a change across a gap', history([rated('2026-06-12T12:00:00Z', 4), notRated('2026-06-13T12:00:00Z'), rated(at, 3)]), false],
    ['a last point that is not a rating', history([rated('2026-06-12T12:00:00Z', 4), rated(at, 3), stood(at)]), false],
    ['a past window', moved(4, 3), true],
    ['a change exactly a day old', moved(4, 3, '2026-06-14T09:00:00Z'), false],
    ['no history', null, false],
  ])('is not printed for %s', (_name, h, past) => {
    expect(line(h, past)).toBeNull();
  });

  it('is still printed one minute short of a day', () => {
    expect(line(moved(4, 3, '2026-06-14T09:01:00Z'))).toBe('slipped slightly since yesterday');
  });
});

describe('the last change of word', () => {
  it('is null where every rating had one word, and where there is none', () => {
    expect(wordMove([rated('a', 4), rated('b', 5)])).toBeNull();
    expect(wordMove([stood('a')])).toBeNull();
  });

  it('says when a gap lies between the two words', () => {
    expect(wordMove([rated('a', 4), notRated('b'), rated('c', 3), rated('d', 3)]))
      .toEqual({ from: 4, to: 3, at: 'c' });
  });
});

describe('a slide made one star at a time', () => {
  const AT = [
    '2026-06-14T12:00:00Z', '2026-06-14T18:00:00Z', '2026-06-15T01:00:00Z', '2026-06-15T02:00:00Z',
    '2026-06-15T03:00:00Z',
  ];
  /** A history whose last point is at {@code AT}'s end, one point a figure; null is a gap. */
  const slide = (...stars) => history(stars.map((n, i) => {
    const at = AT[AT.length - stars.length + i];
    return n == null ? notRated(at) : rated(at, n);
  }), null);

  it.each([
    ['4, 3, 2', [4, 3, 2], 'down from Worth it since last night', 'Poor, down from Worth it since last night.'],
    ['5, 4, 3, 2', [5, 4, 3, 2], 'down from Worth it since last night', 'Poor, down from Worth it since last night.'],
    ['5, 4, 3', [5, 4, 3], 'down from Worth it since last night', 'Maybe, down from Worth it since last night.'],
    ['2, 3, 4', [2, 3, 4], 'up from Poor since last night', 'Worth it, up from Poor since last night.'],
    ['3, 4, 5', [3, 4, 5], 'up from Maybe since last night', 'Worth it, up from Maybe since last night.'],
    ['4, a gap, 3, 2', [4, null, 3, 2], 'slipped slightly since last night', 'Poor, slipped slightly since last night.'],
    ['4, 3, 4', [4, 3, 4], 'improved slightly since last night', 'Worth it, improved slightly since last night.'],
    ['4, 3', [4, 3], 'slipped slightly since last night', 'Maybe, slipped slightly since last night.'],
  ])('tells %s', (_name, stars, first, full) => {
    expect(firstViewLine(slide(...stars), { past: false, now: NOW })).toBe(first);
    expect(sentence(slide(...stars))).toBe(full);
  });

  const lastNight = '2026-06-14T18:00:00Z';
  const morning = '2026-06-15T07:00:00Z';
  const afternoon = '2026-06-15T12:00:00Z';

  it.each([
    [
      '4, 3, 2', [rated(lastNight, 4), rated(morning, 3), rated(afternoon, 2)],
      'down from Worth it since this morning', 'Poor',
    ],
    [
      '4, 4, 3, 2', [rated('2026-06-13T12:00:00Z', 4), rated(lastNight, 4), rated(morning, 3), rated(afternoon, 2)],
      'down from Worth it since this morning', 'Poor',
    ],
    [
      '5, 4, 3, 2', [rated(lastNight, 5), rated('2026-06-15T01:00:00Z', 4), rated(morning, 3), rated(afternoon, 2)],
      'down from Worth it since this morning', 'Poor',
    ],
    [
      '2, 3, 4', [rated(lastNight, 2), rated(morning, 3), rated(afternoon, 4)],
      'up from Poor since this morning', 'Worth it',
    ],
    [
      'a slide begun two days ago', [rated('2026-06-11T12:00:00Z', 4), rated('2026-06-13T12:00:00Z', 3), rated(morning, 2)],
      'down from Worth it since Sat', 'Poor',
    ],
    [
      'a slide begun yesterday, over a day ago', [rated('2026-06-13T12:00:00Z', 4), rated('2026-06-14T12:00:00Z', 3), rated(morning, 2)],
      'down from Worth it since Sun', 'Poor',
    ],
  ])('dates %s from when the starting word was left', (_name, points, line, word) => {
    const now = new Date('2026-06-15T13:00:00Z');
    expect(firstViewLine(history(points), { past: false, now })).toBe(line);
    expect(sentence(history(points), { now })).toBe(`${word}, ${line}.`);
  });

  it('leaves a single two-star step as a plain move', () => {
    expect(firstViewLine(slide(4, 4, 2), { past: false, now: NOW })).toBe('Worth it until last night');
  });

  it('says nothing on the first line where the rating has just come back after a gap', () => {
    expect(firstViewLine(slide(4, 3, null, 3), { past: false, now: NOW })).toBeNull();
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

  it('prints no reason where the last change of star is not the change of word, save on a past window', () => {
    const later = history([...two, rated('2026-06-15T07:00:00Z', 2)],
      { from: 1, to: 2, at: '2026-06-15T07:00:00Z', acrossGap: false }, MORE);
    expect(reasonLine(later)).toBeNull();
    expect(reasonLine(later, { past: true })).toBe(`What changed: ${MORE}.`);
  });

  it('prints the served reason once, with one full stop', () => {
    expect(reasonLine(history(two, MOVE, MORE))).toBe('What changed: more low cloud expected on the horizon.');
    expect(reasonLine(history(two, MOVE, 'less low cloud expected on the horizon.')))
      .toBe('What changed: less low cloud expected on the horizon.');
    expect(reasonLine(history(two, MOVE, null))).toBeNull();
  });

  it('prints no reason where the sentence describes no move', () => {
    expect(reasonLine(history([...two, notRated('2026-06-15T08:00:00Z')], MOVE, MORE))).toBeNull();
    expect(reasonLine(history([...two, stood('2026-06-15T08:00:00Z')], MOVE, MORE))).toBeNull();
    expect(reasonLine(history(two, null, MORE))).toBeNull();
    expect(reasonLine(history([two[1]], MOVE, MORE))).toBeNull();
  });

  it('prints no reason under a live rating that has only come back after a gap', () => {
    const back = history([two[0], notRated('2026-06-15T01:00:00Z'), two[1]], MOVE, MORE);
    expect(reasonLine(back)).toBeNull();
    expect(reasonLine(back, { past: true })).toBe('What changed: more low cloud expected on the horizon.');
  });

  it('says every point in words, and the reader\'s rating', () => {
    const h = history([
      rated('2026-06-11T20:00:00Z', 4), notRated('2026-06-12T01:00:00Z'), stood('2026-06-14T05:00:00Z'),
      rated('2026-06-15T05:10:00Z', 1),
    ]);
    expect(graphName(h, { now: NOW, mine: 4 })).toBe('Rating at each forecast: 4★ on Thu at 21:00, '
      + 'not rated on Fri at 02:00, ruled out by the weather yesterday at 06:00, 1★ this morning at 06:10. You gave it 4★.');
  });
});
