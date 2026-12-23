import { describe, it, expect } from 'vitest';
import { buildRegionJumpRows } from '../utils/mapJumpRows.js';
import { EVENT_KIND } from '../utils/mapEvents.js';
import { buildJumpRows } from '../utils/regionsJump.js';

const DATE = '2026-01-15';
const SPOTS = [
  { name: 'Kelso', regionName: 'Borders' },
  { name: 'Alnwick', regionName: 'Northumberland' },
];
const rows = (over = {}) => buildRegionJumpRows({
  activeMapEvent: { kind: EVENT_KIND.ASTRO, date: DATE },
  astroConditionsByDate: new Map([[DATE, [{ locationName: 'Kelso', stars: 4 }]]]),
  auroraNightRows: new Map([[DATE, [{ locationName: 'Kelso', stars: 2 }]]]),
  heat: { spots: SPOTS },
  regionBestIndex: null,
  activeDriveMap: null,
  jumpMenuRows: [],
  ...over,
}).jumpRows;
const best = (list, name) => list.find((row) => row.name === name).bestRating;

describe('buildRegionJumpRows', () => {
  it('lists the regions of the whole catalogue', () => {
    expect(rows().map((r) => r.name).sort()).toEqual(
      buildJumpRows({ spots: SPOTS, driveMap: null, bestRatingFor: () => null }).map((r) => r.name).sort(),
    );
  });

  it('scores an astro night from the astro rows', () => {
    expect(best(rows(), 'Borders')).toBe(4);
  });

  it('scores an aurora night from the aurora rows', () => {
    const list = rows({ activeMapEvent: { kind: EVENT_KIND.AURORA, date: DATE } });
    expect(best(list, 'Borders')).toBe(2);
  });

  it('gives the High water row no score', () => {
    const list = rows({ activeMapEvent: { kind: EVENT_KIND.HW, date: DATE } });
    expect(best(list, 'Borders')).toBeNull();
  });

  it('gives no score with no window on screen', () => {
    expect(best(rows({ activeMapEvent: null }), 'Borders')).toBeNull();
  });

  it('scores a solar window from the served region best', () => {
    const list = rows({
      activeMapEvent: { kind: EVENT_KIND.SOLAR, date: DATE, eventType: 'SUNSET' },
      regionBestIndex: new Map([[`${DATE}|SUNSET|Northumberland`, 5]]),
    });
    expect(best(list, 'Northumberland')).toBe(5);
  });

  it("takes the menu rows' order", () => {
    const list = rows({ jumpMenuRows: [{ name: 'Northumberland', shaped: true }, { name: 'Borders', shaped: true }] });
    expect(list.map((r) => r.name)).toEqual(['Northumberland', 'Borders']);
  });
});
