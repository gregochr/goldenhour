/**
 * `useOlderDayLanding` on its own: no load on offer, a map with neither a window on screen nor a map view around it,
 * and a second Load pressed between one day's rows arriving and its landing, which a `MapView` suite cannot time.
 */
import { describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useLayoutEffect } from 'react';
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

  it('a next day asked for before the last one has landed is the one it lands on', async () => {
    const NEXT = '2026-01-11';
    const NEXT_ROW = { ...ROW, id: `solar:${NEXT}:SUNSET`, date: NEXT };
    const props = inputs();
    // A layout effect runs after the commit that brings the rows and before the hook's own effect.
    const { result, rerender } = renderHook((p) => {
      const api = useOlderDayLanding(p);
      useLayoutEffect(() => { if (p.pressNext) api.startOlderLoad(); });
      return api;
    }, { initialProps: props });
    act(() => result.current.startOlderLoad());
    rerender({ ...props, olderDayLoading: DAY });
    const arrived = { ...props, olderDayDate: NEXT, mapEvents: [ROW] };
    await act(async () => { rerender({ ...arrived, pressNext: true }); });

    rerender({ ...arrived, olderDayLoading: NEXT });
    await act(async () => { rerender({ ...arrived, mapEvents: [NEXT_ROW, ROW] }); });

    expect(props.applyEvRow.mock.calls).toEqual([[NEXT_ROW]]);
  });
});
