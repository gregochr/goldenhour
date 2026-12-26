import { describe, it, expect, vi } from 'vitest';
import { buildEscapeLadder } from '../utils/mapEscapeLadder.js';
import { escapeAnswered } from '../utils/mapEscape.js';

/** A ladder over a pane with nothing open; {@code extra} opens a layer. */
const closed = (extra = {}) => ({
  panelRegionRow: null,
  setPanelReturnTo: vi.fn(),
  setPanelRegion: vi.fn(),
  warningShown: false,
  closeWarning: vi.fn(),
  bestBetShown: false,
  closeBestBet: vi.fn(),
  openMapMenu: null,
  setOpenMapMenu: vi.fn(),
  returnTideUpsellFocus: vi.fn(),
  mapPaneRef: { current: document.createElement('div') },
  selectedLocationName: null,
  setSelectedLocationName: vi.fn(),
  arrivalOpenNameRef: { current: null },
  placeOpenerRef: { current: null },
  clearSelectionKeepingFocus: vi.fn(),
  spendTopicDoor: vi.fn(),
  selectedTopicTypes: [],
  topicSel: { clear: vi.fn() },
  lensWarning: null,
  clearWarnLens: vi.fn(),
  ...extra,
});

const keyDown = (key) => new KeyboardEvent('keydown', { key });
const press = (args, nativeEvent) => buildEscapeLadder(args).handleMapPaneKeyDown({
  key: nativeEvent.key, defaultPrevented: nativeEvent.defaultPrevented, nativeEvent,
});

describe('buildEscapeLadder', () => {
  it('finds nothing to close on a bare pane, and still spends a waiting topic door', () => {
    const given = closed();
    const event = keyDown('Escape');
    press(given, event);

    expect(given.spendTopicDoor).toHaveBeenCalledTimes(1);
    expect(escapeAnswered(event)).toBe(false);
  });

  it('ignores every key but Escape', () => {
    const given = closed({ openMapMenu: 'filters' });
    press(given, keyDown('Enter'));

    expect(given.setOpenMapMenu).not.toHaveBeenCalled();
  });

  it.each([
    ['the region panel', { panelRegionRow: { name: 'North East' } }, 'setPanelReturnTo'],
    ['the warning', { warningShown: true }, 'closeWarning'],
    ['the Best bet reason', { bestBetShown: true }, 'closeBestBet'],
    ['a menu', { openMapMenu: 'filters' }, 'setOpenMapMenu'],
  ])('closes %s without reaching the topic door, and marks the press answered', (_, open, closer) => {
    const given = closed(open);
    const event = keyDown('Escape');
    press(given, event);

    expect(given[closer]).toHaveBeenCalledTimes(1);
    expect(given.spendTopicDoor).not.toHaveBeenCalled();
    expect(escapeAnswered(event)).toBe(true);
  });
});
