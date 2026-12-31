import { describe, it, expect } from 'vitest';
import { bestReachLine, verdictBeyondReach } from '../utils/bestReachLine.js';
import { REST_LINES } from '../utils/restLine.js';
import { VERDICT_WORDS } from '../utils/verdictWords.js';

const EVENT = '2026-06-10T04:30:00Z';

/** A card in the "beyond reach" state: rated verdict, measured reach, a pool with nothing rated. */
function beyondCard(over = {}) {
  return {
    hotRegionName: 'Northumberland',
    verdictMean: 4.1,
    verdict: 'WORTH_IT',
    reachMeasured: true,
    reachLimitMinutes: 45,
    pool: [{ rating: null }],
    reachFarRemoved: 3,
    reachUnroutableRemoved: 0,
    ...over,
  };
}

describe('bestReachLine — a served best place', () => {
  const best = {
    regionName: 'Lake District',
    locationName: 'Buttermere',
    locationId: 42,
    rating: 4,
    driveMinutes: 40,
    solarEventTime: EVENT,
    sky: 'CLEAR',
    tideAligned: false,
    tideGood: false,
    tideState: 'HIGH',
  };

  it('joins region, drive and leave time in the title and the spoken sentence', () => {
    const line = bestReachLine({ bestReach: best });
    expect(line).toEqual({
      rating: 4,
      standout: false,
      label: null,
      locationId: 42,
      value: 'Buttermere',
      muted: false,
      sky: 'CLEAR',
      title: 'Lake District, 40 min, leave 04:30',
      tideGood: false,
      tideState: null,
      spoken: 'best Buttermere, Worth it, Lake District, 40 min, leave 04:30',
      spokenRest: ['Lake District', '40 min', 'leave 04:30'],
    });
  });

  it('says the word of a low rating, and marks no Standout', () => {
    const line = bestReachLine({ bestReach: { ...best, rating: 1 } });
    expect(line.spoken).toBe('best Buttermere, Poor, Lake District, 40 min, leave 04:30');
    expect(line.standout).toBe(false);
  });

  it('marks a 5 as Standout and says both', () => {
    const line = bestReachLine({ bestReach: { ...best, rating: 5 } });
    expect(line.standout).toBe(true);
    expect(line.spoken).toBe('Standout: Buttermere, Worth it, Lake District, 40 min, leave 04:30');
  });

  it.each([[5, '5 stars'], [1, '1 star']])('says %s as %s where the window speaks stars, with no Standout', (rating, stars) => {
    const line = bestReachLine({ bestReach: { ...best, rating } }, undefined, { words: false });
    expect(line.standout).toBe(false);
    expect(line.spoken).toBe(`best Buttermere, ${stars}, Lake District, 40 min, leave 04:30`);
  });

  it('drops the drive and leave parts when the reader has no drive time', () => {
    const line = bestReachLine({
      bestReach: { ...best, driveMinutes: null, locationId: undefined, sky: undefined },
    });
    expect(line.title).toBe('Lake District');
    expect(line.spoken).toBe('best Buttermere, Worth it, Lake District');
    expect(line.locationId).toBeNull();
    expect(line.sky).toBeNull();
  });

  it('has a null title when no part exists at all', () => {
    const line = bestReachLine({
      bestReach: { ...best, regionName: null, driveMinutes: null },
    });
    expect(line.title).toBeNull();
  });

  it('names the matched tide state in the title and the spoken sentence when the tide is aligned', () => {
    const line = bestReachLine({ bestReach: { ...best, tideAligned: true, tideGood: true, tideState: 'LOW' } });
    expect(line.tideGood).toBe(true);
    expect(line.tideState).toBe('LOW');
    expect(line.title).toBe('Lake District, 40 min, leave 04:30, low water — the water it wants');
    expect(line.spoken).toBe(
      'best Buttermere, Worth it, Lake District, 40 min, leave 04:30, low water, right here',
    );
  });

  it('uses the state-blind clause when the aligned tide has no known state word', () => {
    const line = bestReachLine({ bestReach: { ...best, tideAligned: true, tideGood: true, tideState: null } });
    expect(line.tideState).toBeNull();
    expect(line.title).toBe('Lake District, 40 min, leave 04:30');
    expect(line.spoken).toBe(
      'best Buttermere, Worth it, Lake District, 40 min, leave 04:30, the tide is right here',
    );
  });

  it.each([[false], [null], [undefined]])('reads tideGood %s as no tide mark at all', (value) => {
    const line = bestReachLine({ bestReach: { ...best, tideAligned: value, tideGood: value, tideState: 'MID' } });
    expect(line.tideGood).toBe(false);
    expect(line.tideState).toBeNull();
    expect(line.title).not.toMatch(/water|tide/);
    expect(line.spoken).not.toMatch(/water|tide/);
  });
});

describe('bestReachLine — a withheld pick', () => {
  it('says "within reach" when the reader has a measured drive', () => {
    expect(bestReachLine({ bestReachWithheld: true, reachMeasured: true, reachLimitMinutes: 45 })).toEqual({
      rating: null,
      label: 'Best',
      value: 'no clear pick',
      muted: true,
      title: 'The highest rating within reach is well above every place around it, so none is named.',
      tideGood: false,
      tideState: null,
      spoken: 'Best, no clear pick: the top rating within reach is well above the places around it',
    });
  });

  it('drops "within reach" when the drive is unmeasured', () => {
    const line = bestReachLine({ bestReachWithheld: true, reachMeasured: false });
    expect(line.title).toBe('The highest rating here is well above every place around it, so none is named.');
    expect(line.spoken).toBe('Best, no clear pick: the top rating here is well above the places around it');
  });

  it('drops "within reach" under Any, however measured the drive is', () => {
    const line = bestReachLine({ bestReachWithheld: true, reachMeasured: true, reachLimitMinutes: null });
    expect(line.title).toBe('The highest rating here is well above every place around it, so none is named.');
    expect(line.spoken).toBe('Best, no clear pick: the top rating here is well above the places around it');
  });

  it('wins over the beyond-reach line', () => {
    const line = bestReachLine(beyondCard({ bestReachWithheld: true }));
    expect(line.value).toBe('no clear pick');
  });
});

describe('bestReachLine — a body shaped by the reader sub-regions', () => {
  it('omits the row (null) when the pool is empty', () => {
    expect(bestReachLine({ picksScoped: true, pool: [] })).toBeNull();
  });

  it('omits the row when an emptied pool may not be spoken for', () => {
    expect(bestReachLine({ picksScoped: true, emptyPicksRow: false, pool: [] })).toBeNull();
  });

  it('says nothing is rated in the sub-regions when the card may speak for an empty pool', () => {
    expect(bestReachLine({ picksScoped: true, emptyPicksRow: true, pool: [], targetType: 'SUNRISE' })).toEqual({
      rating: null,
      label: 'Best',
      value: 'Nothing rated in your sub-regions',
      muted: true,
      title: null,
      tideGood: false,
      tideState: null,
      spoken: 'best, Nothing rated in your sub-regions',
    });
  });

  it('omits the row when there is no pool at all', () => {
    expect(bestReachLine({ picksScoped: true })).toBeNull();
  });

  it('says none of the sub-regions is rated for a sunrise', () => {
    expect(bestReachLine({ picksScoped: true, pool: [{ rating: null }], targetType: 'SUNRISE' })).toEqual({
      rating: null,
      label: 'Best',
      value: 'None of your sub-regions are rated for this sunrise yet.',
      muted: true,
      title: null,
      tideGood: false,
      tideState: null,
      spoken: 'best, None of your sub-regions are rated for this sunrise yet.',
    });
  });

  it('says sunset for any other target type', () => {
    const line = bestReachLine({ picksScoped: true, pool: [{ rating: null }], targetType: 'SUNSET' });
    expect(line.value).toBe('None of your sub-regions are rated for this sunset yet.');
  });

  it('never says beyond reach, whatever the reach fields hold', () => {
    const line = bestReachLine(beyondCard({ picksScoped: true }));
    expect(line.value).toBe('None of your sub-regions are rated for this sunset yet.');
  });
});

describe('bestReachLine — the beyond-reach line gates', () => {
  it('is not claimed on an away window', () => {
    expect(bestReachLine(beyondCard({ away: true })).value).toBe('not scored yet');
  });

  it('is not claimed without a region name', () => {
    expect(bestReachLine(beyondCard({ hotRegionName: null })).value).toBe('not scored yet');
  });

  it('is not claimed without a region mean', () => {
    expect(bestReachLine(beyondCard({ verdictMean: null })).value).toBe('not scored yet');
  });

  it('is not claimed when the drive is unmeasured', () => {
    expect(bestReachLine(beyondCard({ reachMeasured: false })).value).toBe('not scored yet');
  });

  it('is not claimed under the Any tier', () => {
    expect(bestReachLine(beyondCard({ reachLimitMinutes: null })).value).toBe('not scored yet');
  });

  it('is not claimed on an empty pool', () => {
    expect(bestReachLine(beyondCard({ pool: [] })).value).toBe('nothing to show');
  });

  it('is not claimed when the pool has a rated place', () => {
    expect(bestReachLine(beyondCard({ pool: [{ rating: 3 }] })).value).toBe('not scored yet');
  });
});

describe('verdictBeyondReach — called directly', () => {
  it('returns null for a shaped (picks-scoped) body even when every reach condition holds', () => {
    expect(verdictBeyondReach(beyondCard({ picksScoped: true }))).toBeNull();
  });

  it('returns null for a missing card', () => {
    expect(verdictBeyondReach(undefined)).toBeNull();
  });

  it('returns the line for a card in the state', () => {
    expect(verdictBeyondReach(beyondCard()).value).toBe('Nearest: Northumberland, beyond 45 min');
  });
});

describe('bestReachLine — beyond reach, with only far places removed', () => {
  it('names the region, the tier and the far removals on an unscoped card', () => {
    expect(bestReachLine(beyondCard())).toEqual({
      rating: null,
      label: null,
      value: 'Nearest: Northumberland, beyond 45 min',
      muted: false,
      beyond: true,
      title: "The verdict is Northumberland's, and its rated places are all further than 45 min away",
      tideGood: false,
      tideState: null,
      spoken: 'nearest Northumberland, beyond 45 min',
    });
  });

  it('formats a long tier in hours and minutes', () => {
    const line = bestReachLine(beyondCard({ reachLimitMinutes: 90 }));
    expect(line.value).toBe('Nearest: Northumberland, beyond 1h 30min');
  });

  it('does not claim a verdict for an UNRATED word', () => {
    const line = bestReachLine(beyondCard({ verdict: 'UNRATED' }));
    expect(line.title).toBe('Too few rated in Northumberland to call it, and its rated places are all further than 45 min away');
  });

  it('names the region-wide verdict on a scoped card', () => {
    const line = bestReachLine(beyondCard({
      verdictScope: 'IN_REACH',
      regionHotRegionName: 'Lake District',
      regionVerdictMean: 3.9,
      regionVerdict: 'MAYBE',
      verdictMean: null,
    }));
    expect(line.value).toBe('Nearest: Lake District, beyond 45 min');
    expect(line.title).toBe(`Lake District is ${VERDICT_WORDS.MAYBE}; its rated places are beyond 45 min`);
    expect(line.spoken).toBe('nearest Lake District, beyond 45 min');
  });

  it('falls back to the AWAITING word for an unknown scoped verdict', () => {
    const line = bestReachLine(beyondCard({
      verdictScope: 'IN_REACH',
      regionHotRegionName: 'Lake District',
      regionVerdictMean: 3.9,
      regionVerdict: 'SOMETHING_NEW',
    }));
    expect(line.title).toBe('Lake District is Not scored; its rated places are beyond 45 min');
  });

  it('says too few rated on a scoped card with an UNRATED region verdict', () => {
    const line = bestReachLine(beyondCard({
      verdictScope: 'IN_REACH',
      regionHotRegionName: 'Lake District',
      regionVerdictMean: 3.9,
      regionVerdict: 'UNRATED',
    }));
    expect(line.title).toBe('Too few rated in Lake District to call it; its rated places are beyond 45 min');
  });

  it('is not claimed on a scoped card whose region-wide mean is missing', () => {
    const line = bestReachLine(beyondCard({
      verdictScope: 'IN_REACH',
      regionHotRegionName: 'Lake District',
      regionVerdictMean: null,
    }));
    expect(line.value).toBe('not scored yet');
  });
});

describe('bestReachLine — beyond reach, with unroutable places removed', () => {
  it('says only "no route from home" when nothing was far', () => {
    const line = bestReachLine(beyondCard({ reachFarRemoved: 0, reachUnroutableRemoved: 2 }));
    expect(line.value).toBe('Nearest: Northumberland, no route from home');
    expect(line.title).toBe("The verdict is Northumberland's, and its rated places have no route from home");
    expect(line.spoken).toBe('nearest Northumberland, no route from home');
    expect(line.beyond).toBe(true);
  });

  it('says both when some were far and some had no route, from a named origin', () => {
    const line = bestReachLine(beyondCard({
      reachFarRemoved: 1, reachUnroutableRemoved: 2, reachOriginName: 'the base',
    }));
    expect(line.value).toBe('Nearest: Northumberland, beyond 45 min / no route from the base');
    expect(line.title).toBe(
      "The verdict is Northumberland's, and its rated places are all further than 45 min away or have no route from the base",
    );
    expect(line.spoken).toBe('nearest Northumberland, beyond 45 min / no route from the base');
  });

  it('returns the whole line shape for the no-route case', () => {
    expect(bestReachLine(beyondCard({ reachFarRemoved: 0, reachUnroutableRemoved: 2 }))).toEqual({
      rating: null,
      label: null,
      value: 'Nearest: Northumberland, no route from home',
      muted: false,
      beyond: true,
      title: "The verdict is Northumberland's, and its rated places have no route from home",
      tideGood: false,
      tideState: null,
      spoken: 'nearest Northumberland, no route from home',
    });
  });

  it('treats a missing pool as empty, so the line is not claimed', () => {
    expect(bestReachLine(beyondCard({ pool: undefined })).value).toBe('nothing to show');
  });

  it('treats missing far and unroutable counts as zero', () => {
    const line = bestReachLine(beyondCard({ reachFarRemoved: undefined, reachUnroutableRemoved: undefined }));
    expect(line.value).toBe('Nearest: Northumberland, beyond 45 min');
  });

  it('scoped, no route only', () => {
    const line = bestReachLine(beyondCard({
      verdictScope: 'IN_REACH',
      regionHotRegionName: 'Lake District',
      regionVerdictMean: 3.9,
      regionVerdict: 'WORTH_IT',
      reachFarRemoved: 0,
      reachUnroutableRemoved: 1,
    }));
    expect(line.title).toBe(`Lake District is ${VERDICT_WORDS.WORTH_IT}; its rated places have no route from home`);
    expect(line.value).toBe('Nearest: Lake District, no route from home');
  });

  it('scoped, mixed', () => {
    const line = bestReachLine(beyondCard({
      verdictScope: 'IN_REACH',
      regionHotRegionName: 'Lake District',
      regionVerdictMean: 3.9,
      regionVerdict: 'WORTH_IT',
      reachFarRemoved: 2,
      reachUnroutableRemoved: 1,
    }));
    expect(line.title).toBe(`Lake District is ${VERDICT_WORDS.WORTH_IT}; its rated places are beyond 45 min or have no route from home`);
  });

  it('unscoped, UNRATED lead, mixed', () => {
    const line = bestReachLine(beyondCard({ verdict: 'UNRATED', reachFarRemoved: 2, reachUnroutableRemoved: 1 }));
    expect(line.title).toBe(
      'Too few rated in Northumberland to call it, and its rated places are all further than 45 min away or have no route from home',
    );
  });

  it('unscoped, UNRATED lead, no route only', () => {
    const line = bestReachLine(beyondCard({ verdict: 'UNRATED', reachFarRemoved: 0, reachUnroutableRemoved: 1 }));
    expect(line.title).toBe('Too few rated in Northumberland to call it, and its rated places have no route from home');
  });
});

describe('bestReachLine — an empty or unrated pool', () => {
  it('says "nothing in reach" when the reach tier acted and the pool is empty', () => {
    const card = { pool: [], reachMeasured: true, reachLimitMinutes: 45, reachTotal: 3 };
    expect(bestReachLine(card)).toEqual({
      rating: null,
      label: 'Best',
      value: 'nothing in reach',
      muted: true,
      title: null,
      tideGood: false,
      tideState: null,
      spoken: 'best, nothing in reach',
    });
  });

  it.each([
    ['the drive is unmeasured', { reachMeasured: false, reachLimitMinutes: 45, reachTotal: 3 }],
    ['the tier is Any', { reachMeasured: true, reachLimitMinutes: null, reachTotal: 3 }],
    ['there was nothing to gate', { reachMeasured: true, reachLimitMinutes: 45, reachTotal: 0 }],
    ['the total is missing', { reachMeasured: true, reachLimitMinutes: 45 }],
  ])('says "nothing to show" when %s', (_name, reach) => {
    const line = bestReachLine({ pool: [], ...reach });
    expect(line.value).toBe('nothing to show');
    expect(line.spoken).toBe('best, nothing to show');
  });

  it('says "nothing to show" for a missing pool', () => {
    expect(bestReachLine({}).value).toBe('nothing to show');
  });

  it('says "nothing to show" for a missing card', () => {
    expect(bestReachLine(undefined).spoken).toBe('best, nothing to show');
  });

  it('says "not scored yet" for a pool with places and none rated', () => {
    expect(bestReachLine({ pool: [{ rating: null }] })).toEqual({
      rating: null,
      label: 'Best',
      value: 'not scored yet',
      muted: true,
      title: null,
      tideGood: false,
      tideState: null,
      spoken: 'best, not scored yet',
    });
  });
});

describe('bestReachLine — a changeable window (changeable-plan.md)', () => {
  const changeable = (over = {}) => ({ pool: [], blankedReason: 'CHANGEABLE', ...over });

  it('says "wait and see" for an empty pool, muted, with a plain title and spoken form', () => {
    expect(bestReachLine(changeable(), [])).toEqual({
      rating: null,
      label: 'Best',
      value: 'wait and see',
      muted: true,
      title: 'Rated once the pattern settles',
      tideGood: false,
      tideState: null,
      spoken: 'best, wait and see',
    });
  });

  it('says it with no topics argument too (no rest-line topic test applies)', () => {
    expect(bestReachLine(changeable()).value).toBe('wait and see');
  });

  it('keeps "nothing in reach" when the reach tier acted', () => {
    const line = bestReachLine(changeable({ reachMeasured: true, reachLimitMinutes: 45, reachTotal: 3 }), []);
    expect(line.value).toBe('nothing in reach');
    expect(line.title).toBeNull();
  });

  it('keeps "nothing to show" beyond the horizon (NOT_ATTEMPTED)', () => {
    const line = bestReachLine(changeable({ blankedReason: 'NOT_ATTEMPTED' }), []);
    expect(line.value).toBe('nothing to show');
    expect(line.spoken).toBe('best, nothing to show');
  });

  it('does not touch a pool that has places with nothing rated', () => {
    expect(bestReachLine(changeable({ pool: [{ rating: null }] }), []).value).toBe('not scored yet');
  });
});

describe('bestReachLine — the rest line (rest-line-plan.md)', () => {
  const standDown = (over = {}) => ({
    pool: [], date: '2026-12-20', targetType: 'SUNRISE', blankedReason: 'STOOD_DOWN', blankedSky: 'RAIN', ...over,
  });
  const row = (type) => ({ badge: { type } });

  it('says a rest line for a STOOD_DOWN card, muted, with a plain title and spoken form', () => {
    const line = bestReachLine(standDown(), []);
    expect(REST_LINES.WET.SUNRISE).toContain(line.value);
    expect(line).toEqual({
      rating: null,
      label: 'Best',
      value: line.value,
      muted: true,
      title: 'Ruled out by the weather',
      tideGood: false,
      tideState: null,
      spoken: `best, ${line.value}`,
    });
  });

  it('says a murk line for a FOG card, with the fog title', () => {
    const line = bestReachLine(standDown({ blankedReason: 'FOG', blankedSky: 'RAIN' }), []);
    expect(REST_LINES.MURK.SUNRISE).toContain(line.value);
    expect(line.title).toBe('Ruled out by fog');
  });

  it('keeps "nothing in reach" when the reach tier acted', () => {
    const line = bestReachLine(standDown({ reachMeasured: true, reachLimitMinutes: 45, reachTotal: 3 }), []);
    expect(line.value).toBe('nothing in reach');
    expect(line.title).toBeNull();
  });

  it.each(['INVERSION', 'AURORA', 'MIST'])('keeps "nothing to show" under a visible %s topic', (type) => {
    expect(bestReachLine(standDown(), [row(type)]).value).toBe('nothing to show');
    expect(bestReachLine(standDown(), [row('SPRING_TIDE'), row(type)]).spoken).toBe('best, nothing to show');
  });

  it('still says the line under only a spring or king tide topic', () => {
    const line = bestReachLine(standDown(), [row('SPRING_TIDE'), row('KING_TIDE')]);
    expect(REST_LINES.WET.SUNRISE).toContain(line.value);
  });

  it('fails closed when the topics are not passed', () => {
    expect(bestReachLine(standDown()).value).toBe('nothing to show');
  });

  it.each([
    ['NOT_ATTEMPTED', 'NOT_ATTEMPTED'],
    ['FAILED', 'FAILED'],
    ['no reason', null],
  ])('leaves a %s card unchanged', (_name, blankedReason) => {
    const line = bestReachLine(standDown({ blankedReason }), []);
    expect(line.value).toBe('nothing to show');
    expect(line.title).toBeNull();
  });

  it('does not touch a pool that has places with nothing rated', () => {
    expect(bestReachLine(standDown({ pool: [{ rating: null }] }), []).value).toBe('not scored yet');
  });

  it('draws no rest line on a shaped (Lite) body: an empty pool draws no row at all', () => {
    expect(bestReachLine(standDown({ picksScoped: true }), [])).toBeNull();
  });
});

describe('bestReachLine — This week\'s card says a place in stars (placeStars)', () => {
  const card = (rating) => ({ bestReach: { locationName: 'Hasty Bank', regionName: 'North York Moors', rating } });

  it.each([
    [4, 'best place Hasty Bank, 4 stars, North York Moors'],
    [1, 'best place Hasty Bank, 1 star, North York Moors'],
    [5, 'standout place Hasty Bank, 5 stars, North York Moors'],
  ])('carries %i and says it in stars', (rating, spoken) => {
    const line = bestReachLine(card(rating), undefined, { placeStars: true });
    expect(line.stars).toBe(rating);
    expect(line.spoken).toBe(spoken);
  });

  it('leaves the map\'s line in words, with no stars carried', () => {
    const line = bestReachLine(card(4));
    expect(line).not.toHaveProperty('stars');
    expect(line.spoken).toBe('best Hasty Bank, Worth it, North York Moors');
  });
});

