/**
 * The controller stubs that `MapCanvasControllers` and `MapCanvasLayers` share: each draws one testid and records its
 * props in {@link seen}. Import this file before the component under test, so that its `vi.mock` calls are registered.
 */
import React from 'react';
import { vi } from 'vitest';

/** The latest props each stub was drawn with, by testid; clear it in `beforeEach`. */
export const seen = {};

/**
 * A stand-in component that records its props and draws one testid.
 *
 * @param {string} name the testid, and the key in {@link seen}
 * @returns {Function} the component
 */
export function stub(name) {
  return function Stub(props) {
    seen[name] = props;
    return <div data-testid={name} />;
  };
}

vi.mock('../components/map/AskCameraController.jsx', () => ({ default: (p) => stub('ask-camera')(p) }));
vi.mock('../components/map/AttributionToggle.jsx', () => ({ default: (p) => stub('attribution')(p) }));
vi.mock('../components/map/MapCredit.jsx', () => ({ default: (p) => stub('map-credit')(p) }));
vi.mock('../components/map/controllers/ZoomTracker.jsx', () => ({ default: (p) => stub('zoom-tracker')(p) }));
vi.mock('../components/map/controllers/ZoomControlPositioner.jsx', () => ({
  default: (p) => stub('zoom-positioner')(p),
}));
vi.mock('../components/map/controllers/BoundsTracker.jsx', () => ({ default: (p) => stub('bounds-tracker')(p) }));
vi.mock('../components/map/camera/FlyToController.jsx', () => ({ default: (p) => stub('fly-to')(p) }));
vi.mock('../components/map/camera/FitBoundsController.jsx', () => ({ default: (p) => stub('fit-bounds')(p) }));
vi.mock('../components/map/controllers/SheetDismissOnMapTouch.jsx', () => ({
  default: (p) => stub('sheet-dismiss')(p),
}));
vi.mock('../components/map/controllers/TideUpsellDismissOnMapMove.jsx', () => ({
  default: (p) => stub('tide-dismiss')(p),
}));
vi.mock('../components/map/controllers/MapBackgroundClickController.jsx', () => ({
  default: (p) => stub('background-click')(p),
}));
vi.mock('../components/map/controllers/MapSizeSync.jsx', () => ({ default: (p) => stub('size-sync')(p) }));
vi.mock('../components/map/controllers/CentreOnHomeControl.jsx', () => ({
  default: (p) => stub('centre-home')(p),
}));
