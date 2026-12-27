import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import useShellAskDockControls from '../hooks/useShellAskDockControls.js';
import { startAskTypeahead } from '../utils/askTypeahead.js';

vi.mock('../utils/askTypeahead.js', () => ({ startAskTypeahead: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  document.body.innerHTML = '';
});

const PICK = {
  rank: 1, date: '2026-10-05', targetType: 'SUNSET', windowKey: '2026-10-05:SUNSET',
};

const inputs = (over = {}) => ({
  ask: { availability: 'on', selectedPick: 1, pickCards: [PICK] },
  operationsShown: false,
  mapOpen: false,
  askSheetShown: false,
  askLocked: false,
  shellRef: { current: document.createElement('div') },
  guideDockShown: false,
  guide: { closeGuide: vi.fn() },
  askDockShown: false,
  askPlaceSlot: { backRef: { current: vi.fn() } },
  askDockInputRef: { current: { focus: vi.fn() } },
  setAskDockOpen: vi.fn(),
  askRestoreFallback: vi.fn(() => null),
  ...over,
});

const mount = (over) => {
  const given = inputs(over);
  return { ...renderHook(() => useShellAskDockControls(given)), given };
};

describe('useShellAskDockControls — the highlight', () => {
  it.each(['on', 'down'])('marks the selected pick while Ask is %s', (availability) => {
    const { result } = mount({ ask: { availability, selectedPick: 1, pickCards: [PICK] } });

    expect(result.current.askHighlight.size).toBe(1);
  });

  it.each(['off', 'pending', 'locked'])('marks nothing while Ask is %s', (availability) => {
    const { result } = mount({ ask: { availability, selectedPick: 1, pickCards: [PICK] } });

    expect(result.current.askHighlight.size).toBe(0);
  });

  it('marks nothing while Operations is shown', () => {
    const { result } = mount({ operationsShown: true });

    expect(result.current.askHighlight.size).toBe(0);
  });
});

describe('useShellAskDockControls — opening the dock', () => {
  it('keeps the keys typed early, then opens', () => {
    const { result, given } = mount();

    result.current.openAskDock();

    expect(startAskTypeahead).toHaveBeenCalled();
    expect(given.setAskDockOpen).toHaveBeenCalledWith(true);
  });

  it('when already open, goes back from a stacked place and focuses the question field', () => {
    const { result, given } = mount({ askDockShown: true });

    result.current.openAskDock();

    expect(given.askPlaceSlot.backRef.current).toHaveBeenCalled();
    expect(given.askDockInputRef.current.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(given.setAskDockOpen).not.toHaveBeenCalled();
  });

  it('ends a docked guide, whose slot the dock takes', () => {
    const { result, given } = mount({ guideDockShown: true });

    result.current.openAskDock();

    expect(given.guide.closeGuide).toHaveBeenCalledWith({ restoreFocus: false });
    expect(startAskTypeahead).toHaveBeenCalled();
    expect(given.setAskDockOpen).toHaveBeenCalledWith(true);
  });

  it.each([
    ['for a locked reader', { askLocked: true }, false],
    ['over a dialog the shell does not own', {}, true],
  ])('does nothing %s', (_name, over, foreign) => {
    if (foreign) {
      const node = document.createElement('div');
      node.setAttribute('role', 'dialog');
      document.body.appendChild(node);
    }
    const { result, given } = mount(over);

    result.current.openAskDock();

    expect(given.setAskDockOpen).not.toHaveBeenCalled();
  });

  it('closing moves focus first, then closes', () => {
    const order = [];
    const node = { focus: () => order.push('focus') };
    const { result } = mount({ askRestoreFallback: () => node, setAskDockOpen: (v) => order.push(v) });

    result.current.closeAskDock();

    expect(order).toStrictEqual(['focus', false]);
  });
});
