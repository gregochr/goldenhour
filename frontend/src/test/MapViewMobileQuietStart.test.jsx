/**
 * The Map tab's phone "quiet start" (map-mobile-sheet-plan.md §3 M1,
 * `docs/design/map-mobile-sheet/README.md` "Interactions" 1 and the Frame section's toast line).
 *
 * <p>One claim, phone-only and pinned against the SAME desktop control so a regression cannot hide
 * behind "well it never ran on this fixture at all". (The first claim, that the landing card never
 * opens on the phone, went with the card: `map-landing-nocard-plan.md` P1.)
 *
 * <ul>
 *   <li>The "★ PhotoCast-scored locations shown" toast (the TAB's own copy, gated on
 *   `solarWindowOnScreen()` — the OVERLAY's copy is untouched and out of scope) gains
 *   `wf-map-scored-legend-gone` 3,000 ms after its `|date|eventType|` key last changed, on the
 *   phone only; a window change resets the clock, and the desktop control never gains the class at
 *   all, however long the clock runs.</li>
 * </ul>
 */
import React from 'react';
import {
  phoneState, resetPhoneState, mountsOf, makeLocation, heatProp, TODAY,
} from './mapViewPhoneMocks.jsx';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';

vi.mock('../components/map/MapLabels.jsx', () => ({ default: () => null }));
vi.mock('../components/BottomSheet.jsx', () => ({ default: ({ children }) => <div>{children}</div> }));

import MapView from '../components/MapView.jsx';

function mapElement(props = {}) {
  return (
    <MapView
      locations={[makeLocation()]}
      date={TODAY}
      autoEventType={null}
      heat={heatProp()}
      {...props}
    />
  );
}

const { renderMap, rerenderMap } = mountsOf(mapElement);

beforeEach(() => {
  resetPhoneState();
  localStorage.clear();
});
afterEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe('the scored-locations toast fades on the phone after 3,000 ms (map-mobile-sheet-plan.md §3 M1 task 2)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date(`${TODAY}T09:40:00Z`));
  });

  const briefingScores = () => new Map([
    [`North East|${TODAY}|SUNRISE|Bamburgh`, { rating: 4 }],
    [`North East|${TODAY}|SUNSET|Bamburgh`, { rating: 4 }],
  ]);

  const elapse = async (ms) => { await act(async () => { vi.advanceTimersByTime(ms); }); };
  const toast = () => screen.getByTestId('photocast-scored-legend');

  it('gains `wf-map-scored-legend-gone` + `aria-hidden` at 3,000 ms, not at 2,999 ms — phone only', async () => {
    phoneState.isMobile = true;
    await renderMap({ briefingScores: briefingScores() });
    expect(toast()).toBeInTheDocument();
    expect(toast()).not.toHaveClass('wf-map-scored-legend-gone');
    expect(toast()).not.toHaveAttribute('aria-hidden', 'true');

    await elapse(2999);
    expect(toast()).not.toHaveClass('wf-map-scored-legend-gone');

    await elapse(1);
    expect(toast()).toHaveClass('wf-map-scored-legend-gone');
    expect(toast()).toHaveAttribute('aria-hidden', 'true');
  });

  it('a window change resets the 3 s clock — selecting the OTHER event of the same day re-shows it', async () => {
    phoneState.isMobile = true;
    await renderMap({ briefingScores: briefingScores() });
    await elapse(3000);
    expect(toast()).toHaveClass('wf-map-scored-legend-gone');

    // ⚠️ M2 (map-mobile-sheet-plan.md §3 M2 task 4): on the phone the pill body opens the peek
    // sheet's Windows section now, never the desktop dropdown — `wf-map-peek-win-row`, not
    // `wf-win-row`.
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    const sunriseRow = screen.getAllByTestId('wf-map-peek-win-row')
      .find((r) => r.getAttribute('data-ev-id') === `solar:${TODAY}:SUNRISE`);
    expect(sunriseRow?.getAttribute('data-ev-id')).toBe(`solar:${TODAY}:SUNRISE`);
    await act(async () => { fireEvent.click(sunriseRow); });

    // The key changed (`|${TODAY}|SUNRISE|` now), so the effect's cleanup ran and reset the class
    // before starting a fresh timer — the toast is back, immediately, with no wait required.
    expect(toast()).not.toHaveClass('wf-map-scored-legend-gone');

    await elapse(2999);
    expect(toast()).not.toHaveClass('wf-map-scored-legend-gone');
    await elapse(1);
    expect(toast()).toHaveClass('wf-map-scored-legend-gone');
  });

  it('the clock starts when the toast is SHOWN, not when the tab mounted — scores landing 5 s after mount still get their 3 s', async () => {
    // A review of M1 found this: keyed on the window alone, a toast whose gate opened after the
    // timer had already fired was born with the class applied — invisible from its first render.
    phoneState.isMobile = true;
    const result = await renderMap({ briefingScores: new Map() });
    expect(screen.queryByTestId('photocast-scored-legend')).not.toBeInTheDocument();
    await elapse(5000);

    await rerenderMap(result, { briefingScores: briefingScores() });
    expect(toast()).toBeInTheDocument();
    expect(toast()).not.toHaveClass('wf-map-scored-legend-gone');
    expect(toast()).not.toHaveAttribute('aria-hidden');

    await elapse(2999);
    expect(toast()).not.toHaveClass('wf-map-scored-legend-gone');
    await elapse(1);
    expect(toast()).toHaveClass('wf-map-scored-legend-gone');
    expect(toast()).toHaveAttribute('aria-hidden', 'true');
  });

  it('unmounting before 3,000 ms clears the timer — no state update lands on an unmounted map', async () => {
    phoneState.isMobile = true;
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { unmount } = await renderMap();
    await elapse(1000);
    unmount();
    await elapse(5000);
    const leaked = errors.mock.calls.filter(([m]) => typeof m === 'string' && /unmounted|not wrapped in act/.test(m));
    errors.mockRestore();
    expect(leaked).toEqual([]);
  });

  it('control: desktop never gains the class, however long the clock runs, on the SAME fixture', async () => {
    await renderMap({ briefingScores: briefingScores() });
    expect(toast()).toBeInTheDocument();

    await elapse(10000);

    expect(toast()).not.toHaveClass('wf-map-scored-legend-gone');
    expect(toast()).not.toHaveAttribute('aria-hidden', 'true');
  });
});
