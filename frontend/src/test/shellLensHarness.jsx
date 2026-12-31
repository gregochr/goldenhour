import React from 'react';
import { vi } from 'vitest';
import { render } from '@testing-library/react';
import WindowFirstShell from '../components/WindowFirstShell.jsx';
import { registerMapDoor } from './shellMapDoor.js';
import { FORTY_FIVE_TIER, reachLensFixture, shellContext } from './shellContextFixtures.js';

/**
 * The minimum a lens-focused shell test needs: an empty briefing context with both lenses, observers that record
 * themselves so a test can drive them by hand, and the bare shell render. Shared so `WindowFirstShellLensPastWeek.test.jsx`
 * does not carry a copy of the boilerplate its sibling shell tests each hold.
 */

/** The briefing context value: no cards, no places, a 45-minute reach tier and no rating floor. */
export const lensShellCtx = (today = '2026-08-08') => shellContext(
  { reachLens: reachLensFixture(FORTY_FIVE_TIER) }, { today },
);

/**
 * Stubs IntersectionObserver (each instance pushes itself onto {@code observers}) and ResizeObserver (inert).
 *
 * @param {Array} observers the array each IntersectionObserver records itself in
 */
export function stubLensObservers(observers) {
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback, options) {
      this.callback = callback;
      this.options = options;
      observers.push(this);
    }

    observe(element) { this.element = element; }

    disconnect() {}
  });
  vi.stubGlobal('ResizeObserver', class {
    observe() {}

    unobserve() {}

    disconnect() {}
  });
}

/** Renders the shell with no locations and the shared map door. */
export const renderLensShell = () => render(
  <WindowFirstShell
    onOpenSettings={vi.fn()}
    onSignOut={vi.fn()}
    onShowOnMap={vi.fn()}
    locations={[]}
    registerOpenMap={registerMapDoor}
  />,
);
