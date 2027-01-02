import { describe, it, expect } from 'vitest';
import { stampWords } from '../utils/dayWords.js';
import { movedSentence } from '../utils/movedWords.js';

const at = (instant, now) => stampWords(instant, new Date(now));

describe('stampWords always names the UK civil day', () => {
  it('says "today" for a time on the same day', () => {
    expect(at('2027-01-10T05:10:00Z', '2027-01-10T10:00:00Z')).toBe('05:10 today');
  });

  it('says "yesterday" for last evening seen this morning, under a day old', () => {
    expect(at('2027-01-09T21:13:00Z', '2027-01-10T10:00:00Z')).toBe('21:13 yesterday');
  });

  it('says "yesterday" for the day before even once it is more than a day old', () => {
    expect(at('2027-01-09T07:00:00Z', '2027-01-10T20:00:00Z')).toBe('07:00 yesterday');
  });

  it('turns over at UK midnight in winter', () => {
    expect(at('2027-01-09T23:59:00Z', '2027-01-10T00:10:00Z')).toBe('23:59 yesterday');
    expect(at('2027-01-10T00:00:00Z', '2027-01-10T00:10:00Z')).toBe('00:00 today');
  });

  it('turns over at UK midnight in BST, an hour ahead of UTC', () => {
    expect(at('2027-06-14T22:59:00Z', '2027-06-14T23:10:00Z')).toBe('23:59 yesterday');
    expect(at('2027-06-14T23:30:00Z', '2027-06-15T09:00:00Z')).toBe('00:30 today');
  });

  it('names the weekday for anything older than yesterday', () => {
    expect(at('2027-01-08T02:00:00Z', '2027-01-10T01:00:00Z')).toBe('02:00 on Fri');
  });

  it('reads an instant dated after now as today', () => {
    expect(at('2027-01-10T00:00:30Z', '2027-01-09T23:59:50Z')).toBe('00:00 today');
  });

  it('puts the day into the first-forecast sentence', () => {
    const history = { points: [{ at: '2027-01-10T05:10:00Z', state: 'RATED', stars: 3 }], move: null };
    expect(movedSentence({ history, kind: 'sunset', past: false, now: new Date('2027-01-10T10:00:00Z') }))
      .toBe('First forecast for this sunset, made at 05:10 today. Nothing to compare yet.');
  });
});
