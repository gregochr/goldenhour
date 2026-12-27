import { describe, it, expect, vi } from 'vitest';
import { buildRegionsJumpProps, buildFiltersPopoverProps, buildWindowControlProps } from '../utils/mapBarProps.js';

/** The value a functional state update would leave behind. */
const after = (setter, current) => setter.mock.calls.at(-1)[0](current);

describe('buildRegionsJumpProps', () => {
  const jump = (over = {}) => {
    const args = {
      openMapMenu: 'jump', setOpenMapMenu: vi.fn(), applyAreaLens: vi.fn(), findAreaShown: null, jumpFitOverride: null, ...over,
    };
    return { args, props: buildRegionsJumpProps(args) };
  };

  it('is open only for its own menu', () => {
    expect([jump().props.open, jump({ openMapMenu: 'filters' }).props.open]).toEqual([true, false]);
  });

  it.each([[true, 'jump'], [false, null]])('sets the menu when the open state is %s', (next, menu) => {
    const { args, props } = jump();
    props.onOpenChange(next);
    expect(args.setOpenMapMenu).toHaveBeenCalledWith(menu);
  });

  it('frames a chosen favourite as a lens', () => {
    const { args, props } = jump();
    props.onSelectFavourite({ name: 'My places', ids: [1], key: 'mine' });
    expect(args.applyAreaLens).toHaveBeenCalledWith('My places', [1], 'mine');
  });

  it('closes the menu after a favourite', () => {
    const { args, props } = jump();
    props.onSelectFavourite({ name: 'My places', ids: [1], key: 'mine' });
    expect(args.setOpenMapMenu).toHaveBeenCalledWith(null);
  });

  it('marks the favourite on screen', () => {
    expect(jump({ findAreaShown: { key: 'mine' } }).props.activeFavourite).toBe('mine');
  });

  it('marks the region on screen', () => {
    expect(jump({ jumpFitOverride: { regionName: 'Fife' } }).props.activeRegion).toBe('Fife');
  });
});

function filters(over = {}) {
  const args = {
    openMapMenu: null,
    role: 'PRO_USER',
    driveLocked: false,
    driveTier: { limitMinutes: 90 },
    driveTierMeasured: true,
    heat: { hasHome: true, areaLabel: 'My area' },
    heatArea: true,
    picksSegment: false,
    picksView: null,
    isAuroraMode: false,
    isAstroMode: false,
    isMobile: false,
    doorLens: { label: 'lens' },
    setOpenMapMenu: vi.fn(),
    resetToMyArea: vi.fn(),
    setJumpFitOverride: vi.fn(),
    dropRegionJump: vi.fn(),
    setPicksView: vi.fn(),
    setHeatArea: vi.fn(),
    bumpHeatFit: vi.fn(),
    ...over,
  };
  return { args, props: buildFiltersPopoverProps(args) };
}

describe('buildFiltersPopoverProps', () => {
  it.each([[true, 'filters'], [false, null]])('sets the menu when the open state is %s', (next, menu) => {
    const { args, props } = filters();
    props.onOpenChange(next);
    expect(args.setOpenMapMenu).toHaveBeenCalledWith(menu);
  });

  it.each([
    ['the tier limit', {}, 90],
    ['Any where locked', { driveLocked: true }, 0],
    ['Any with no tier', { driveTier: null }, 0],
  ])('shows %s as the drive time', (label, over, expected) => {
    expect(filters(over).props.driveTimeFilter).toBe(expected);
  });

  it.each([
    ['unmeasured drives', { driveTierMeasured: false }, true],
    ['measured drives', {}, false],
    ['a locked tier', { driveTierMeasured: false, driveLocked: true }, false],
  ])('flags %s', (label, over, expected) => {
    expect(filters(over).props.driveUnmeasured).toBe(expected);
  });

  it('returns to My area through the shared reset', () => {
    const { args, props } = filters();
    props.onSelectScope(true);
    expect(args.resetToMyArea).toHaveBeenCalledTimes(1);
    expect(args.setHeatArea).not.toHaveBeenCalled();
  });

  it('widens to Everywhere, dropping the standing fits', () => {
    const { args, props } = filters();
    props.onSelectScope(false);
    expect([args.setJumpFitOverride.mock.calls, args.setPicksView.mock.calls, args.setHeatArea.mock.calls])
      .toEqual([[[null]], [[null]], [[false]]]);
    expect(args.bumpHeatFit).toHaveBeenCalledTimes(1);
  });

  it('offers no picks scope without picks', () => {
    expect(filters().props.picksScope).toBeNull();
  });

  it('switches the picks view, camera only', () => {
    const { args, props } = filters({ picksSegment: true });
    props.picksScope.onSelect('picks');
    expect(args.setPicksView).toHaveBeenCalledWith('picks');
    expect(args.dropRegionJump).toHaveBeenCalledTimes(1);
    expect(args.bumpHeatFit).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['an admin on a solar window', { role: 'ADMIN' }, true],
    ['an admin on aurora', { role: 'ADMIN', isAuroraMode: true }, false],
    ['an admin on astro', { role: 'ADMIN', isAstroMode: true }, false],
    ['a Pro reader', {}, false],
  ])('shows the admin row to %s: %s', (label, over, expected) => {
    expect(filters(over).props.showAdminRow).toBe(expected);
  });

  it('leaves the narrowing row to the phone line', () => {
    expect([filters().props.doorLens, filters({ isMobile: true }).props.doorLens])
      .toEqual([{ label: 'lens' }, null]);
  });
});

describe('buildWindowControlProps', () => {
  const control = (over = {}) => {
    const args = {
      openMapMenu: 'window',
      setOpenMapMenu: vi.fn(),
      heatArea: true,
      heat: { hasHome: true },
      activeMapEvent: { served: true },
      openDrilldown: vi.fn(),
      stepControlRef: { current: null },
      isMobile: false,
      auroraDoor: { id: 'door' },
      handlePeekPress: vi.fn(),
      sheetSection: 'win',
      ...over,
    };
    return { args, props: buildWindowControlProps(args) };
  };

  it.each([
    ['opening replaces the menu', true, 'filters', 'window'],
    ['closing clears its own menu', false, 'window', null],
    ['closing leaves the drilldown up', false, 'window-panel', 'window-panel'],
  ])('%s', (label, next, current, expected) => {
    const { args, props } = control();
    props.onOpenChange(next);
    expect(after(args.setOpenMapMenu, current)).toBe(expected);
  });

  it.each([
    ['with a home', {}, true],
    ['with no home', { heat: { hasHome: false } }, false],
    ['outside My area', { heatArea: false }, false],
  ])('words the scope as an area %s: %s', (label, over, expected) => {
    expect(control(over).props.scopeIsArea).toBe(expected);
  });

  it.each([
    ['no window', { activeMapEvent: null }],
    ['an unserved window', { activeMapEvent: { served: false } }],
  ])('offers no drilldown for %s', (label, over) => {
    expect(control(over).props.onOpenWindowPanel).toBeNull();
  });

  it('offers the drilldown for a served window', () => {
    const { args, props } = control();
    expect(props.onOpenWindowPanel).toBe(args.openDrilldown);
  });

  it('hands the stepper to the caller ref', () => {
    const { args, props } = control();
    const step = () => {};
    props.registerStep(step);
    expect(args.stepControlRef.current).toBe(step);
  });

  it('gives the desktop menu the aurora door', () => {
    const { props } = control();
    expect([props.auroraDoor, props.pillOverride]).toEqual([{ id: 'door' }, null]);
  });

  it('turns the phone pill into the Windows section toggle', () => {
    const { args, props } = control({ isMobile: true });
    props.pillOverride.onPress();
    expect(args.handlePeekPress).toHaveBeenCalledWith('win');
    expect([props.auroraDoor, props.pillOverride.expanded]).toEqual([null, true]);
  });
});
