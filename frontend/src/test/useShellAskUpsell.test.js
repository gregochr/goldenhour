import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import useShellAskUpsell from '../hooks/useShellAskUpsell.js';
import useAskUpsell from '../hooks/useAskUpsell.js';

vi.mock('../hooks/useAskUpsell.js', () => ({ default: vi.fn() }));

const base = () => ({
  availability: 'on', askLocked: false, askEntry: 'field', askDockEntry: false, modalOpenOverLayer: false,
  settingsOpen: false, contentDisabled: false, askUpsellFor: null, setAskUpsellFor: vi.fn(), shellRef: { current: null },
  askUpsellRootRef: { current: null }, askTriggerRef: { current: null }, screenFocusNode: vi.fn(),
});
const run = (over) => renderHook(() => useShellAskUpsell({ ...base(), ...over })).result.current;

beforeEach(() => vi.clearAllMocks());

describe('useShellAskUpsell', () => {
  it.each([
    ['nothing stands', {}, false, false, false],
    ['a layer is up', { modalOpenOverLayer: true }, true, true, true],
    ['settings are open', { settingsOpen: true }, true, true, true],
    ['the backend is down', { availability: 'down' }, false, true, true],
    ['the content is disabled', { contentDisabled: true }, false, true, true],
    ['the reader is locked', { askLocked: true }, false, false, true],
  ])('answers when %s', (_name, over, askDialogOpen, askBlocked, askKeyRefused) => {
    expect(run(over)).toMatchObject({ askDialogOpen, askBlocked, askKeyRefused });
  });

  it('opens the upsell for the entry it was asked from, and hands the releases everything they read', () => {
    const input = { ...base(), askLocked: true, askEntry: null, askDockEntry: true, askUpsellFor: 'dock-field' };

    const { result } = renderHook(() => useShellAskUpsell(input));

    expect(result.current).toMatchObject({ askEntryKind: 'dock-field', askUpsellOpen: true });
    expect(useAskUpsell).toHaveBeenCalledWith({
      askUpsellFor: 'dock-field', setAskUpsellFor: input.setAskUpsellFor, askUpsellOpen: true,
      askEntryKind: 'dock-field', askLocked: true, askBlocked: false, askDialogOpen: false, shellRef: input.shellRef,
      askUpsellRootRef: input.askUpsellRootRef, askTriggerRef: input.askTriggerRef,
      screenFocusNode: input.screenFocusNode,
    });
  });
});
