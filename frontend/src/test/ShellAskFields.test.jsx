import React from 'react';
import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

/**
 * `ShellAskFields` (shell-app-split-plan.md W10): which field is drawn and what each hands its child. The doors in use are
 * pinned through the shell in the Ask suites.
 */
const drawn = vi.hoisted(() => ({ fields: [], popovers: [] }));
vi.mock('../components/ask/AskField.jsx', () => ({
  default: (props) => { drawn.fields.push(props); return <div data-testid="a-field" />; },
}));
vi.mock('../components/ask/AskUpsell.jsx', () => ({
  default: (props) => { drawn.popovers.push(props); return <div data-testid="a-popover" />; },
}));
vi.mock('../components/shell/shellChunks.js', () => ({ warmAskDock: 'warm-dock', warmAskSheet: 'warm-sheet' }));

import { ASK_DOCK_ID } from '../components/ask/askIds.js';
import ShellAskFields from '../components/shell/ShellAskFields.jsx';

const door = (over = {}) => ({
  askLocked: false,
  askBlocked: false,
  askUpsellOpen: false,
  askUpsellId: 'upsell-id',
  askUpsellRootRef: { current: null },
  askTriggerRef: { current: null },
  onAskTriggerKeyDown: vi.fn(),
  toggleAskUpsell: vi.fn(),
  closeAskUpsell: vi.fn(),
  isForeignDialogOpen: vi.fn(),
  ...over,
});

const openAskSheet = vi.fn();
const openAskDock = vi.fn();

function draw(over = {}) {
  drawn.fields.length = 0;
  drawn.popovers.length = 0;
  const props = {
    askDoor: door(), askEntry: null, askDockEntry: false, askEntryKind: null, askSurface: 'wide', askFieldWidth: 340,
    askSheetShown: false, askDockShown: false, openAskSheet, openAskDock, ...over,
  };
  render(<ShellAskFields {...props} />);
  return { props, field: drawn.fields[0], popover: drawn.popovers[0] };
}

const SHEET = { askEntry: 'field', askEntryKind: 'field' };
const DOCK = { askDockEntry: true, askEntryKind: 'dock-field' };

afterEach(cleanup);

describe('ShellAskFields', () => {
  it('draws nothing without an entry or an upsell, and no field for the phone bar', () => {
    draw({ askEntry: 'bar', askEntryKind: 'bar' });
    expect(screen.queryByTestId('a-field')).toBeNull();
    expect(screen.queryByTestId('a-popover')).toBeNull();
  });

  it('draws the sheet field: 260px, the sheet to open and warm, expanded while it is shown', () => {
    const { field } = draw({ ...SHEET, askSheetShown: true });
    expect(field).toMatchObject({
      width: 260, expanded: true, onOpen: openAskSheet, onWarm: 'warm-sheet',
    });
    expect(field.keyShortcut).toBeUndefined();
    expect(field.controls).toBeUndefined();
  });

  it('draws the dock field: the given width, the key shortcut, the dock to open and warm', () => {
    const { field } = draw({ ...DOCK, askDockShown: true });
    expect(field).toMatchObject({
      width: 340, keyShortcut: true, showKeyHint: true, controls: ASK_DOCK_ID, expanded: true, onOpen: openAskDock,
      onWarm: 'warm-dock',
    });
  });

  it('shows no key cap below the widest band', () => {
    expect(draw({ ...DOCK, askSurface: 'desktop' }).field.showKeyHint).toBe(false);
  });

  it.each([['sheet', SHEET], ['dock', DOCK]])('passes the shared door to the %s field', (_name, entry) => {
    const askDoor = door({ askBlocked: true });
    const { field } = draw({ ...entry, askDoor });
    expect(field).toMatchObject({
      prompt: expect.any(String), disabled: true, locked: false, upsellOpen: false, upsellId: 'upsell-id',
      buttonRef: askDoor.askTriggerRef,
    });
    expect(field.onKeyDown).toBeUndefined();
  });

  it.each([['sheet', SHEET], ['dock', DOCK]])('a locked %s field toggles the upsell and warms nothing', (_name, entry) => {
    const askDoor = door({ askLocked: true, askUpsellOpen: true });
    const { field } = draw({ ...entry, askDoor });
    expect(field).toMatchObject({ locked: true, onOpen: askDoor.toggleAskUpsell, onKeyDown: askDoor.onAskTriggerKeyDown });
    expect(field.onWarm).toBeUndefined();
  });

  it('draws the upsell under a field, and leaves the bar\'s to the bar', () => {
    const askDoor = door({ askLocked: true, askUpsellOpen: true });
    expect(draw({ askDoor, askEntry: 'bar', askEntryKind: 'bar' }).popover).toBeUndefined();
    cleanup();
    const { popover } = draw({ ...DOCK, askDoor });
    expect(popover).toMatchObject({
      id: 'upsell-id', placement: 'field', rootRef: askDoor.askUpsellRootRef, triggerRef: askDoor.askTriggerRef,
      foreignOpen: askDoor.isForeignDialogOpen,
    });
    popover.onClose();
    popover.onFocusAway();
    expect(askDoor.closeAskUpsell.mock.calls).toEqual([[{ restoreFocus: true }], [{ restoreFocus: false }]]);
  });
});
