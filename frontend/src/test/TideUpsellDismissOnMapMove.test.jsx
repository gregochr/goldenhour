/**
 * `TideUpsellDismissOnMapMove` — closes the tide upsell on a hand drag or zoom; a `zoomstart` inside any of the
 * stamped programmatic-move windows is not a hand.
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

import TideUpsellDismissOnMapMove from '../components/map/controllers/TideUpsellDismissOnMapMove.jsx';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(10_000);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('TideUpsellDismissOnMapMove', () => {
  it('closes on a dragstart while open', () => {
    const onClose = vi.fn();
    render(<TideUpsellDismissOnMapMove open onClose={onClose} ownMoveUntil={[{ current: 0 }]} />);

    handlers.dragstart();

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on a hand zoomstart when every window has lapsed', () => {
    const onClose = vi.fn();
    render(<TideUpsellDismissOnMapMove
      open
      onClose={onClose}
      ownMoveUntil={[{ current: 0 }, { current: 9_000 }]}
    />);

    handlers.zoomstart();

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('ignores a zoomstart inside any one of the windows', () => {
    const onClose = vi.fn();
    render(<TideUpsellDismissOnMapMove
      open
      onClose={onClose}
      ownMoveUntil={[{ current: 0 }, { current: 10_500 }]}
    />);

    handlers.zoomstart();

    expect(onClose).not.toHaveBeenCalled();
  });

  it('does nothing when closed', () => {
    const onClose = vi.fn();
    render(<TideUpsellDismissOnMapMove open={false} onClose={onClose} ownMoveUntil={[{ current: 0 }]} />);

    handlers.dragstart();
    handlers.zoomstart();

    expect(onClose).not.toHaveBeenCalled();
  });
});
