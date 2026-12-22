import React from 'react';
import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { cleanup, render } from '@testing-library/react';

/** `ShellAskBar` (shell-app-split-plan.md W10): the phone's bar and its upsell. */
const seen = vi.hoisted(() => ({}));
vi.mock('../components/ask/AskBar.jsx', () => ({ default: (props) => { seen.bar = props; return null; } }));
vi.mock('../components/ask/AskUpsell.jsx', () => ({ default: (props) => { seen.upsell = props; return null; } }));
vi.mock('../components/shell/shellChunks.js', () => ({ warmAskSheet: 'warm-sheet' }));

import ShellAskBar, { ShellAskBarUpsell } from '../components/shell/ShellAskBar.jsx';

const trigger = { current: null };
const root = { current: null };
const handlers = {
  onAskTriggerKeyDown: vi.fn(), toggleAskUpsell: vi.fn(), closeAskUpsell: vi.fn(), isForeignDialogOpen: vi.fn(),
};
const openAskSheet = vi.fn();

const door = (over = {}) => ({
  askLocked: false, askBlocked: false, askUpsellOpen: false, askUpsellId: 'u', askUpsellRootRef: root,
  askTriggerRef: trigger, ...handlers, ...over,
});

function draw(over, askSheetShown = false) {
  render(<ShellAskBar askDoor={door(over)} askSheetShown={askSheetShown} openAskSheet={openAskSheet} />);
}

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('ShellAskBar', () => {
  it('hands the bar the sheet to open and warm, and the door', () => {
    draw({ askBlocked: true }, true);
    expect(seen.bar).toMatchObject({
      prompt: expect.any(String), disabled: true, locked: false, expanded: true, upsellOpen: false, upsellId: 'u',
      onOpen: openAskSheet, onWarm: 'warm-sheet', buttonRef: trigger,
    });
    expect(seen.bar.onKeyDown).toBeUndefined();
  });

  it('a locked bar toggles the upsell and warms nothing', () => {
    draw({ askLocked: true, askUpsellOpen: true });
    expect(seen.bar).toMatchObject({
      locked: true, onOpen: handlers.toggleAskUpsell, onKeyDown: handlers.onAskTriggerKeyDown,
    });
    expect(seen.bar.onWarm).toBeUndefined();
  });
});

describe('ShellAskBarUpsell', () => {
  it('is the popover above the bar, closed with or without focus back', () => {
    render(<ShellAskBarUpsell askDoor={door({ askLocked: true, askUpsellOpen: true })} />);
    expect(seen.upsell).toMatchObject({
      id: 'u', placement: 'bar', rootRef: root, triggerRef: trigger, foreignOpen: handlers.isForeignDialogOpen,
    });
    seen.upsell.onClose();
    seen.upsell.onFocusAway();
    expect(handlers.closeAskUpsell.mock.calls).toEqual([[{ restoreFocus: true }], [{ restoreFocus: false }]]);
  });
});
