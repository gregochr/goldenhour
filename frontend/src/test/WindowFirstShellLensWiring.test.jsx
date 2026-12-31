import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import { renderLensShell, lensShellCtx, stubLensObservers } from './shellLensHarness.jsx';
import { act, fireEvent, screen } from '@testing-library/react';
import { FURTHER_AHEAD_HEADING_ID } from '../utils/screenSections.js';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';

/**
 * What the shell hands its lens (plan W6), read back through the rendered page so a dropped or swapped argument shows.
 * With `WindowFirstShellSticky`, `…LensPastWeek` and `…LensConflict`, a mutation at every call site of
 * `useShellLens`, `useShellLensPlan` and `ShellLensBar` is killed, with ONE exception: the shell's `origin` argument to
 * `useShellLensPlan`. `buildPlanConflict` reads it only when no wider reach tier exists, a branch the real data never
 * reaches (an unlimited tier always helps), so no away verdict can be rendered through the shell. `useShellLensPlan.test.jsx`
 * pins that argument against a spy. The phone arm is used because the bar draws its sheet there.
 */
const TODAY = '2026-08-08';
let mockIsMobile = false;
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => mockIsMobile }));

let observers;
const SPOT = {
  key: '1', locationId: 1, locationName: 'Bamburgh Beach', regionName: 'Coast', rating: 3, driveMinutes: 30,
};
const CARD = {
  key: `${TODAY}:SUNSET`, kicker: 'Today', when: 'sunset', time: '20:41', allSpots: [SPOT], pool: [SPOT], spots: [],
};
/** The Worth it floor has shut a plan that tops out at Maybe, inside a 45 minute reach. */
const floorShut = (reachMeasured) => ({
  ...lensShellCtx(TODAY),
  windowCards: [CARD],
  reachMeasured,
  ratingLens: {
    floor: { id: '4', min: 4, label: 'Worth it' }, floorId: '4', minRating: 4, selectFloor: vi.fn(),
  },
});

beforeEach(() => {
  localStorage.clear();
  mockIsMobile = true;
  observers = [];
  stubLensObservers(observers);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const show = (ctx = lensShellCtx(TODAY)) => {
  vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue(ctx);
  return renderLensShell();
};
const observerOf = (testId) => observers.findLast((o) => o.element?.dataset?.testid === testId);

const filters = () => screen.getByTestId('window-first-lens-filters');
const sheet = () => screen.queryByRole('dialog', { name: 'Drive and rating' });

describe('WindowFirstShell, the origin the lens bar names', () => {
  it('names an away origin on the lens button', () => {
    show({ ...lensShellCtx(TODAY), origin: { id: 3, name: 'The Lake District', baseName: 'Keswick' } });
    expect(filters()).toHaveAccessibleName('45 min drive, Any rating, today only, Drive from Keswick');
  });

  it('names no origin when at home', () => {
    show();
    expect(filters()).toHaveAccessibleName('45 min drive, Any rating, today only');
  });
});

describe('WindowFirstShell, the lens sheet state', () => {
  it('opens the sheet when the lens button is pressed', () => {
    show();
    fireEvent.click(filters());
    expect(sheet()).not.toBeNull();
  });

  it('keeps the sheet closed until the button is pressed', () => {
    show();
    expect(sheet()).toBeNull();
  });
});

describe('WindowFirstShell, the rating lens the bar draws', () => {
  const floor4 = () => {
    const ctx = lensShellCtx(TODAY);
    ctx.ratingLens = {
      floor: { id: '4', min: 4, label: 'Worth it' }, floorId: '4', minRating: 4, selectFloor: vi.fn(),
    };
    return ctx;
  };

  it('shows the real rating floor on the button', () => {
    show(floor4());
    expect(filters()).toHaveAccessibleName('45 min drive, Worth it only, today only');
  });

  it('selects a chosen floor on the rating lens', () => {
    const ctx = floor4();
    show(ctx);
    fireEvent.click(filters());
    fireEvent.click(screen.getByRole('button', { name: 'Maybe and up' }));
    expect(ctx.ratingLens.selectFloor).toHaveBeenCalledWith('3');
  });
});

describe('WindowFirstShell, the reach flag the plan conflict reads', () => {
  it('says the best is in reach when drive times were measured', () => {
    show(floorShut(true));
    expect(screen.getByTestId('window-first-lens-readout')).toHaveTextContent('best in reach is Maybe');
  });

  it('says only that the best is, when no drive time was measured', () => {
    show(floorShut(false));
    expect(screen.getByTestId('window-first-lens-readout')).toHaveTextContent(/best is Maybe/);
    expect(screen.getByTestId('window-first-lens-readout')).not.toHaveTextContent('in reach');
  });
});

describe('WindowFirstShell, the phone arm the past-week guess reads', () => {
  it('watches This week against the phone guess on the phone arm', () => {
    show();
    expect(observerOf('this-week').options.rootMargin).toBe('-57px 0px 0px 0px');
  });

  it('watches This week against the wide guess off the phone arm', () => {
    mockIsMobile = false;
    show();
    expect(observerOf('this-week').options.rootMargin).toBe('-62px 0px 0px 0px');
  });
});

describe('WindowFirstShell, the sheet and the scroll past This week', () => {
  const pastWeek = (top) => act(() => {
    observerOf('this-week').callback([{
      isIntersecting: false, boundingClientRect: { top, bottom: top + 1496 }, rootBounds: { top: 0 },
    }]);
  });

  it('holds the lens drawn and its sheet open while the sheet is up', () => {
    show();
    fireEvent.click(filters());
    pastWeek(-1500);
    expect(sheet()).not.toBeNull();
    expect(screen.getByTestId('window-first-lens')).not.toHaveClass('wf-lens-away');
  });

  it('hands focus to Further ahead, not the inert bar, when it closes past This week', () => {
    // jsdom does not enforce `inert`; a browser refuses the focus, so the test does too.
    const realFocus = HTMLElement.prototype.focus;
    vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function focus(options) {
      if (!this.closest('[inert]')) realFocus.call(this, options);
    });
    show();
    filters().focus();
    fireEvent.click(filters());
    // Focus is in the sheet, as it is for a reader using it.
    act(() => screen.getByTestId('bottom-sheet-close').focus());
    pastWeek(-1500);
    fireEvent.click(screen.getByTestId('bottom-sheet-close'));
    expect(screen.getByTestId('window-first-lens')).toHaveClass('wf-lens-away');
    expect(document.activeElement).toBe(document.getElementById(FURTHER_AHEAD_HEADING_ID));
  });

  it('lets the lens go once the sheet is closed', () => {
    show();
    fireEvent.click(filters());
    pastWeek(-1500);
    fireEvent.click(screen.getByTestId('bottom-sheet-close'));
    expect(sheet()).toBeNull();
    // Closing hands focus back to the lens button, which holds the lens for a keyboard reader; leaving it lets go.
    act(() => screen.getByTestId('window-first-lens-filters').blur());
    expect(screen.getByTestId('window-first-lens')).toHaveClass('wf-lens-away');
  });
});

describe('WindowFirstShell, a keyboard focus in the lens', () => {
  it('holds the lens drawn while the This week section is scrolled past', () => {
    mockIsMobile = false;
    vi.spyOn(Element.prototype, 'matches').mockImplementation(function matches(selector) {
      if (selector === ':focus-visible') return true;
      return Element.prototype.webkitMatchesSelector.call(this, selector);
    });
    show();
    act(() => screen.getByRole('button', { name: '45 min' }).focus());
    act(() => {
      observerOf('this-week').callback([{
        isIntersecting: false, boundingClientRect: { top: -1500, bottom: -4 }, rootBounds: { top: 0 },
      }]);
    });
    expect(screen.getByTestId('window-first-lens')).not.toHaveClass('wf-lens-away');
  });
});
