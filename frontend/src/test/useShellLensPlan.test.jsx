import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { renderHook } from '@testing-library/react';
import useShellLensPlan from '../hooks/useShellLensPlan.js';
import { buildPlanConflict } from '../utils/planConflicts.js';
import useLensPastWeek from '../hooks/useLensPastWeek.js';
import useLensReserve from '../hooks/useLensReserve.js';

/**
 * The lens's late half (shell-app-split-plan.md W6): the plan's conflict, the handler that answers it, the past-week
 * state's inputs and the reserve's inputs. `useLensPastWeek` and `useLensReserve` are stubbed so each argument is read
 * back exactly (their own suites cover what they do); `buildPlanConflict` is spied but stays real.
 */
vi.mock('../utils/planConflicts.js', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, buildPlanConflict: vi.fn(actual.buildPlanConflict) };
});
vi.mock('../hooks/useLensPastWeek.js', () => ({ default: vi.fn(() => ({ hidden: false, attachLens: null })) }));
vi.mock('../hooks/useLensReserve.js', () => ({ default: vi.fn() }));

const SPOT = {
  key: '1', locationId: 1, locationName: 'Bamburgh Beach', regionName: 'Coast', rating: 3, driveMinutes: 100,
};
const SHUT_CARD = {
  key: '2026-08-08:SUNSET', kicker: 'Today', when: 'sunset', time: '20:41', allSpots: [SPOT], pool: [], spots: [],
};
const OPEN_CARD = { ...SHUT_CARD, pool: [SPOT], spots: [SPOT] };
const TIER_45 = { id: '45', label: '45min', limitMinutes: 45 };
const reachLens = () => ({ tierId: '45', tier: TIER_45, selectTier: vi.fn() });
const ratingLens = () => ({
  floorId: 'any', minRating: null, selectFloor: vi.fn(),
});
const shellRef = { current: null };
const base = () => ({
  windowCards: [SHUT_CARD],
  origin: null,
  reachLens: reachLens(),
  ratingLens: ratingLens(),
  reachMeasured: true,
  weekNode: null,
  isMobile: false,
  shellRef,
});
const run = (inputs) => renderHook((q) => useShellLensPlan(q), { initialProps: inputs });

let frames;

/** Nodes a test puts on the page; removed after each test, pass or fail. */
const attached = [];
const attach = (...nodes) => {
  document.body.append(...nodes);
  attached.push(...nodes);
};

beforeEach(() => {
  vi.clearAllMocks();
  useLensPastWeek.mockReturnValue({ hidden: false, attachLens: null });
  frames = [];
  vi.stubGlobal('requestAnimationFrame', (callback) => frames.push(callback));
});

afterEach(() => {
  attached.splice(0).forEach((node) => node.remove());
  vi.unstubAllGlobals();
});

describe('useShellLensPlan conflict', () => {
  it('is null with no cards', () => {
    expect(run({ ...base(), windowCards: [] }).result.current.conflict).toBeNull();
  });

  it('is null while the plan still has spots', () => {
    expect(run({ ...base(), windowCards: [OPEN_CARD] }).result.current.conflict).toBeNull();
  });

  it('is the reach verdict when the tier has shut the plan', () => {
    const { conflict } = run(base()).result.current;
    expect(conflict.id).toBe('reach');
    expect(conflict.line).toEqual({
      lead: '0',
      text: 'within 45 min · nearest is Bamburgh Beach, 1h 40min',
      action: { kind: 'reach', id: '150', label: 'Widen to 2h 30min' },
      announce: 'Nothing within 45 min. Nearest is Bamburgh Beach, 1h 40min.',
    });
  });

  it('is the rating verdict when the floor has shut the plan', () => {
    const { conflict } = run({
      ...base(),
      windowCards: [{ ...SHUT_CARD, pool: [SPOT] }],
      reachLens: { ...reachLens(), tierId: 'any', tier: { id: 'any', limitMinutes: null } },
      ratingLens: { ...ratingLens(), floorId: '4', minRating: 4 },
    }).result.current;
    expect(conflict.id).toBe('rating');
    expect(conflict.line.action).toEqual({ kind: 'rating', id: '3', label: 'Drop to Maybe and up' });
  });

  it('builds from the exact inputs', () => {
    const inputs = {
      ...base(), origin: { baseName: 'Keswick' }, reachMeasured: false, ratingLens: { ...ratingLens(), floorId: '4', minRating: 4 },
    };
    run(inputs);
    expect(buildPlanConflict).toHaveBeenCalledTimes(1);
    expect(buildPlanConflict).toHaveBeenCalledWith({
      cards: inputs.windowCards,
      origin: inputs.origin,
      tierId: '45',
      limitMinutes: 45,
      floorId: '4',
      minRating: 4,
      reachMeasured: false,
    });
  });

  it('builds with a null origin when none is given', () => {
    run({ ...base(), origin: undefined });
    expect(buildPlanConflict.mock.calls[0][0].origin).toBeNull();
  });

  it('builds with a null limit when the tier carries none', () => {
    run({ ...base(), reachLens: { ...reachLens(), tier: undefined } });
    expect(buildPlanConflict.mock.calls[0][0].limitMinutes).toBeNull();
  });

  it('builds with a null floor when the rating lens carries none', () => {
    run({ ...base(), ratingLens: { ...ratingLens(), minRating: undefined } });
    expect(buildPlanConflict.mock.calls[0][0].minRating).toBeNull();
  });

  it('builds without the lenses when there are none', () => {
    run({ ...base(), reachLens: null, ratingLens: null });
    expect(buildPlanConflict).toHaveBeenCalledWith({
      cards: [SHUT_CARD],
      origin: null,
      tierId: undefined,
      limitMinutes: null,
      floorId: undefined,
      minRating: null,
      reachMeasured: true,
    });
  });
});

describe('useShellLensPlan conflict memo', () => {
  it('keeps the conflict while every input is unchanged', () => {
    const inputs = base();
    const { result, rerender } = run(inputs);
    const before = result.current.conflict;
    rerender({ ...inputs });
    expect(buildPlanConflict).toHaveBeenCalledTimes(1);
    expect(result.current.conflict).toBe(before);
  });

  it('rebuilds when the window cards change', () => {
    const inputs = base();
    const { rerender } = run(inputs);
    rerender({ ...inputs, windowCards: [{ ...SHUT_CARD }] });
    expect(buildPlanConflict).toHaveBeenCalledTimes(2);
  });

  it('rebuilds when the origin changes', () => {
    const inputs = base();
    const { rerender } = run(inputs);
    rerender({ ...inputs, origin: { baseName: 'Keswick' } });
    expect(buildPlanConflict).toHaveBeenCalledTimes(2);
  });

  it('rebuilds when the reach tier id changes', () => {
    const inputs = base();
    const { rerender } = run(inputs);
    rerender({ ...inputs, reachLens: { ...inputs.reachLens, tierId: '90' } });
    expect(buildPlanConflict).toHaveBeenCalledTimes(2);
  });

  it('rebuilds when the reach tier object changes', () => {
    const inputs = base();
    const { rerender } = run(inputs);
    rerender({ ...inputs, reachLens: { ...inputs.reachLens, tier: { ...TIER_45 } } });
    expect(buildPlanConflict).toHaveBeenCalledTimes(2);
  });

  it('rebuilds when the rating floor id changes', () => {
    const inputs = base();
    const { rerender } = run(inputs);
    rerender({ ...inputs, ratingLens: { ...inputs.ratingLens, floorId: '3' } });
    expect(buildPlanConflict).toHaveBeenCalledTimes(2);
  });

  it('rebuilds when the minimum rating changes', () => {
    const inputs = base();
    const { rerender } = run(inputs);
    rerender({ ...inputs, ratingLens: { ...inputs.ratingLens, minRating: 3 } });
    expect(buildPlanConflict).toHaveBeenCalledTimes(2);
  });

  it('rebuilds when the measured flag changes', () => {
    const inputs = base();
    const { rerender } = run(inputs);
    rerender({ ...inputs, reachMeasured: false });
    expect(buildPlanConflict).toHaveBeenCalledTimes(2);
  });

  it('keeps the conflict when only a lens method is replaced', () => {
    const inputs = base();
    const { rerender } = run(inputs);
    rerender({ ...inputs, reachLens: { ...inputs.reachLens, selectTier: vi.fn() } });
    expect(buildPlanConflict).toHaveBeenCalledTimes(1);
  });

  it('keeps the conflict when only the phone arm changes', () => {
    const inputs = base();
    const { rerender } = run(inputs);
    rerender({ ...inputs, isMobile: true });
    expect(buildPlanConflict).toHaveBeenCalledTimes(1);
  });
});

describe('useShellLensPlan past-week state', () => {
  it('is handed the week node', () => {
    const weekNode = document.createElement('section');
    run({ ...base(), weekNode });
    expect(useLensPastWeek.mock.calls[0][0].weekNode).toBe(weekNode);
  });

  it('is enabled while no verdict shows', () => {
    run({ ...base(), windowCards: [OPEN_CARD] });
    expect(useLensPastWeek.mock.calls[0][0].enabled).toBe(true);
  });

  it('is disabled while the verdict shows', () => {
    run(base());
    expect(useLensPastWeek.mock.calls[0][0].enabled).toBe(false);
  });

  it('guesses the wide lens height off the phone arm', () => {
    run({ ...base(), isMobile: false });
    expect(useLensPastWeek.mock.calls[0][0].guessHeight).toBe(54);
  });

  it('guesses the phone lens height on the phone arm', () => {
    run({ ...base(), isMobile: true });
    expect(useLensPastWeek.mock.calls[0][0].guessHeight).toBe(94);
  });

  it('focuses the Further ahead heading when the lens hides', () => {
    const heading = document.createElement('h2');
    heading.id = 'wf-further-ahead-h';
    attach(heading);
    run(base());
    expect(useLensPastWeek.mock.calls[0][0].getFocusTarget()).toBe(heading);
  });

  it('finds no focus target while the heading is not drawn', () => {
    run(base());
    expect(useLensPastWeek.mock.calls[0][0].getFocusTarget()).toBeNull();
  });

  it('keeps the focus target function across renders', () => {
    const inputs = base();
    const { rerender } = run(inputs);
    rerender({ ...inputs });
    const [first, second] = useLensPastWeek.mock.calls.map(([args]) => args.getFocusTarget);
    expect(second).toBe(first);
  });

  it('returns the past-week state as given', () => {
    const state = { hidden: true, attachLens: () => {}, focusProps: {} };
    useLensPastWeek.mockReturnValueOnce(state);
    expect(run(base()).result.current.lensPast).toBe(state);
  });
});

describe('useShellLensPlan reserve', () => {
  it('is handed the shell root', () => {
    run(base());
    expect(useLensReserve.mock.calls[0][0]).toBe(shellRef);
  });

  it('assumes the lens gone while no verdict shows', () => {
    run({ ...base(), windowCards: [OPEN_CARD] });
    expect(useLensReserve.mock.calls[0][1]).toEqual({ hidden: true });
  });

  it('assumes the lens drawn while the verdict shows', () => {
    run(base());
    expect(useLensReserve.mock.calls[0][1]).toEqual({ hidden: false });
  });

  it('ignores the past-week hidden flag', () => {
    useLensPastWeek.mockReturnValue({ hidden: true });
    run({ ...base(), windowCards: [OPEN_CARD] });
    expect(useLensReserve.mock.calls[0][1]).toEqual({ hidden: true });
  });
});

describe('useShellLensPlan applyConflictAction', () => {
  it('selects the offered tier for a reach action', () => {
    const inputs = base();
    run(inputs).result.current.applyConflictAction({ kind: 'reach', id: '150' });
    expect(inputs.reachLens.selectTier).toHaveBeenCalledTimes(1);
    expect(inputs.reachLens.selectTier).toHaveBeenCalledWith('150');
  });

  it('leaves the floor alone for a reach action', () => {
    const inputs = base();
    run(inputs).result.current.applyConflictAction({ kind: 'reach', id: '150' });
    expect(inputs.ratingLens.selectFloor).not.toHaveBeenCalled();
  });

  it('selects the offered floor for a rating action', () => {
    const inputs = base();
    run(inputs).result.current.applyConflictAction({ kind: 'rating', id: '3' });
    expect(inputs.ratingLens.selectFloor).toHaveBeenCalledTimes(1);
    expect(inputs.ratingLens.selectFloor).toHaveBeenCalledWith('3');
  });

  it('leaves the tier alone for a rating action', () => {
    const inputs = base();
    run(inputs).result.current.applyConflictAction({ kind: 'rating', id: '3' });
    expect(inputs.reachLens.selectTier).not.toHaveBeenCalled();
  });

  it.each([[{ kind: 'other', id: 'x' }], [{}], [null], [undefined]])('does nothing for %j', (action) => {
    const inputs = base();
    run(inputs).result.current.applyConflictAction(action);
    expect(inputs.reachLens.selectTier).not.toHaveBeenCalled();
    expect(inputs.ratingLens.selectFloor).not.toHaveBeenCalled();
    expect(frames).toHaveLength(0);
  });

  it('defers the focus move one frame', () => {
    run(base()).result.current.applyConflictAction({ kind: 'reach', id: '150' });
    expect(frames).toHaveLength(1);
  });

  it('still defers the focus move when there is no reach lens', () => {
    const { result } = run({ ...base(), reachLens: null });
    expect(() => result.current.applyConflictAction({ kind: 'reach', id: '150' })).not.toThrow();
    expect(frames).toHaveLength(1);
  });

  it('still defers the focus move when there is no rating lens', () => {
    const { result } = run({ ...base(), ratingLens: null });
    expect(() => result.current.applyConflictAction({ kind: 'rating', id: '3' })).not.toThrow();
    expect(frames).toHaveLength(1);
  });

  it('tolerates no target at all when the frame runs', () => {
    run(base()).result.current.applyConflictAction({ kind: 'reach', id: '150' });
    expect(() => frames[0]()).not.toThrow();
  });

  it('prefers the first heat card button', () => {
    const card = document.createElement('button');
    card.dataset.testid = 'wf-heat-card-button';
    const verdict = document.createElement('button');
    verdict.dataset.testid = 'window-first-lens-verdict-act';
    attach(verdict, card);
    run(base()).result.current.applyConflictAction({ kind: 'reach', id: '150' });
    frames[0]();
    expect(document.activeElement).toBe(card);
  });

  it('falls back to the verdict button', () => {
    const verdict = document.createElement('button');
    verdict.dataset.testid = 'window-first-lens-verdict-act';
    const readout = document.createElement('span');
    readout.dataset.testid = 'window-first-lens-readout';
    readout.tabIndex = -1;
    attach(readout, verdict);
    run(base()).result.current.applyConflictAction({ kind: 'reach', id: '150' });
    frames[0]();
    expect(document.activeElement).toBe(verdict);
  });

  it('falls back to the readout last', () => {
    const readout = document.createElement('span');
    readout.dataset.testid = 'window-first-lens-readout';
    readout.tabIndex = -1;
    attach(readout);
    run(base()).result.current.applyConflictAction({ kind: 'reach', id: '150' });
    frames[0]();
    expect(document.activeElement).toBe(readout);
  });

  it('is a new function every render', () => {
    const inputs = base();
    const { result, rerender } = run(inputs);
    const before = result.current.applyConflictAction;
    rerender({ ...inputs });
    expect(result.current.applyConflictAction).not.toBe(before);
  });

  it('reads the lens of the render it was made in', () => {
    const inputs = base();
    const { result, rerender } = run(inputs);
    const next = { ...inputs, reachLens: reachLens() };
    rerender(next);
    result.current.applyConflictAction({ kind: 'reach', id: '90' });
    expect(next.reachLens.selectTier).toHaveBeenCalledWith('90');
    expect(inputs.reachLens.selectTier).not.toHaveBeenCalled();
  });
});
