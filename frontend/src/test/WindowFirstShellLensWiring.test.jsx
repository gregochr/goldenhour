import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import { renderLensShell, lensShellCtx, stubLensObservers } from './shellLensHarness.jsx';
import { act, fireEvent, screen } from '@testing-library/react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';

/**
 * What the shell hands its lens (plan W6), read back through the rendered page so a dropped or swapped argument shows.
 * With `WindowFirstShellSticky`, `…LensPastWeek` and `…LensConflict`, a mutation at every call site of
 * `useShellLens`, `useShellLensPlan` and `ShellLensBar` is killed, with ONE exception: the shell's `origin` argument to
 * `useShellLensPlan`. `buildPlanConflict` reads it only when no wider reach tier exists, a branch the real data never
 * reaches (an unlimited tier always helps), so no away verdict can be rendered through the shell. `useShellLensPlan.test.jsx`
 * pins that argument against a spy. The phone arm is used because the bar draws its popovers there.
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

describe('WindowFirstShell, the origin the lens bar names', () => {
  it('names an away origin on the Drive button', () => {
    show({ ...lensShellCtx(TODAY), origin: { id: 3, name: 'The Lake District', baseName: 'Keswick' } });
    expect(screen.getByRole('button', { name: 'From Keswick 45 min' })).toBeInTheDocument();
  });

  it('names home on the Drive button when there is no away origin', () => {
    show();
    expect(screen.getByRole('button', { name: 'Drive 45 min' })).toBeInTheDocument();
  });
});

describe('WindowFirstShell, the lens popover state', () => {
  it('opens the Drive popover when its button is pressed', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Drive 45 min' }));
    expect(screen.getByTestId('window-first-lens-tiers-pop')).toBeInTheDocument();
  });

  it('keeps the Drive popover closed until its button is pressed', () => {
    show();
    expect(screen.queryByTestId('window-first-lens-tiers-pop')).toBeNull();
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

  it('shows the real rating floor on the Rated button', () => {
    show(floor4());
    expect(screen.getByRole('button', { name: 'Rated Worth it' })).toBeInTheDocument();
  });

  it('selects a chosen floor on the rating lens', () => {
    const ctx = floor4();
    show(ctx);
    fireEvent.click(screen.getByRole('button', { name: /^Rated / }));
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
    expect(observerOf('this-week').options.rootMargin).toBe('-102px 0px 0px 0px');
  });

  it('watches This week against the wide guess off the phone arm', () => {
    mockIsMobile = false;
    show();
    expect(observerOf('this-week').options.rootMargin).toBe('-62px 0px 0px 0px');
  });
});

describe('WindowFirstShell, the popover when the lens is scrolled past', () => {
  const pastWeek = (top) => act(() => {
    observerOf('this-week').callback([{
      isIntersecting: false, boundingClientRect: { top, bottom: top + 1496 }, rootBounds: { top: 0 },
    }]);
  });

  it('closes the Drive popover once This week is behind the reader', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Drive 45 min' }));
    pastWeek(-1500);
    expect(screen.queryByTestId('window-first-lens-tiers-pop')).toBeNull();
  });

  it('leaves the Drive popover closed when the reader scrolls back up', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Drive 45 min' }));
    pastWeek(-1500);
    act(() => {
      observerOf('this-week').callback([{
        isIntersecting: true, boundingClientRect: { top: -300, bottom: 1200 }, rootBounds: { top: 0 },
      }]);
    });
    expect(screen.queryByTestId('window-first-lens-tiers-pop')).toBeNull();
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
