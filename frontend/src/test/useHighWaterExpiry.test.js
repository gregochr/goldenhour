/**
 * `useHighWaterExpiry` on its own, for the list shapes a `MapView` suite never builds: a date with nothing the reader
 * can be moved to, where the move falls back to the first row of the list, and no auto-selected event.
 */
import { describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useHighWaterExpiry } from '../hooks/useHighWaterExpiry.js';
import { EVENT_KIND, HIGH_WATER } from '../utils/mapEvents.js';

const TODAY = '2026-01-12';
const HW_ROW = { id: 'hw', kind: EVENT_KIND.HW, date: TODAY, eventType: HIGH_WATER };

const inputs = (over = {}) => ({
  onHighWaterRow: true,
  activeMapEvent: HW_ROW,
  eventType: HIGH_WATER,
  activeEvIndex: 0,
  mapEvents: [HW_ROW],
  paneVisible: true,
  date: TODAY,
  autoEventType: null,
  setEventType: vi.fn(),
  setLocalNightDate: vi.fn(),
  mapTodayStr: TODAY,
  auroraNight: null,
  onSelectDate: vi.fn(),
  clockTicks: {},
  forwardedDateRef: { current: null },
  pendingTopicAnnounceRef: { current: null },
  ...over,
});

/** Mounts on the High-water row, then takes it away, leaving `rows`. */
async function expire(rows, over = {}) {
  const props = inputs(over);
  const { rerender } = renderHook((p) => useHighWaterExpiry(p), { initialProps: props });
  await act(async () => {
    rerender({
      ...props, onHighWaterRow: false, activeMapEvent: null, activeEvIndex: -1, mapEvents: rows,
    });
  });
  return props;
}

describe('useHighWaterExpiry', () => {
  it('falls back to a sunset when no event is auto-selected and the date moved from outside', async () => {
    const props = await expire([{ id: 'x', kind: EVENT_KIND.SOLAR, date: TODAY }], { date: '2026-01-13' });

    const update = props.setEventType.mock.calls[0][0];
    expect(update(HIGH_WATER)).toBe('SUNSET');
    expect(update('SUNRISE')).toBe('SUNRISE');
  });

  it('with nothing to move to, keeps a night the parent would refuse as the map\'s own, named by its label', async () => {
    const night = {
      id: 'n', kind: EVENT_KIND.ASTRO, date: '2026-01-10', eventType: 'OTHER', label: 'Dark sky', past: false,
    };

    const props = await expire([night]);

    expect(props.setLocalNightDate).toHaveBeenCalledWith('2026-01-10');
    expect(props.onSelectDate).not.toHaveBeenCalled();
    expect(props.pendingTopicAnnounceRef.current).toBe('High water has passed: now Dark sky');
  });

  it('hands a past row it has to fall back on to the parent marked as past', async () => {
    const past = {
      id: 'p', kind: EVENT_KIND.SOLAR, date: '2026-01-11', eventType: 'SUNSET', past: true, inForecastDomain: true,
    };

    const props = await expire([past]);

    expect(props.onSelectDate).toHaveBeenCalledWith('2026-01-11', { isNight: false, isPast: true });
  });
});
