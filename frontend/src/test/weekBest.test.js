import { describe, it, expect } from 'vitest';
import { weekBestOf } from '../utils/weekBest.js';

/** A strip descriptor with the fields the week's best reads. */
function card(over = {}) {
  return {
    date: '2026-11-27',
    targetType: 'SUNRISE',
    dow: 'Fri',
    away: false,
    pickKind: null,
    pickRegion: null,
    bestReach: null,
    ...over,
  };
}

/** A card's own best place, as the card carries it. */
const reach = (locationName, rating = 4, locationId = 12) => ({ locationId, locationName, rating });

const BEST = card({
  pickKind: 'best', pickRegion: 'North East',
  bestReach: reach('Crimdon Beach'),
});

describe('weekBestOf (screen-spec.md D3)', () => {
  it('names the card whose served pick is the Best bet, by the flag and never by rating', () => {
    const cards = [
      card({ date: '2026-11-25', pickKind: 'also', bestReach: reach('Elsewhere', 5) }),
      BEST,
      card({ date: '2026-11-28', targetType: 'SUNSET', dow: 'Sat' }),
    ];

    expect(weekBestOf(cards, null, '2026-11-25')).toEqual({
      date: '2026-11-27',
      eventType: 'SUNRISE',
      locationId: 12,
      place: 'Crimdon Beach',
      rating: 4,
      region: null,
      word: null,
      name: 'Fri 27 sunrise',
    });
  });

  it('with no place on the card, names the pick\'s region and the word the card prints, never the pick\'s place', () => {
    const bare = card({
      ...BEST, bestReach: null, pickRegion: 'Northumberland & Tyneside', verdict: 'MAYBE', verdictLabel: 'Maybe',
      regionVerdict: 'WORTH_IT',
    });

    expect(weekBestOf([bare], null)).toEqual(expect.objectContaining({
      place: null, rating: null, locationId: null, region: 'Northumberland & Tyneside', word: 'Maybe',
    }));
  });

  it('does the same where the card withheld its pick', () => {
    const withheld = card({
      ...BEST, bestReach: null, bestReachWithheld: true, verdict: 'WORTH_IT', verdictLabel: 'Worth it',
    });

    expect(weekBestOf([withheld], null)).toMatchObject({ place: null, region: 'North East', word: 'Worth it' });
  });

  it('wears the tier\'s own word on a scoped card, the one the card prints', () => {
    const scoped = card({
      ...BEST, bestReach: null, verdict: 'MAYBE', verdictLabel: 'Maybe', regionVerdict: 'WORTH_IT', verdictScope: 45,
    });

    expect(weekBestOf([scoped], null).word).toBe('Maybe');
  });

  it('carries no id for a place that has none, and no word for a region card with no verdict word', () => {
    const noId = card({ ...BEST, bestReach: { locationName: 'Hasty Bank', rating: 4 } });
    const noWord = card({ ...BEST, bestReach: null });

    expect(weekBestOf([noId], null)).toMatchObject({ place: 'Hasty Bank', locationId: null });
    expect(weekBestOf([noWord], null)).toMatchObject({ region: 'North East', word: null });
  });

  it('has no best with no place and no region to name', () => {
    expect(weekBestOf([card({ pickKind: 'best' })], null)).toBeNull();
  });

  it('uses the window\'s own card label, lowering Today, Tomorrow and Tonight mid-line', () => {
    const at = (label) => weekBestOf([card({ ...BEST, label })], null).name;
    expect(at('Tonight sunset')).toBe('tonight sunset');
    expect(at('Today sunset')).toBe('today sunset');
    expect(at('Tomorrow sunrise')).toBe('tomorrow sunrise');
    expect(at('Thu 31 sunset')).toBe('Thu 31 sunset');
  });

  it('names the day by the one formatter where the card has no label', () => {
    expect(weekBestOf([BEST], null, '2026-11-27').name).toBe('today sunrise');
    expect(weekBestOf([BEST], null, '2026-11-26').name).toBe('tomorrow sunrise');
    expect(weekBestOf([card({ ...BEST, targetType: 'SUNSET' })], null, '2026-11-25').name).toBe('Fri 27 sunset');
  });

  it('when two cards carry the Best flag (a stale cache), the EARLIEST wins: the cards are chronological', () => {
    const later = card({ ...BEST, date: '2026-11-29', bestReach: reach('Later Bay', 5) });
    const earlier = card({ ...BEST, date: '2026-11-26', dow: 'Thu', bestReach: reach('Earlier Bay', 2) });

    expect(weekBestOf([earlier, later], null).place).toBe('Earlier Bay');
    expect(weekBestOf([later, earlier], null).place).toBe('Later Bay');
  });

  it('has no best when no card carries the Best flag (Lite, an away-scoped origin, none served)', () => {
    expect(weekBestOf([card(), card({ pickKind: 'also', bestReach: reach('X') })], null)).toBeNull();
    expect(weekBestOf([], null)).toBeNull();
    expect(weekBestOf(undefined, null)).toBeNull();
  });

  it('ignores a best on an away card and one outside the days the screen shows', () => {
    expect(weekBestOf([card({ ...BEST, away: true })], null)).toBeNull();
    expect(weekBestOf([BEST], ['2026-11-25', '2026-11-26'])).toBeNull();
    expect(weekBestOf([BEST], ['2026-11-27'])).not.toBeNull();
  });

  it('ignores a window that is neither sunrise nor sunset', () => {
    expect(weekBestOf([card({ ...BEST, targetType: 'AURORA' })], null)).toBeNull();
  });

  it('skips an empty slot in the card list rather than throwing on it', () => {
    expect(weekBestOf([null, undefined, BEST], null).place).toBe('Crimdon Beach');
  });

  it('has no best for an absent card list when the screen names its days', () => {
    expect(weekBestOf(null, ['2026-11-27'])).toBeNull();
    expect(weekBestOf(undefined, [])).toBeNull();
  });
});
