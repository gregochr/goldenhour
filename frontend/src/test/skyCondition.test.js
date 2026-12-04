import { describe, it, expect } from 'vitest';
import {
  SKY_LABEL, SKY_ORDER, WET_SKIES, clearLineSpoken, clearLineText, commonSky, showsClearLine, skyPhrase,
} from '../utils/skyCondition.js';

/**
 * The client's share of the sky symbols (docs/engineering/sky-symbols-plan.md, SK2): the card's most common sky and its
 * share, and the friendly clear-morning line's predicate. What breaks if these fail: a card that hides rain behind a
 * tie, overstates "a tenth of three places", or tells a rated-Poor, wet or unsettled morning it is "a lovely clear one".
 */

const spots = (...skies) => skies.map((sky) => ({ sky }));
const repeat = (sky, n) => Array.from({ length: n }, () => ({ sky }));

describe('the twin of the server\'s SkyCondition order', () => {
  it('pins the 14 values in the server\'s declaration order (wet before dry, then fog, then the cloud ladder)', () => {
    expect(SKY_ORDER).toEqual([
      'THUNDER', 'SNOW', 'SLEET', 'RAIN', 'SHOWERS', 'DRIZZLE', 'FOG', 'MIST',
      'HIGH_CLOUD', 'CLEAR', 'MOSTLY_CLEAR', 'PARTLY_CLOUDY', 'CLOUDY', 'OVERCAST',
    ]);
  });

  it('pins the wet skies and gives every sky a word', () => {
    expect(WET_SKIES).toEqual(['DRIZZLE', 'SHOWERS', 'RAIN', 'SLEET', 'SNOW', 'THUNDER']);
    expect(Object.keys(SKY_LABEL).sort()).toEqual([...SKY_ORDER].sort());
    SKY_ORDER.forEach((sky) => expect(SKY_LABEL[sky]).toBeTruthy());
  });
});

describe('commonSky', () => {
  it('is null for no pool, no places with a sky, or only unknown skies', () => {
    expect(commonSky(null)).toBeNull();
    expect(commonSky([])).toBeNull();
    expect(commonSky(spots(null, undefined))).toBeNull();
    expect(commonSky(spots('SUNNY', 42))).toBeNull();
  });

  it('is the mode of the non-null skies', () => {
    expect(commonSky(spots('CLEAR', 'CLOUDY', 'CLEAR', null)))
      .toMatchObject({ sky: 'CLEAR', count: 2, total: 3 });
  });

  it('breaks a tie to the earlier sky in the server order, so a tie never hides rain', () => {
    expect(commonSky(spots('CLEAR', 'RAIN', 'CLEAR', 'RAIN')).sky).toBe('RAIN');
    expect(commonSky(spots('OVERCAST', 'CLOUDY')).sky).toBe('CLOUDY');
    expect(commonSky(spots('CLEAR', 'HIGH_CLOUD')).sky).toBe('HIGH_CLOUD');
  });

  it('reads the share in tenths from ten places up, rounded', () => {
    expect(commonSky([...repeat('CLEAR', 9), ...repeat('CLOUDY', 1)]).share).toBe('9 in 10 places');
    // 6 of 11 is 5.45 tenths, 7 of 12 is 5.83.
    expect(commonSky([...repeat('CLEAR', 6), ...repeat('CLOUDY', 5)]).share).toBe('5 in 10 places');
    expect(commonSky([...repeat('CLEAR', 7), ...repeat('CLOUDY', 5)]).share).toBe('6 in 10 places');
    expect(commonSky(repeat('CLEAR', 129)).share).toBe('10 in 10 places');
  });

  it('never says "10 in 10" while one place disagrees (19 clear and 1 rain caps at 9)', () => {
    const answer = commonSky([...repeat('CLEAR', 19), ...repeat('RAIN', 1)]);
    expect(answer).toMatchObject({ sky: 'CLEAR', share: '9 in 10 places', short: '9 in 10' });
    expect(commonSky([...repeat('CLEAR', 99), ...repeat('CLOUDY', 1)]).short).toBe('9 in 10');
  });

  it('prints the share without its noun and speaks it with it', () => {
    expect(commonSky(repeat('CLEAR', 10))).toMatchObject({ short: '10 in 10', share: '10 in 10 places' });
    expect(commonSky(spots('CLEAR', 'CLEAR', 'CLOUDY'))).toMatchObject({ short: '2 of 3', share: '2 of 3 places' });
  });

  it('counts only the places that HAVE a sky in the share', () => {
    expect(commonSky([...repeat('CLEAR', 9), ...repeat('CLOUDY', 1), ...repeat(null, 40)]).share)
      .toBe('9 in 10 places');
  });

  it('says "N of M places" under ten places, never a tenth of three', () => {
    expect(commonSky(spots('CLEAR', 'CLEAR', 'CLOUDY')).share).toBe('2 of 3 places');
    expect(commonSky([...repeat('CLEAR', 7), ...repeat('CLOUDY', 2)]).share).toBe('7 of 9 places');
    expect(commonSky(spots('MIST')).share).toBe('1 of 1 place');
  });
});

describe('showsClearLine (the friendly clear-morning line)', () => {
  const poor = { verdict: 'STAND_DOWN', away: false, blankedReason: null };
  const clearPool = repeat('CLEAR', 10);
  const line = (card, pool) => showsClearLine(card, commonSky(pool), pool);

  it('shows on a rated Poor card whose places are clear and dry', () => {
    expect(line(poor, clearPool)).toBe(true);
    expect(line({ verdict: 'STAND_DOWN' }, repeat('MOSTLY_CLEAR', 4))).toBe(true);
  });

  it('never shows on Maybe, Worth it or an unrated verdict', () => {
    ['MAYBE', 'WORTH_IT', 'UNRATED', 'AWAITING'].forEach((verdict) => {
      expect(line({ ...poor, verdict }, clearPool), verdict).toBe(false);
    });
  });

  it('never shows with a wet place anywhere in the pool, even one among nine clear', () => {
    WET_SKIES.forEach((wet) => {
      expect(line(poor, [...repeat('CLEAR', 9), { sky: wet }]), wet).toBe(false);
    });
  });

  it('never shows on a blanked card (it says "unsettled" or "fog"), an away day or a null card', () => {
    expect(line({ ...poor, blankedReason: 'STOOD_DOWN' }, clearPool)).toBe(false);
    expect(line({ ...poor, away: true }, clearPool)).toBe(false);
    expect(showsClearLine(null, commonSky(clearPool), clearPool)).toBe(false);
  });

  it('needs a clear or mostly clear common sky', () => {
    ['PARTLY_CLOUDY', 'CLOUDY', 'OVERCAST', 'HIGH_CLOUD', 'MIST', 'FOG'].forEach((sky) => {
      expect(line(poor, repeat(sky, 10)), sky).toBe(false);
    });
    expect(line(poor, [])).toBe(false);
    expect(showsClearLine(poor, null, null)).toBe(false);
  });
});

describe('the words', () => {
  it('says the line for a morning and an evening', () => {
    expect(clearLineText(true)).toBe('Not one for the camera, but a lovely clear morning.');
    expect(clearLineText(false)).toBe('Not one for the camera, but a lovely clear evening.');
  });

  it('speaks the line lower-case with no full stop', () => {
    expect(clearLineSpoken(true)).toBe('not one for the camera, but a lovely clear morning');
    expect(clearLineSpoken(false)).toBe('not one for the camera, but a lovely clear evening');
  });

  it('adds "sky" to the cloud-ladder skies only', () => {
    expect(skyPhrase('CLEAR')).toBe('clear sky');
    expect(skyPhrase('HIGH_CLOUD')).toBe('high cloud');
    expect(skyPhrase('RAIN')).toBe('rain');
    expect(skyPhrase('FOG')).toBe('fog');
  });
});

describe('commonSky and showsClearLine: a hole in the pool', () => {
  it('counts past a missing spot instead of throwing', () => {
    expect(commonSky([null, { sky: 'RAIN' }, undefined])).toMatchObject({ sky: 'RAIN', count: 1, total: 1 });
  });

  it('prints the clear line past a missing spot in the pool', () => {
    expect(showsClearLine({ verdict: 'STAND_DOWN' }, { sky: 'CLEAR' }, [null, { sky: 'CLEAR' }])).toBe(true);
  });
});
