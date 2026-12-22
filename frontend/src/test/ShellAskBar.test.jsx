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

import ShellAskBar from '../components/shell/ShellAskBar.jsx';

const trigger = { current: null };
const root = { current: null };
const handlers = {
  onAskTriggerKeyDown: vi.fn(), toggleAskUpsell: vi.fn(), closeAskUpsell: vi.fn(), isForeignDialogOpen: vi.fn(),
};
const openAskSheet = vi.fn();

function draw({ door = {}, askEntry = 'bar', askEntryKind = 'bar', askSheetShown = false } = {}) {
  delete seen.bar;
  delete seen.upsell;
  const askDoor = {
    askLocked: false, askBlocked: false, askUpsellOpen: false, askUpsellId: 'u', askUpsellRootRef: root,
    askTriggerRef: trigger, ...handlers, ...door,
  };
  render(
    <ShellAskBar
      askDoor={askDoor}
      askEntry={askEntry}
      askEntryKind={askEntryKind}
      askSheetShown={askSheetShown}
      openAskSheet={openAskSheet}
    />,
  );
}

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('ShellAskBar', () => {
  it('draws no bar for a field entry, and no upsell while it is shut', () => {
    draw({ askEntry: 'field', askEntryKind: 'field' });
    expect(seen).toEqual({});
  });

  it('hands the bar the sheet to open and warm, and the door', () => {
    draw({ askSheetShown: true, door: { askBlocked: true } });
    expect(seen.bar).toMatchObject({
      prompt: expect.any(String), disabled: true, locked: false, expanded: true, upsellOpen: false, upsellId: 'u',
      onOpen: openAskSheet, onWarm: 'warm-sheet', buttonRef: trigger,
    });
    expect(seen.bar.onKeyDown).toBeUndefined();
    expect(seen.upsell).toBeUndefined();
  });

  it('a locked bar toggles the upsell, warms nothing, and draws it', () => {
    draw({ door: { askLocked: true, askUpsellOpen: true } });
    expect(seen.bar).toMatchObject({
      locked: true, onOpen: handlers.toggleAskUpsell, onKeyDown: handlers.onAskTriggerKeyDown,
    });
    expect(seen.bar.onWarm).toBeUndefined();
    expect(seen.upsell).toMatchObject({
      id: 'u', placement: 'bar', rootRef: root, triggerRef: trigger, foreignOpen: handlers.isForeignDialogOpen,
    });
    seen.upsell.onClose();
    seen.upsell.onFocusAway();
    expect(handlers.closeAskUpsell.mock.calls).toEqual([[{ restoreFocus: true }], [{ restoreFocus: false }]]);
  });

  it('leaves a field\'s upsell to the fields', () => {
    draw({ askEntry: 'field', askEntryKind: 'field', door: { askLocked: true, askUpsellOpen: true } });
    expect(seen.upsell).toBeUndefined();
  });
});
