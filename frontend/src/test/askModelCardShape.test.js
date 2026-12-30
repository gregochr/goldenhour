import { describe, it, expect } from 'vitest';
import { buildPickCards } from '../utils/askModel.js';
import {
  astroRow, auroraRow, briefing, nightPick, pick,
} from './askFixtures.js';

/** The exact field list of a card: a missing field, an extra one or a different order is a change. */

const LEAD = ['rank', 'locationId', 'name', 'regionName', 'date', 'targetType', 'windowId', 'windowKey', 'why'];

const NIGHTS = {
  astro: new Map([['2026-10-05', [astroRow()]]]),
  aurora: new Map([['2026-10-05', [auroraRow()]]]),
  canSeeAurora: true,
  todayStr: '2026-10-05',
};

describe('buildPickCards — the fields of a card', () => {
  it('lists a solar card’s fields in order', () => {
    const [card] = buildPickCards([pick()], briefing().days, null);

    expect(Object.keys(card)).toEqual([
      ...LEAD, 'rating', 'verdict', 'verdictLabel', 'eventTime', 'eventInstant', 'summary', 'dayWord',
      'shortWindow', 'driveMinutes', 'driveLabel', 'walkMinutes', 'tide', 'label',
    ]);
  });

  it('lists a night card’s fields in order', () => {
    const [card] = buildPickCards([nightPick()], [], null, NIGHTS);

    expect(Object.keys(card)).toEqual([
      ...LEAD, 'rating', 'verdict', 'verdictLabel', 'night', 'kind', 'nightWord', 'astroStars', 'auroraStars',
      'nightStart', 'nightEnd', 'nightWindow', 'bortle', 'moon', 'clearSky', 'eventTime', 'eventInstant',
      'summary', 'dayWord', 'shortWindow', 'driveMinutes', 'driveLabel', 'walkMinutes', 'tide', 'label',
    ]);
  });

  it('takes the Bortle class from the pick’s own row before the other kind’s', () => {
    const nights = {
      ...NIGHTS,
      astro: new Map([['2026-10-05', [astroRow({ bortleClass: 2 })]]]),
      aurora: new Map([['2026-10-05', [auroraRow({ bortleClass: 6 })]]]),
    };

    const [card] = buildPickCards([nightPick({ targetType: 'AURORA' })], [], null, nights);

    expect(card.bortle).toBe(6);
  });

  it('takes the night’s times from the pick’s own row when it has a start', () => {
    const nights = {
      ...NIGHTS,
      aurora: new Map([['2026-10-05', [auroraRow({ nightStart: '2026-10-05T20:00:00' })]]]),
    };

    const [card] = buildPickCards([nightPick({ targetType: 'AURORA' })], [], null, nights);

    expect(card.nightStart).toBe('2026-10-05T20:00:00');
  });
});
