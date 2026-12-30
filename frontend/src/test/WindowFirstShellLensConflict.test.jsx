import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import { lensShellCtx, stubLensObservers, renderLensShell as renderShell } from './shellLensHarness.jsx';

/**
 * The shell's plan-conflict verdict and the action it offers (plan W6, "First"). The lens bar prints the line
 * `buildPlanConflict` builds, and pressing its button hands the descriptor back to the shell, which moves the page-wide
 * lens (`reachLens.selectTier` for a reach action, `ratingLens.selectFloor` for a rating one) and then, a frame later,
 * moves focus off the button that is about to unmount.
 *
 * <p>Written against the shell as it stood before the lens moved out, so it pins the behaviour, not the file it lives in.
 */
const TODAY = '2026-08-08';

const SPOT = {
  key: '1', locationId: 1, locationName: 'Bamburgh Beach', regionName: 'Coast', rating: 3, driveMinutes: 100,
};

/** A window card with the spot sets the gates would have produced, written out by hand. */
const card = ({ pool, spots }) => ({
  key: `${TODAY}:SUNSET`, kicker: 'Today', when: 'sunset', time: '20:41', allSpots: [SPOT], pool, spots,
});

/** Nothing within 45 minutes: the reach axis has shut the plan, and 2h 30m is the first tier that would help. */
const reachShut = () => {
  const ctx = lensShellCtx(TODAY);
  ctx.windowCards = [card({ pool: [], spots: [] })];
  return ctx;
};

/** Reach is open ("Any") but the Worth it floor shuts every spot: the plan tops out at Maybe. */
const ratingShut = () => {
  const ctx = lensShellCtx(TODAY);
  ctx.reachLens = { ...ctx.reachLens, tier: { id: 'any', label: 'Any', limitMinutes: null }, tierId: 'any' };
  ctx.ratingLens = {
    ...ctx.ratingLens, floor: { id: '4', min: 4, label: 'Worth it' }, floorId: '4', minRating: 4,
  };
  ctx.windowCards = [card({ pool: [SPOT], spots: [] })];
  return ctx;
};

let frames;

/** Nodes a test puts on the page; removed after each test, pass or fail. */
const attached = [];
const attach = (...nodes) => {
  document.body.append(...nodes);
  attached.push(...nodes);
};

beforeEach(() => {
  localStorage.clear();
  stubLensObservers([]);
  frames = [];
  // A frame that waits for the test, so the focus move is observed after the press and not during it.
  vi.stubGlobal('requestAnimationFrame', (callback) => frames.push(callback));
});

afterEach(() => {
  attached.splice(0).forEach((node) => node.remove());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const press = () => fireEvent.click(screen.getByTestId('window-first-lens-verdict-act'));
/** Renders the shell over `ctx` and presses the verdict's action. */
const renderAndPress = (ctx) => {
  vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue(ctx);
  renderShell();
  press();
};
const runFrames = () => act(() => { frames.splice(0).forEach((callback) => callback()); });

describe('WindowFirstShell, the plan-conflict verdict action', () => {
  it('shows the rating verdict with its dropping action', () => {
    vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue(ratingShut());
    renderShell();
    expect(screen.getByTestId('window-first-lens-verdict-act')).toHaveAccessibleName('Drop to Maybe and up');
  });

  it('shows the reach verdict with its widening action', () => {
    vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue(reachShut());
    renderShell();
    expect(screen.getByTestId('window-first-lens-verdict-act')).toHaveAccessibleName('Widen to 2h 30min');
  });

  it('selects the offered tier on the reach lens when a reach action is pressed', () => {
    const ctx = reachShut();
    renderAndPress(ctx);
    expect(ctx.reachLens.selectTier).toHaveBeenCalledTimes(1);
    expect(ctx.reachLens.selectTier).toHaveBeenCalledWith('150');
  });

  it('leaves the rating floor alone when a reach action is pressed', () => {
    const ctx = reachShut();
    renderAndPress(ctx);
    expect(ctx.ratingLens.selectFloor).not.toHaveBeenCalled();
  });

  it('selects the offered floor on the rating lens when a rating action is pressed', () => {
    const ctx = ratingShut();
    renderAndPress(ctx);
    expect(ctx.ratingLens.selectFloor).toHaveBeenCalledTimes(1);
    expect(ctx.ratingLens.selectFloor).toHaveBeenCalledWith('3');
  });

  it('leaves the reach tier alone when a rating action is pressed', () => {
    const ctx = ratingShut();
    renderAndPress(ctx);
    expect(ctx.reachLens.selectTier).not.toHaveBeenCalled();
  });

  it('moves no focus in the press itself, only a frame later', () => {
    vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue(reachShut());
    renderShell();
    const button = screen.getByTestId('window-first-lens-verdict-act');
    button.focus();
    press();
    expect(frames).toHaveLength(1);
    expect(document.activeElement).toBe(button);
  });

  it('focuses the first heat card button, in document order, once the frame runs', () => {
    vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue(reachShut());
    renderShell();
    const card1 = document.createElement('button');
    card1.setAttribute('data-testid', 'wf-heat-card-button');
    const card2 = document.createElement('button');
    card2.setAttribute('data-testid', 'wf-heat-card-button');
    attach(card1, card2);
    press();
    runFrames();
    expect(document.activeElement).toBe(card1);
  });

  it('falls back to the verdict button when no heat card button is drawn', () => {
    renderAndPress(reachShut());
    runFrames();
    expect(document.activeElement).toBe(screen.getByTestId('window-first-lens-verdict-act'));
  });

  it('falls back to the readout when the pressed button has unmounted and no heat card button is drawn', () => {
    const ctx = reachShut();
    // The real lens change unmounts the verdict's button on the very commit that follows the press.
    ctx.reachLens.selectTier = vi.fn(() => screen.getByTestId('window-first-lens-verdict-act').remove());
    renderAndPress(ctx);
    runFrames();
    expect(document.activeElement).toBe(screen.getByTestId('window-first-lens-readout'));
  });
});
