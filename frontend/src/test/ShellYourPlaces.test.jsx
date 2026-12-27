import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import ShellYourPlaces from '../components/shell/ShellYourPlaces.jsx';

const seen = vi.hoisted(() => ({}));
const warm = vi.hoisted(() => vi.fn());
vi.mock('../components/YourPlacesRow.jsx', () => ({ default: (props) => { seen.row = props; return null; } }));
vi.mock('../components/shell/shellChunks.js', () => ({ warmStackedChunks: warm }));

const fn = () => vi.fn();

function mount(over = {}) {
  const props = {
    hintDue: true, onDismissHint: fn(), onSettleHint: fn(), spots: [{ id: 1 }], windows: [{ key: 'k' }],
    scoreIndex: { byId: new Map(), byName: new Map() }, reachById: new Map(), allowedLocationIds: [7],
    hasMapDoor: true, openYourPlace: fn(), openPlaceOnMap: fn(), areaOpenerRef: { current: null },
    setAreaSheet: fn(), ...over,
  };
  render(<ShellYourPlaces {...props} />);
  return props;
}

describe('ShellYourPlaces', () => {
  it('hands the row what the shell holds, under the names the row reads', () => {
    const props = mount();

    expect(seen.row).toStrictEqual({
      hintDue: true, onDismissHint: props.onDismissHint, onSettleHint: props.onSettleHint, spots: props.spots,
      windows: props.windows, scoreIndex: props.scoreIndex, reachById: props.reachById,
      allowedLocationIds: props.allowedLocationIds, onOpenWindow: props.openYourPlace,
      onOpenPlace: props.openPlaceOnMap, onOpenArea: expect.any(Function),
    });
  });

  it('gives the row no door onto the map when there is none', () => {
    mount({ hasMapDoor: false });

    expect(seen.row.onOpenWindow).toBeNull();
    expect(seen.row.onOpenPlace).toBeNull();
  });

  it('warms the sheet, remembers the chip and opens the area', () => {
    const props = mount();
    const opener = document.createElement('button');

    seen.row.onOpenArea({ id: 3 }, opener);

    expect(warm).toHaveBeenCalledTimes(1);
    expect(props.areaOpenerRef.current).toBe(opener);
    expect(props.setAreaSheet).toHaveBeenCalledWith({ id: 3 });
  });
});
