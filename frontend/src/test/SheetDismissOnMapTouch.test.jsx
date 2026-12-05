/**
 * `SheetDismissOnMapTouch` — any hand on the map collapses the peek sheet; a `zoomstart` inside the camera's own
 * `ownMoveUntil` window does not (Ask's camera would otherwise minimise the answer it just landed).
 */
import React from 'react';
import {
  describe, it, expect, beforeEach, afterEach, vi,
} from 'vitest';
import { render } from '@testing-library/react';

let handlers;
vi.mock('react-leaflet', () => ({
  useMapEvents: (h) => { handlers = h; return null; },
}));

import SheetDismissOnMapTouch from '../components/map/controllers/SheetDismissOnMapTouch.jsx';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(10_000);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('SheetDismissOnMapTouch', () => {
  it.each(['mousedown', 'touchstart', 'dragstart'])('collapses on %s while open', (event) => {
    const onCollapse = vi.fn();
    render(<SheetDismissOnMapTouch open onCollapse={onCollapse} ownMoveUntil={{ current: 0 }} />);

    handlers[event]();

    expect(onCollapse).toHaveBeenCalledTimes(1);
  });

  it('collapses on a hand zoomstart outside the camera window', () => {
    const onCollapse = vi.fn();
    render(<SheetDismissOnMapTouch open onCollapse={onCollapse} ownMoveUntil={{ current: 9_999 }} />);

    handlers.zoomstart();

    expect(onCollapse).toHaveBeenCalledTimes(1);
  });

  it('ignores a zoomstart inside the camera window, but still collapses on a press', () => {
    const onCollapse = vi.fn();
    render(<SheetDismissOnMapTouch open onCollapse={onCollapse} ownMoveUntil={{ current: 10_500 }} />);

    handlers.zoomstart();
    expect(onCollapse).not.toHaveBeenCalled();

    handlers.mousedown();
    expect(onCollapse).toHaveBeenCalledTimes(1);
  });

  it('does nothing when closed', () => {
    const onCollapse = vi.fn();
    render(<SheetDismissOnMapTouch open={false} onCollapse={onCollapse} ownMoveUntil={{ current: 0 }} />);

    ['mousedown', 'touchstart', 'dragstart', 'zoomstart'].forEach((e) => handlers[e]());

    expect(onCollapse).not.toHaveBeenCalled();
  });
});
