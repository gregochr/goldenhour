import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import ShellAskFields from '../components/shell/ShellAskFields.jsx';

const door = {
  askLocked: false, askBlocked: false, askUpsellOpen: false, askUpsellId: 'u', askUpsellRootRef: { current: null },
  askTriggerRef: { current: null }, onAskTriggerKeyDown: vi.fn(), toggleAskUpsell: vi.fn(), closeAskUpsell: vi.fn(),
  isForeignDialogOpen: vi.fn(),
};
const fields = (over) => (
  <ShellAskFields
    askDoor={door} askEntry={null} askDockEntry={false} askEntryKind={null} askSurface="wide" askFieldWidth={340}
    askSheetShown={false} askDockShown={false} openAskSheet={vi.fn()} openAskDock={vi.fn()} {...over}
  />
);
const DOCK = { askDockEntry: true, askEntryKind: 'dock-field', askSurface: 'desktop' };
const SHEET = { askEntry: 'field', askEntryKind: 'field', askSurface: 'tablet', askFieldWidth: 260 };

describe('ShellAskFields — a width that changes what the field opens', () => {
  it('keeps the same field, and so the focus on it, as the window narrows past 1024px and widens again', () => {
    const { rerender } = render(fields(DOCK));
    const field = screen.getByTestId('ask-field');
    field.focus();

    rerender(fields(SHEET));
    expect(document.activeElement).toBe(field);
    expect(field).toHaveAttribute('aria-haspopup', 'dialog');

    rerender(fields(DOCK));
    expect(document.activeElement).toBe(field);
    expect(field).not.toHaveAttribute('aria-haspopup');
  });
});
