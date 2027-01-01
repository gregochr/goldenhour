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

describe('buildDialogActions: closing a warning\'s popover', () => {
  const chipNamed = (id) => {
    const chip = document.body.appendChild(document.createElement('button'));
    chip.dataset.warningChip = id;
    return chip;
  };
  const close = (opener) => {
    const given = args({ warningOpenerRef: { current: opener } });
    buildDialogActions(given).closeWarning();
    expect(given.setOpenWarningId).toHaveBeenCalledWith(null);
  };
  const focusIn = (html) => {
    const host = document.body.appendChild(document.createElement('div'));
    host.innerHTML = html;
    host.querySelector('[tabindex]').focus();
    return host;
  };

  it.each([
    ['the pane', '<div class="wf-map-tab" tabindex="-1"></div>'],
    ['the map', '<div class="leaflet-container" tabindex="0"></div>'],
    ['the popover', '<div class="wf-warning-region"><a tabindex="0">x</a></div>'],
  ])('returns focus to the chip from %s', (_from, html) => {
    const chip = chipNamed('a');
    const host = focusIn(html);
    close(chip);
    expect(document.activeElement).toBe(chip);
    host.remove();
    chip.remove();
  });

  it('returns focus to the chip from nowhere, but never from another control the tap focused', () => {
    const chip = chipNamed('a');
    document.activeElement.blur();
    close(chip);
    expect(document.activeElement).toBe(chip);
    const other = document.body.appendChild(document.createElement('button'));
    other.focus();
    close(chip);
    expect(document.activeElement).toBe(other);
    other.remove();
    chip.remove();
  });

  it('finds a remounted chip by its warning id, and does nothing when it has gone', () => {
    const old = chipNamed('a');
    old.remove();
    const remounted = chipNamed('a');
    close(old);
    expect(document.activeElement).toBe(remounted);
    remounted.remove();
    close(old);
    expect(document.activeElement).toBe(document.body);
    close(null);
  });
});
