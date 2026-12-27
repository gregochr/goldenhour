import { describe, it, expect, vi } from 'vitest';
import { buildDialogActions } from '../utils/mapDialogActions.js';

/** The builder's arguments with every setter watched; {@code extra} replaces any of them. */
const args = (extra = {}) => ({
  warningOpenerRef: { current: null },
  bestBetOpenerRef: { current: null },
  setOpenWarningId: vi.fn(),
  setBestBetKey: vi.fn(),
  setOpenMapMenu: vi.fn(),
  selectedCard: { key: 'tonight' },
  setPanelRegion: vi.fn(),
  setPanelReturnTo: vi.fn(),
  winPillRef: { current: null },
  ...extra,
});

describe('buildDialogActions: the Best bet toggle', () => {
  it('does nothing with no selected card: nothing closed, nothing remembered', () => {
    const given = args({ selectedCard: null });
    buildDialogActions(given).toggleBestBet(document.createElement('button'));

    expect(given.setOpenMapMenu).not.toHaveBeenCalled();
    expect(given.setOpenWarningId).not.toHaveBeenCalled();
    expect(given.setBestBetKey).not.toHaveBeenCalled();
    expect(given.bestBetOpenerRef.current).toBeNull();
  });

  it('closes the other layers, remembers the opener and flips the card\'s own key', () => {
    const given = args();
    const opener = document.createElement('button');
    buildDialogActions(given).toggleBestBet(opener);

    expect(given.setOpenMapMenu).toHaveBeenCalledWith(null);
    expect(given.setOpenWarningId).toHaveBeenCalledWith(null);
    expect(given.bestBetOpenerRef.current).toBe(opener);
    const flip = given.setBestBetKey.mock.calls[0][0];
    expect(flip(null)).toBe('tonight');
    expect(flip('tonight')).toBeNull();
  });
});

describe('buildDialogActions: closing the drilldown', () => {
  it('puts focus on the window pill', () => {
    const pill = document.body.appendChild(document.createElement('button'));
    buildDialogActions(args({ winPillRef: { current: pill } })).closeDrilldown();

    expect(document.activeElement).toBe(pill);
    pill.remove();
  });
});
