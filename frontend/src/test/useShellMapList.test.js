import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import useShellMapList from '../hooks/useShellMapList.js';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const inputs = (over = {}) => ({
  askSheetShown: false,
  stackedOverLayer: false,
  searchSeed: null,
  guideModal: false,
  settingsOpen: false,
  shellRef: { current: document.createElement('div') },
  windowCards: [{ key: 'k' }],
  openSheetLayer: vi.fn(),
  ...over,
});

const mount = (given = inputs()) => ({
  ...renderHook((props) => useShellMapList(props), { initialProps: given }), given,
});

const request = (over = {}) => ({
  key: 'k', spotKeys: new Set(['#1']), floorId: '4', ratedOnly: true, tierId: '45', ...over,
});

describe('useShellMapList', () => {
  it('opens the list on the card asked for, with the Map\'s snapshot', () => {
    const { result, given } = mount();
    const onPick = vi.fn();
    const warnIds = new Set([1]);

    expect(result.current.mapListDoor.openList(request({ onPick, warnIds }))).toBe(true);

    expect(given.openSheetLayer).toHaveBeenCalledWith({
      sheetKey: 'k',
      sheetScope: {
        spotKeys: new Set(['#1']), floorId: '4', ratedOnly: true, ruledOutKeys: null, tierId: '45', onPick, warnIds,
      },
    });
  });

  it('carries the ruled-out places as a set of its own', () => {
    const { result, given } = mount();

    result.current.mapListDoor.openList(request({ ruledOutKeys: new Set(['#1']) }));

    expect(given.openSheetLayer.mock.calls[0][0].sheetScope.ruledOutKeys).toEqual(new Set(['#1']));
  });

  it('carries no pick and no warning set unless it is handed them', () => {
    const { result, given } = mount();

    result.current.mapListDoor.openList(request({ warnIds: [1] }));

    expect(given.openSheetLayer.mock.calls[0][0].sheetScope).toMatchObject({ onPick: null, warnIds: null });
  });

  it.each([
    ['Ask\'s sheet', { askSheetShown: true }],
    ['a sheet layer', { stackedOverLayer: true }],
    ['Find', { searchSeed: '' }],
    ['the guide', { guideModal: true }],
    ['settings', { settingsOpen: true }],
  ])('refuses while %s is up', (_name, over) => {
    const { result, given } = mount(inputs(over));

    expect(result.current.mapListDoor.openList(request())).toBe(false);
    expect(given.openSheetLayer).not.toHaveBeenCalled();
  });

  it('refuses over a dialog the shell does not own', () => {
    const foreign = document.createElement('div');
    foreign.setAttribute('role', 'dialog');
    document.body.appendChild(foreign);
    const { result } = mount();

    expect(result.current.mapListDoor.openList(request())).toBe(false);
  });

  it.each([
    ['no request', undefined],
    ['no key', request({ key: null })],
    ['spot keys that are not a set', request({ spotKeys: ['#1'] })],
    ['a window with no card', request({ key: 'gone' })],
  ])('refuses %s', (_name, asked) => {
    const { result, given } = mount();

    expect(result.current.mapListDoor.openList(asked)).toBe(false);
    expect(given.openSheetLayer).not.toHaveBeenCalled();
  });

  it('keeps one door across renders, reading the latest render', () => {
    const { result, rerender, given } = mount();
    const door = result.current.mapListDoor;

    rerender({ ...given, settingsOpen: true });

    expect(result.current.mapListDoor).toBe(door);
    expect(door.openList(request())).toBe(false);
  });
});
