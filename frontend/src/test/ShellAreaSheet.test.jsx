import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import ShellAreaSheet from '../components/shell/ShellAreaSheet.jsx';

const seen = vi.hoisted(() => ({}));
vi.mock('../components/AreaSheet.jsx', () => ({
  default: (props) => { seen.sheet = props; return <div data-testid="area-stub" />; },
}));

const fn = () => vi.fn();
const CHIP = { name: 'the chip' };
const FIND = { name: 'the Find button' };

async function mount(over = {}) {
  const props = {
    areaSheet: { id: 1, name: 'North' }, setAreaSheet: fn(), areaSheetFallback: fn(), heatSpots: [],
    heatStripCards: [], hasMapDoor: true, canShowOnMap: true, areaFromFindRef: { current: false },
    areaOpenerRef: { current: CHIP }, findButton: () => FIND, openPlaceOnMap: fn(), showAreaOnMap: fn(), ...over,
  };
  render(<ShellAreaSheet {...props} />);
  await screen.findByTestId('area-stub');
  return props;
}

beforeEach(() => { seen.sheet = null; });

describe('ShellAreaSheet', () => {
  it.each([
    ['the chip it came through', false, CHIP],
    ['Find', true, FIND],
  ])('opens a place from a row and returns focus to %s', async (_name, fromFind, back) => {
    const props = await mount();
    props.areaFromFindRef.current = fromFind;

    seen.sheet.onOpenSpot({ id: 9 });

    expect(props.openPlaceOnMap).toHaveBeenCalledWith({ id: 9 }, back);
  });

  it('offers no row door without a map, and keeps the foot where the tab opens', async () => {
    const props = await mount({ hasMapDoor: false });

    expect(seen.sheet.onOpenSpot).toBeNull();
    expect(seen.sheet.onShowOnMap).toBe(props.showAreaOnMap);
  });

  it('offers no foot when nothing opens the map', async () => {
    await mount({ canShowOnMap: false });

    expect(seen.sheet.onShowOnMap).toBeNull();
  });
});
