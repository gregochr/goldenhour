import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildMapList } from '../utils/mapList.js';
import { foreignModalOver } from '../utils/mapForeignModal.js';

vi.mock('../utils/mapForeignModal.js', () => ({ foreignModalOver: vi.fn() }));

const spot = (id, rating) => ({ locationId: id, locationName: `Place ${id}`, rating });
const place = (id, over = {}) => ({ id, name: `Place ${id}`, bortleClass: 7, ...over });
const card = { key: 'w1', allSpots: [spot(1, 4), spot(2, 2), spot(3, 5)], reachMeasured: true };

function list(over = {}) {
  const args = {
    heatOffered: true,
    heatArea: false,
    heat: { areaSpots: [{ id: 1 }] },
    typeFiltered: [place(1), place(2), place(3, { bortleClass: 2 })],
    focusLensNames: null,
    darkSkyFilter: false,
    effectiveDriveTimeFilter: 0,
    selectedCard: card,
    minStars: 1,
    onOpenList: vi.fn(() => true),
    mapPaneRef: { current: null },
    warnApplies: false,
    warnCoverage: { ids: [3] },
    selectMapLocation: vi.fn(),
    askPlaceName: (id, fallback) => `${fallback}!`,
    isMobile: false,
    setOpenMapMenu: vi.fn(),
    setOpenWarningId: vi.fn(),
    setBestBetKey: vi.fn(),
    ...over,
  };
  const { pressMapList, mapListSpotCount } = buildMapList(args);
  return {
    args,
    press: pressMapList,
    count: mapListSpotCount,
    opened: () => args.onOpenList.mock.calls[0][0],
  };
}

const keysOf = (over) => {
  const l = list(over);
  l.press();
  return [...l.opened().spotKeys];
};

beforeEach(() => { foreignModalOver.mockReset().mockReturnValue(false); });

describe('the places the List opens on', () => {
  it('holds every typed place with no lens', () => {
    expect(keysOf()).toEqual(['#1', '#2', '#3']);
  });

  it('keeps to the area in My area', () => {
    expect(keysOf({ heatArea: true })).toEqual(['#1']);
  });

  it('keeps to the named places of a lens', () => {
    expect(keysOf({ focusLensNames: new Set(['Place 2']) })).toEqual(['#2']);
  });

  it('keeps to dark-sky places under that filter', () => {
    expect(keysOf({ darkSkyFilter: true })).toEqual(['#3']);
  });

  it('leaves the drive tier to the sheet, so a place with no drive time is still listed under it', () => {
    expect(keysOf({ effectiveDriveTimeFilter: 45 })).toEqual(['#1', '#2', '#3']);
  });
});

describe('the number the List shows first', () => {
  it('counts the card spots in scope', () => {
    expect(list().count()).toBe(3);
  });

  it('applies the Map drive limit to measured drives', () => {
    const allSpots = [{ ...spot(1, 4), driveMinutes: 30 }, { ...spot(3, 5), driveMinutes: 90 }];
    expect(list({ effectiveDriveTimeFilter: 45, selectedCard: { ...card, allSpots } }).count()).toBe(1);
  });

  it('counts a place whose drive is still pending under a drive tier, and not an unroutable one', () => {
    const allSpots = [
      { ...spot(1, 4), driveStatus: 'PENDING' },
      { ...spot(3, 5), driveStatus: 'UNROUTABLE' },
    ];
    expect(list({ effectiveDriveTimeFilter: 45, selectedCard: { ...card, allSpots } }).count()).toBe(1);
  });

  it('applies the Map rating floor', () => {
    expect(list({ minStars: 4 }).count()).toBe(2);
  });

  it('leaves out a spot outside the scope', () => {
    expect(list({ heatArea: true }).count()).toBe(1);
  });

  it('is nothing with no card', () => {
    expect(list({ selectedCard: null }).count()).toBe(0);
  });
});

describe('pressing List', () => {
  it('opens on the window card', () => {
    const l = list({ minStars: 3, effectiveDriveTimeFilter: 45 });
    l.press();
    expect(l.opened()).toEqual(expect.objectContaining({ key: 'w1', floorId: '3', tierId: '45' }));
  });

  it('asks the sheet for rated places only, and counts only those, even under Any', () => {
    const l = list({ selectedCard: { ...card, allSpots: [spot(1, 4), spot(2, null)] } });
    expect(l.count()).toBe(1);
    l.press();
    expect(l.opened().ratedOnly).toBe(true);
  });

  it('opens at Any with no drive tier', () => {
    const l = list();
    l.press();
    expect(l.opened().tierId).toBe('any');
  });

  it.each([
    ['passes the warned places while a warning applies', true, [3]],
    ['passes no warned places otherwise', false, null],
  ])('%s', (label, warnApplies, expected) => {
    const l = list({ warnApplies });
    l.press();
    expect(l.opened().warnIds).toEqual(expected);
  });

  it('selects the picked place by its served name', () => {
    const l = list();
    l.press();
    l.opened().onPick(spot(1, 4));
    expect(l.args.selectMapLocation).toHaveBeenCalledWith('Place 1!');
  });

  it.each([
    ['no List to open', { onOpenList: null }],
    ['no card', { selectedCard: null }],
  ])('does nothing with %s', (label, over) => {
    const l = list(over);
    l.press();
    expect(l.args.setOpenMapMenu).not.toHaveBeenCalled();
  });

  it('stands down under a foreign dialog', () => {
    foreignModalOver.mockReturnValue(true);
    const l = list();
    l.press();
    expect(l.args.onOpenList).not.toHaveBeenCalled();
  });

  it.each(['setOpenMapMenu', 'setOpenWarningId', 'setBestBetKey'])('clears through %s on desktop', (setter) => {
    const l = list();
    l.press();
    expect(l.args[setter]).toHaveBeenCalledWith(null);
  });

  it.each([
    ['on a phone', { isMobile: true }],
    ['when the shell refuses', { onOpenList: vi.fn(() => false) }],
  ])('leaves the menus alone %s', (label, over) => {
    const l = list(over);
    l.press();
    expect(l.args.setOpenMapMenu).not.toHaveBeenCalled();
  });
});
