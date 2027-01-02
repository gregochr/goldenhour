import { describe, it, expect, vi } from 'vitest';
import { heatCardView, verdictWordTone, VERDICT_WORD_TONE } from '../utils/heatCardView.js';

const KEY = '2026-10-05:SUNRISE';

const card = (over = {}) => ({
  key: KEY,
  date: '2026-10-05',
  sunrise: true,
  label: 'Tonight Sunrise',
  time: '06:41',
  verdict: 'STAND_DOWN',
  verdictLabel: 'Poor',
  verdictMean: null,
  blankedReason: null,
  pickKind: null,
  away: false,
  pool: [{ id: 1 }, { id: 2 }],
  ...over,
});

const facts = (over = {}) => ({
  best: null, sky: null, clearLine: false, topics: [], ...over,
});

const best = (over = {}) => ({
  spoken: 'best Place 1, 3 stars', rating: 3, beyond: false, muted: false, sky: null, locationId: 7, ...over,
});

const ctxOf = (over = {}) => ({
  unscored: new Set(),
  highlightKeys: null,
  derived: new Map([[KEY, facts()]]),
  stoodInFrame: () => [],
  shaped: false,
  groundSets: null,
  unratedSets: null,
  cardWarnings: new Map(),
  isStarred: () => false,
  ...over,
});

const withFacts = (f, over = {}) => ctxOf({ derived: new Map([[KEY, f]]), ...over });
const nameOf = (c, ctx) => heatCardView(c, ctx, false).accessibleName;

describe('verdictWordTone', () => {
  // One explicit arm per served tier (Fell F3b): ONE token per tier, keyed on the tier alone, never the star.
  it('WORTH_IT is verdict-5', () => { expect(verdictWordTone('WORTH_IT')).toBe('verdict-5'); });
  it('MAYBE is verdict-4', () => { expect(verdictWordTone('MAYBE')).toBe('verdict-4'); });
  it('STAND_DOWN is ink-3', () => { expect(verdictWordTone('STAND_DOWN')).toBe('ink-3'); });
  it.each(['UNRATED', 'AWAITING', 'AWAY'])('%s is ink-2', (word) => { expect(verdictWordTone(word)).toBe('ink-2'); });

  it('takes no second argument: a best rating never lifts a tier', () => {
    expect(verdictWordTone.length).toBe(1);
  });

  it('is ink-2 for a word it does not know and for no verdict at all', () => {
    expect(verdictWordTone('SPLENDID')).toBe('ink-2');
    expect(verdictWordTone(undefined)).toBe('ink-2');
    expect(verdictWordTone(null)).toBe('ink-2');
  });

  it('holds the table as freshly loaded, with one explicit entry per served word and AWAY', async () => {
    // A module-level table is built once at import; reload the module so this test sees it built.
    vi.resetModules();
    const fresh = await import('../utils/heatCardView.js');
    expect(fresh.VERDICT_WORD_TONE).toStrictEqual({
      WORTH_IT: 'verdict-5', MAYBE: 'verdict-4', STAND_DOWN: 'ink-3', UNRATED: 'ink-2', AWAITING: 'ink-2', AWAY: 'ink-2',
    });
    expect(Object.keys(VERDICT_WORD_TONE)).toHaveLength(6);
  });
});

describe('heatCardView — the card cell', () => {
  it('names the id of the sentence from the key, colons turned into hyphens', () => {
    expect(heatCardView(card({ key: 'a:b:c' }), ctxOf({ derived: new Map([['a:b:c', facts()]]) }), false).nameId)
      .toBe('wf-heat-name-a-b-c');
  });

  describe('class list', () => {
    it('is the base class alone for a plain card: the verdict no longer washes the card', () => {
      expect(heatCardView(card({ verdict: 'WORTH_IT' }), ctxOf(), false).className).toBe('wf-hc');
      expect(heatCardView(card({ verdict: 'AWAITING' }), ctxOf(), false).className).toBe('wf-hc');
    });

    it('adds solo, then best, in the order the stylesheet reads them', () => {
      expect(heatCardView(card({ verdict: 'MAYBE', pickKind: 'best' }), ctxOf(), true).className)
        .toBe('wf-hc solo best');
    });

    it('adds also for an also-good pick', () => {
      expect(heatCardView(card({ pickKind: 'also' }), ctxOf(), false).className).toBe('wf-hc also');
    });

    it('is the base class on an away card, whatever its verdict says', () => {
      const view = heatCardView(card({ away: true, verdict: 'WORTH_IT' }), ctxOf(), false);
      expect(view.className).toBe('wf-hc');
    });
  });

  describe('Ask rank', () => {
    it('is null with no highlight map', () => {
      expect(heatCardView(card(), ctxOf(), false).askRank).toBeNull();
    });

    it('is null for a card the map does not hold', () => {
      expect(heatCardView(card(), ctxOf({ highlightKeys: new Map([['other', 1]]) }), false).askRank).toBeNull();
    });

    it('is the rank the map holds, including rank zero', () => {
      expect(heatCardView(card(), ctxOf({ highlightKeys: new Map([[KEY, 2]]) }), false).askRank).toBe(2);
      expect(heatCardView(card(), ctxOf({ highlightKeys: new Map([[KEY, 0]]) }), false).askRank).toBe(0);
    });

    it('is null on an away card even when the map holds its key', () => {
      expect(heatCardView(card({ away: true }), ctxOf({ highlightKeys: new Map([[KEY, 1]]) }), false).askRank)
        .toBeNull();
    });

    it('is said last in the sentence', () => {
      expect(nameOf(card({ pickKind: 'best' }), ctxOf({ highlightKeys: new Map([[KEY, 3]]) })))
        .toBe('Open Tonight Sunrise on the map, 06:41, Poor, best bet, Ask pick 3');
    });
  });

  describe('not scored', () => {
    it('reads the unscored set by key', () => {
      expect(heatCardView(card(), ctxOf({ unscored: new Set([KEY]) }), false).notScored).toBe(true);
      expect(heatCardView(card(), ctxOf(), false).notScored).toBe(false);
    });

    it('says "not scored" straight after the verdict when nothing was stood down', () => {
      expect(nameOf(card(), ctxOf({ unscored: new Set([KEY]) })))
        .toBe('Open Tonight Sunrise on the map, 06:41, Poor, not scored');
    });

    it('says "some ruled out, none rated yet" when places stood down and some are unrated (unrated sets, unshaped)', () => {
      const ctx = ctxOf({
        unscored: new Set([KEY]),
        stoodInFrame: () => [{ key: 'p' }],
        unratedSets: new Map([[KEY, [{ key: 'q' }]]]),
      });
      const view = heatCardView(card(), ctx, false);
      expect(view.stoodUnrated).toBe(true);
      expect(view.accessibleName).toBe('Open Tonight Sunrise on the map, 06:41, Poor, '
        + 'some ruled out, none rated yet, 1 location ruled out by the weather');
    });

    it('says "no place rated" when places stood down and none is unrated', () => {
      const ctx = ctxOf({
        unscored: new Set([KEY]),
        stoodInFrame: () => [{ key: 'p' }, { key: 'q' }],
        unratedSets: new Map([[KEY, []]]),
      });
      const view = heatCardView(card(), ctx, false);
      expect(view.stoodUnrated).toBe(false);
      expect(view.accessibleName).toBe('Open Tonight Sunrise on the map, 06:41, Poor, '
        + 'ruled out by the weather — no place rated, 2 locations ruled out by the weather');
    });

    it('reads a shaped body\'s unrated places from the ground sets, not the unrated sets', () => {
      const ctx = ctxOf({
        shaped: true,
        groundSets: new Map([[KEY, { unrated: [{ key: 'p' }] }]]),
        unratedSets: new Map([[KEY, []]]),
      });
      expect(heatCardView(card(), ctx, false).stoodUnrated).toBe(true);
    });

    it('treats missing ground, a missing key and an empty list alike as nothing unrated', () => {
      expect(heatCardView(card(), ctxOf({ shaped: true, groundSets: null }), false).stoodUnrated).toBe(false);
      expect(heatCardView(card(), ctxOf({ shaped: true, groundSets: new Map() }), false).stoodUnrated).toBe(false);
      expect(heatCardView(card(), ctxOf({ unratedSets: new Map() }), false).stoodUnrated).toBe(false);
      expect(heatCardView(card(), ctxOf({ unratedSets: new Map([[KEY, []]]) }), false).stoodUnrated).toBe(false);
    });

    it('reads a set that is not a Map as holding nothing (no get method to call)', () => {
      expect(heatCardView(card(), ctxOf({ shaped: true, groundSets: {} }), false).stoodUnrated).toBe(false);
      expect(heatCardView(card(), ctxOf({ unratedSets: {} }), false).stoodUnrated).toBe(false);
    });

    it('takes no stood ground on an away card and names no stood count', () => {
      const view = heatCardView(card({ away: true }), ctxOf({ stoodInFrame: () => [{ key: 'p' }] }), false);
      expect(view.stoodHere).toStrictEqual([]);
      expect(view.accessibleName).toBe('Tonight Sunrise, 06:41, Poor');
    });

    it('says the stood count without "not scored" when the window is scored', () => {
      expect(nameOf(card(), ctxOf({ stoodInFrame: () => [{ key: 'p' }] })))
        .toBe('Open Tonight Sunrise on the map, 06:41, Poor, 1 location ruled out by the weather');
    });

    it('says the shaped Best row\'s own words instead of "not scored" when places exist and none is stood down', () => {
      const ctx = withFacts(facts({ best: best({ spoken: 'None of your sub-regions are rated for this sunrise yet.' }) }), {
        unscored: new Set([KEY]), shaped: true,
      });
      expect(nameOf(card(), ctx)).toBe(
        'Open Tonight Sunrise on the map, 06:41, Poor, None of your sub-regions are rated for this sunrise yet.',
      );
    });

    it('says "not scored" on a shaped body with no pick facts at all', () => {
      expect(nameOf(card(), ctxOf({ unscored: new Set([KEY]), shaped: true })))
        .toBe('Open Tonight Sunrise on the map, 06:41, Poor, not scored');
    });
  });

  describe('region mean and the reason note', () => {
    const counted = (over) => heatCardView(card({
      verdictMean: 3.5, worthItCount: 23, placeCount: 38, countRegion: 'The Lake District', ...over,
    }), ctxOf(), false);

    it('counts the places in full beside Worth it, names the region, and says it after the verdict', () => {
      const view = counted({ verdict: 'WORTH_IT', verdictLabel: 'Worth it' });
      expect(view.strength).toStrictEqual({
        full: '23 of 38 places in The Lake District', brief: '23 of 38 places in Lakes', short: '23/38',
      });
      expect(view.accessibleName)
        .toBe('Open Tonight Sunrise on the map, 06:41, Worth it, 23 of 38 places in The Lake District');
    });

    it('has no short form under any other word, and says what is counted', () => {
      expect(counted({ worthItCount: 8, verdict: 'MAYBE', verdictLabel: 'Maybe' }).strength).toStrictEqual({
        full: '8 of 38 worth it in The Lake District', brief: '8 of 38 worth it in Lakes', short: null,
      });
    });

    it('reads the served tier, not the printed word', () => {
      expect(counted({ verdict: 'WORTH_IT', verdictLabel: 'Anything' }).strength.short).toBe('23/38');
    });

    it('keeps the short form where the best place is in the region counted, and drops it where it is not', () => {
      const best = (regionName) => ({
        verdict: 'WORTH_IT', verdictLabel: 'Worth it', bestReach: { locationId: 1, regionName },
      });
      expect(counted(best('The Lake District')).strength.short).toBe('23/38');
      expect(counted(best('Northumberland')).strength.short).toBeNull();
    });

    it('counts nothing where the region counted has no name', () => {
      expect(counted({ countRegion: null }).strength).toBeNull();
    });

    it('counts nothing where no average may be shown: no mean, or an away card', () => {
      expect(counted({ verdictMean: null }).strength).toBeNull();
      expect(counted({ away: true }).strength).toBeNull();
    });

    it.each([['worthItCount'], ['placeCount']])('counts nothing when %s is not served', (field) => {
      expect(counted({ [field]: null }).strength).toBeNull();
    });

    it('prints no note when the card carries no reason', () => {
      const view = heatCardView(card({ blankedReason: null }), ctxOf(), false);
      expect(view.blankedWords).toBeNull();
      expect(view.blankedNote).toBe(false);
    });

    it('prints no note for a reason the table does not know', () => {
      expect(heatCardView(card({ blankedReason: 'MYSTERY' }), ctxOf(), false).blankedNote).toBe(false);
    });

    it('prints no note on an away card', () => {
      expect(heatCardView(card({ away: true, blankedReason: 'FOG' }), ctxOf(), false).blankedWords).toBeNull();
    });

    it('prints no note on a rated window (the count takes the slot)', () => {
      const view = heatCardView(card({ verdictMean: 3.5, blankedReason: 'FOG' }), ctxOf(), false);
      expect(view.blankedWords).toBeNull();
    });

    it('says a reason whose visible word already sits inside its spoken form once', () => {
      const view = heatCardView(card({ blankedReason: 'FOG', verdict: 'AWAITING', verdictLabel: 'Awaiting' }), ctxOf(), false);
      expect(view.blankedWords).toStrictEqual({ visible: 'fog', spoken: 'Fog forecast' });
      expect(view.accessibleName).toBe('Open Tonight Sunrise on the map, 06:41, Fog forecast');
    });

    it('echoes a visible word the spoken form does not contain, after it', () => {
      const view = heatCardView(card({ blankedReason: 'NOT_ATTEMPTED', verdict: 'STAND_DOWN' }), ctxOf(), false);
      expect(view.blankedWords).toStrictEqual({ visible: 'too far out', spoken: 'Not scored at this range' });
      expect(view.accessibleName)
        .toBe('Open Tonight Sunrise on the map, 06:41, Poor, Not scored at this range, too far out');
    });

    it('does not echo "undecided": the spoken label already holds it', () => {
      const view = heatCardView(card({ blankedReason: 'CHANGEABLE', verdict: 'AWAITING', verdictLabel: 'Not scored' }),
        ctxOf(), false);
      expect(view.blankedWords).toStrictEqual({ visible: 'undecided', spoken: 'Undecided, not rated yet' });
      expect(view.blankedSpoken).toBe('Undecided, not rated yet');
      expect(view.accessibleName).toBe('Open Tonight Sunrise on the map, 06:41, Undecided, not rated yet');
    });

    it('drops the verdict word beside a reason note on an AWAITING card, and keeps it on any other', () => {
      expect(nameOf(card({ blankedReason: 'FAILED', verdict: 'AWAITING' }), ctxOf()))
        .toBe('Open Tonight Sunrise on the map, 06:41, Forecast unavailable, run failed');
      expect(nameOf(card({ blankedReason: 'STOOD_DOWN', verdict: 'MAYBE', verdictLabel: 'Maybe' }), ctxOf()))
        .toBe('Open Tonight Sunrise on the map, 06:41, Maybe, Too unsettled to forecast');
    });

    it('keeps the verdict word on an AWAITING card with no note', () => {
      expect(nameOf(card({ verdict: 'AWAITING', verdictLabel: 'Awaiting' }), ctxOf()))
        .toBe('Open Tonight Sunrise on the map, 06:41, Awaiting');
    });

    it('drops the bare "not scored" clause where a reason note says it, but keeps a stood-places clause', () => {
      const unscored = new Set([KEY]);
      expect(nameOf(card({ blankedReason: 'FOG', verdict: 'AWAITING' }), ctxOf({ unscored })))
        .toBe('Open Tonight Sunrise on the map, 06:41, Fog forecast');
      expect(nameOf(card({ blankedReason: 'FOG', verdict: 'AWAITING' }), ctxOf({
        unscored, stoodInFrame: () => [{ key: 'p' }],
      }))).toBe('Open Tonight Sunrise on the map, 06:41, Fog forecast, '
        + 'ruled out by the weather — no place rated, 1 location ruled out by the weather');
    });

    it('keeps the shaped Best row\'s words beside a reason note when the shaped body has a pick fact', () => {
      const ctx = withFacts(facts({ best: best({ spoken: 'None rated yet.' }) }), { unscored: new Set([KEY]), shaped: true });
      expect(nameOf(card({ blankedReason: 'FOG', verdict: 'AWAITING' }), ctx))
        .toBe('Open Tonight Sunrise on the map, 06:41, Fog forecast, None rated yet.');
    });
  });

  describe('the Best clause', () => {
    it('says the place and, with a sky, the sky at it', () => {
      const ctx = withFacts(facts({ best: best({ sky: 'CLEAR' }) }));
      expect(nameOf(card(), ctx)).toBe(
        'Open Tonight Sunrise on the map, 06:41, Poor, best Place 1, 3 stars, clear sky at the best place',
      );
    });

    it('adds "bookmarked" when the reader starred the place, asking by its location id', () => {
      const isStarred = vi.fn(() => true);
      const view = heatCardView(card(), withFacts(facts({ best: best() }), { isStarred }), false);
      expect(view.bestStarred).toBe(true);
      expect(view.accessibleName).toBe('Open Tonight Sunrise on the map, 06:41, Poor, best Place 1, 3 stars, bookmarked');
      expect(isStarred).toHaveBeenCalledWith(7);
    });

    it('does not ask the bookmark lookup for a pick with no location id', () => {
      const isStarred = vi.fn(() => true);
      const view = heatCardView(card(), withFacts(facts({ best: best({ locationId: null }) }), { isStarred }), false);
      expect(view.bestStarred).toBe(false);
      expect(isStarred).not.toHaveBeenCalled();
    });

    it('is not starred when there is no pick', () => {
      expect(heatCardView(card(), ctxOf(), false).bestStarred).toBe(false);
    });

    it('says no sky at the place for a muted or beyond pick, but still says the pick', () => {
      expect(nameOf(card(), withFacts(facts({ best: best({ sky: 'CLEAR', muted: true }) }))))
        .toBe('Open Tonight Sunrise on the map, 06:41, Poor, best Place 1, 3 stars');
      expect(nameOf(card(), withFacts(facts({ best: best({ sky: 'CLEAR', beyond: true }) }))))
        .toBe('Open Tonight Sunrise on the map, 06:41, Poor, best Place 1, 3 stars');
    });

    it('is silent on an away card', () => {
      expect(nameOf(card({ away: true }), withFacts(facts({ best: best() })))).toBe('Tonight Sunrise, 06:41, Poor');
    });

    it('is silent on a shaped, unscored card (its Best row has its own words)', () => {
      const ctx = withFacts(facts({ best: best() }), { unscored: new Set([KEY]), shaped: true });
      expect(nameOf(card(), ctx)).toBe('Open Tonight Sunrise on the map, 06:41, Poor, best Place 1, 3 stars');
    });

    it('says a shaped, unscored card\'s pick once even with an empty pool or a beyond-the-tier pick', () => {
      const once = 'Open Tonight Sunrise on the map, 06:41, Poor, best Place 1, 3 stars';
      expect(nameOf(card({ pool: [] }), withFacts(facts({ best: best() }), { unscored: new Set([KEY]), shaped: true })))
        .toBe(once);
      expect(nameOf(card(), withFacts(facts({ best: best({ beyond: true }) }), { unscored: new Set([KEY]), shaped: true })))
        .toBe(once);
    });

    it('is silent on an unscored card with a non-empty pool and a pick inside the tier', () => {
      const ctx = withFacts(facts({ best: best() }), { unscored: new Set([KEY]) });
      expect(nameOf(card(), ctx)).toBe('Open Tonight Sunrise on the map, 06:41, Poor, not scored');
    });

    it('speaks an unscored card\'s beyond-the-tier pick, which is new information', () => {
      const ctx = withFacts(facts({ best: best({ beyond: true, spoken: 'Lakes, beyond your drive' }) }), {
        unscored: new Set([KEY]),
      });
      expect(nameOf(card(), ctx))
        .toBe('Open Tonight Sunrise on the map, 06:41, Poor, not scored, Lakes, beyond your drive');
    });

    it('speaks an unscored card\'s pick when its pool is empty', () => {
      const ctx = withFacts(facts({ best: best({ spoken: 'nothing in reach' }) }), { unscored: new Set([KEY]) });
      expect(nameOf(card({ pool: [] }), ctx))
        .toBe('Open Tonight Sunrise on the map, 06:41, Poor, not scored, nothing in reach');
    });

    it('treats a card with no pool field as an empty pool', () => {
      const view = heatCardView(card({ pool: undefined }), ctxOf(), false);
      expect(view.poolTotal).toBe(0);
    });

    describe('stood down', () => {
      const stoodCtx = (f, over = {}) => withFacts(f, {
        unscored: new Set([KEY]), stoodInFrame: () => [{ key: 'p' }], ...over,
      });

      it('is true for an unscored card with stood ground, a pool and an unrated pick inside the tier', () => {
        const view = heatCardView(card(), stoodCtx(facts({ best: best({ rating: null }) })), false);
        expect(view.bestStood).toBe(true);
        expect(view.accessibleName).toBe('Open Tonight Sunrise on the map, 06:41, Poor, '
          + 'ruled out by the weather — no place rated, 1 location ruled out by the weather');
      });

      it('is false when the pick is rated', () => {
        expect(heatCardView(card(), stoodCtx(facts({ best: best({ rating: 3 }) })), false).bestStood).toBe(false);
      });

      it('is false when the pick is beyond the tier', () => {
        expect(heatCardView(card(), stoodCtx(facts({ best: best({ rating: null, beyond: true }) })), false).bestStood)
          .toBe(false);
      });

      it('is false with an empty pool', () => {
        expect(heatCardView(card({ pool: [] }), stoodCtx(facts({ best: best({ rating: null }) })), false).bestStood)
          .toBe(false);
      });

      it('is false when the window is scored', () => {
        const ctx = withFacts(facts({ best: best({ rating: null }) }), { stoodInFrame: () => [{ key: 'p' }] });
        expect(heatCardView(card(), ctx, false).bestStood).toBe(false);
      });

      it('is false when nothing stood down', () => {
        const ctx = withFacts(facts({ best: best({ rating: null }) }), { unscored: new Set([KEY]) });
        expect(heatCardView(card(), ctx, false).bestStood).toBe(false);
      });

      it('says no Best clause and no sky at the place while the Best row says "stood down"', () => {
        const view = heatCardView(card(), stoodCtx(facts({ best: best({ rating: null, sky: 'CLEAR' }) })), false);
        expect(view.bestStood).toBe(true);
        expect(view.accessibleName).not.toContain('best Place 1');
        expect(view.accessibleName).not.toContain('at the best place');
      });
    });
  });

  describe('the sky, topics, warnings and clear line', () => {
    it('says the common sky with its share', () => {
      const ctx = withFacts(facts({ sky: { sky: 'HIGH_CLOUD', share: '2 of 3 places', short: '2 of 3' } }));
      expect(nameOf(card(), ctx)).toBe('Open Tonight Sunrise on the map, 06:41, Poor, high cloud at 2 of 3 places');
    });

    it('says each clocked topic at its own instant', () => {
      const ctx = withFacts(facts({
        topics: [{ badge: { type: 'LUNAR_ECLIPSE', label: 'Lunar eclipse', eventTime: '05:13' } }],
      }));
      expect(nameOf(card(), ctx)).toBe('Open Tonight Sunrise on the map, 06:41, Poor, Lunar eclipse at 05:13');
    });

    it('names each warning in full, and drops a warning with no level', () => {
      const ctx = ctxOf({
        cardWarnings: new Map([[KEY, [
          { level: 'YELLOW', weatherTypes: ['RAIN'], updated: true }, { level: null }, { level: 'AMBER' },
        ]]]),
      });
      const view = heatCardView(card(), ctx, false);
      expect(view.warningsHere).toHaveLength(3);
      expect(view.accessibleName).toBe(
        'Open Tonight Sunrise on the map, 06:41, Poor, Yellow warning of rain, updated, Amber warning',
      );
    });

    it('holds no warnings for an away card or a card the map does not hold', () => {
      const withWarn = ctxOf({ cardWarnings: new Map([[KEY, [{ level: 'RED' }]]]) });
      expect(heatCardView(card({ away: true }), withWarn, false).warningsHere).toStrictEqual([]);
      expect(heatCardView(card(), ctxOf(), false).warningsHere).toStrictEqual([]);
    });

    it('says the friendly clear line after the warnings, lower-case, by event', () => {
      expect(nameOf(card({ sunrise: true }), withFacts(facts({ clearLine: true }))))
        .toBe('Open Tonight Sunrise on the map, 06:41, Poor, not one for the camera, but a lovely clear morning');
      expect(nameOf(card({ sunrise: false }), withFacts(facts({ clearLine: true }))))
        .toBe('Open Tonight Sunrise on the map, 06:41, Poor, not one for the camera, but a lovely clear evening');
    });

    it('says none of the derived clauses on an away card', () => {
      const ctx = withFacts(facts({
        sky: { sky: 'CLEAR', share: '1 of 1', short: '1 of 1' },
        clearLine: true,
        topics: [{ badge: { type: 'LUNAR_ECLIPSE', label: 'Lunar eclipse', eventTime: '05:13' } }],
      }), { cardWarnings: new Map([[KEY, [{ level: 'RED' }]]]) });
      expect(nameOf(card({ away: true }), ctx)).toBe('Tonight Sunrise, 06:41, Poor');
    });
  });

  describe('the pick kinds', () => {
    it('says a best bet and an also-good pick', () => {
      expect(nameOf(card({ pickKind: 'best' }), ctxOf())).toBe('Open Tonight Sunrise on the map, 06:41, Poor, best bet');
      expect(nameOf(card({ pickKind: 'also' }), ctxOf())).toBe('Open Tonight Sunrise on the map, 06:41, Poor, also good');
    });

    it('says an away card\'s plain label with no door', () => {
      expect(nameOf(card({ away: true, label: 'Sat sunrise', time: '07:02' }), ctxOf())).toBe('Sat sunrise, 07:02, Poor');
    });

    it('leaves out a verdict label the card does not carry', () => {
      expect(nameOf(card({ verdictLabel: undefined }), ctxOf())).toBe('Open Tonight Sunrise on the map, 06:41');
    });
  });

  it('carries the card\'s derived facts through for the JSX', () => {
    const f = facts({ best: best() });
    const view = heatCardView(card(), withFacts(f), false);
    expect(view.facts).toBe(f);
    expect(view.poolTotal).toBe(2);
  });
});

describe('heatCardView — the week\'s best window', () => {
  const best = { date: '2026-10-05', eventType: 'SUNSET' };

  it('rings the card whose date and event are the served best window, and says so first in its name', () => {
    const c = card({ date: '2026-10-05', targetType: 'SUNSET', verdict: 'WORTH_IT', verdictLabel: 'Worth it' });
    const view = heatCardView(c, ctxOf({ bestWindow: best }), false);
    expect(view.bestWeek).toBe(true);
    expect(view.ringed).toBe(true);
    expect(view.className.split(' ')).toContain('wf-hc-bestweek');
    expect(view.className.split(' ')).not.toContain('wf-hc-bestquiet');
    expect(view.accessibleName.startsWith('Best this week, ')).toBe(true);
  });

  it.each(['MAYBE', 'STAND_DOWN', 'UNRATED'])(
    'a week\'s best that is %s keeps "Best this week" in its name and wears the grey ring, not the amber one', (verdict) => {
      const c = card({ date: '2026-10-05', targetType: 'SUNSET', verdict, pickKind: 'best' });
      const view = heatCardView(c, ctxOf({ bestWindow: best }), false);
      expect(view.bestWeek).toBe(true);
      expect(view.ringed).toBe(false);
      expect(view.className.split(' ')).not.toContain('wf-hc-bestweek');
      expect(view.className.split(' ')).toContain('wf-hc-bestquiet');
      expect(view.accessibleName.startsWith('Best this week, ')).toBe(true);
    },
  );

  it('says it once: a week-best card that is also the Best bet does not say "best bet" again', () => {
    const c = card({ date: '2026-10-05', targetType: 'SUNSET', pickKind: 'best' });
    const name = heatCardView(c, ctxOf({ bestWindow: best }), false).accessibleName;
    expect(name.match(/best/gi)).toHaveLength(1);
    const other = heatCardView(card({ date: '2026-10-06', targetType: 'SUNSET', pickKind: 'best' }), ctxOf({ bestWindow: best }), false);
    expect(other.accessibleName).toContain('best bet');
    expect(other.accessibleName).not.toContain('Best this week');
  });

  it.each(['WORTH_IT', 'MAYBE', 'STAND_DOWN', 'UNRATED'])(
    'gives neither ring to a %s card that is not the week\'s best', (verdict) => {
      const c = card({ date: '2026-10-06', targetType: 'SUNSET', verdict });
      expect(heatCardView(c, ctxOf({ bestWindow: best }), false).className).not.toMatch(/wf-hc-best(week|quiet)/);
    },
  );

  it('leaves every other card, an away cell and a strip with no best window plain', () => {
    const c = card({ date: '2026-10-05', targetType: 'SUNSET' });
    expect(heatCardView(card({ date: '2026-10-05', targetType: 'SUNRISE' }), ctxOf({ bestWindow: best }), false).bestWeek)
      .toBe(false);
    expect(heatCardView(card({ date: '2026-10-06', targetType: 'SUNSET' }), ctxOf({ bestWindow: best }), false).bestWeek)
      .toBe(false);
    expect(heatCardView({ ...c, away: true }, ctxOf({ bestWindow: best }), false).bestWeek).toBe(false);
    expect(heatCardView({ ...c, away: true }, ctxOf({ bestWindow: best }), false).className).not.toContain('wf-hc-bestquiet');
    const none = heatCardView(c, ctxOf({ bestWindow: null }), false);
    expect(none.className).not.toContain('wf-hc-bestquiet');
    expect(none.bestWeek).toBe(false);
    expect(none.className).not.toContain('wf-hc-bestweek');
    expect(none.accessibleName).not.toContain('Best this week');
  });
});
