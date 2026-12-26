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
    ['the region panel', { panelRegionRow: { name: 'North East' } }, (g) => g.setPanelReturnTo, 0],
    ['the warning', { warningShown: true }, (g) => g.closeWarning, 0],
    ['the Best bet reason', { bestBetShown: true }, (g) => g.closeBestBet, 0],
    ['a menu', { openMapMenu: 'filters' }, (g) => g.setOpenMapMenu, 0],
    ['the selected topics', { selectedTopicTypes: ['DUST'] }, (g) => g.topicSel.clear, 1],
    ['the warning lens', { lensWarning: { warningId: 'a' } }, (g) => g.clearWarnLens, 1],
  ])('closes %s, marking the press answered', (_, open, closer, doorSpends) => {
    const given = closed(open);
    const event = keyDown('Escape');
    press(given, event);

    expect(closer(given)).toHaveBeenCalledTimes(1);
    expect(given.spendTopicDoor).toHaveBeenCalledTimes(doorSpends);
    expect(escapeAnswered(event)).toBe(true);
  });
});
