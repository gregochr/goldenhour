/**
 * `ZoomControlPositioner` — moves Leaflet's own zoom control to another corner after mount, guarded because
 * harness `useMap()` stubs carry no `zoomControl`.
 */
import React from 'react';
import {
  describe, it, expect, beforeEach, vi,
} from 'vitest';
import { render } from '@testing-library/react';

let fakeMap;
vi.mock('react-leaflet', () => ({ useMap: () => fakeMap }));

import ZoomControlPositioner from '../components/map/controllers/ZoomControlPositioner.jsx';

let setPosition;

beforeEach(() => {
  setPosition = vi.fn();
  fakeMap = { zoomControl: { setPosition } };
});

describe('ZoomControlPositioner', () => {
  it('moves the zoom control to the requested corner', () => {
    render(<ZoomControlPositioner position="bottomright" />);

    expect(setPosition).toHaveBeenCalledWith('bottomright');
  });

  it('moves it again when the position changes', () => {
    const view = render(<ZoomControlPositioner position="bottomright" />);
    view.rerender(<ZoomControlPositioner position="topleft" />);

    expect(setPosition).toHaveBeenLastCalledWith('topleft');
  });

  it('tolerates a map with no zoom control, and a null map', () => {
    fakeMap = {};
    expect(() => render(<ZoomControlPositioner position="bottomright" />)).not.toThrow();
    fakeMap = null;
    expect(() => render(<ZoomControlPositioner position="bottomright" />)).not.toThrow();
  });
});
