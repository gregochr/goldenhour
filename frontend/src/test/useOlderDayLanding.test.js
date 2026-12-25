/**
 * `useOlderDayLanding` on its own, for the two inputs a `MapView` suite never hands it: no load on offer, and a map
 * with neither a window on screen nor a map view around it.
 */
import { describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useOlderDayLanding } from '../hooks/useOlderDayLanding.js';
import { EVENT_KIND } from '../utils/mapEvents.js';

const DAY = '2026-01-12';
const ROW = { id: `solar:${DAY}:SUNSET`, kind: EVENT_KIND.SOLAR, date: DAY, eventType: 'SUNSET' };

const inputs = (over = {}) => ({
  canLoadOlder: true,
  olderDayDate: DAY,
  olderDayLoading: null,
  onLoadOlderDay: vi.fn(),
  activeMapEvent: null,
  mapEvents: [],
  applyEvRow: vi.fn(),
  mapScreen: null,
  winPillRef: { current: null },
  setOpenMapMenu: vi.fn(),
  ...over,
});

const mount = (props) => renderHook((p) => useOlderDayLanding(p), { initialProps: props });

describe('useOlderDayLanding', () => {
  it('asks for nothing when no older day is offered', () => {
    const props = inputs({ canLoadOlder: false });
    const { result } = mount(props);

    act(() => result.current.loadOlderFromPeek());

    expect(props.onLoadOlderDay).not.toHaveBeenCalled();
  });

  it('lands on a map that had no window and has no map view around it', async () => {
    const props = inputs();
    const { result, rerender } = mount(props);
    act(() => result.current.startOlderLoad());

    rerender({ ...props, olderDayLoading: DAY });
    await act(async () => { rerender({ ...props, mapEvents: [ROW] }); });

    expect(props.onLoadOlderDay).toHaveBeenCalledWith(DAY);
    expect(props.applyEvRow).toHaveBeenCalledWith(ROW);
  });
});
