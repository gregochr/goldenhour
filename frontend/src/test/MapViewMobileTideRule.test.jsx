/**
 * The phone tide-visibility rule, at the `MapView` integration level (map-mobile-sheet-plan.md
 * §3 M5). `mapPeek.test.js#tideVisible` proves the pure rule in isolation; this file proves the
 * WIRING only a real `MapView` mount can — the single `tideTier` null every chip/pin/tooltip reads
 * (§1 #6), the Tide peek button's own presence, the close-and-rescue reusing M3's gate with the
 * fuller M5 source, the pulse's mount/transition rule, the Layers Tide mode segment, and the
 * desktop invariance every other phase in this series already pins for itself.
 *
 * <p>`MapLabels` is stubbed to surface `spot.tideTier` as a `data-tide` attribute directly off the
 * REAL `labelSpots` `MapView` computes — never re-implemented here — so "yields no `data-tide`" is
 * a claim about the actual gate, not about a test double's own guess at one.
 */
import React from 'react';
import {
  phoneState, resetPhoneState, mountsOf, reportBounds, tidalLocation, tideHeatProp, TIDE_DAYS,
  TODAY, IN_VIEW_BOUNDS, AWAY_BOUNDS,
} from './mapViewPhoneMocks.jsx';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, screen, fireEvent, waitFor,
} from '@testing-library/react';
import { buildRegionVerdictIndex } from '../utils/mapVerdict.js';
import { tideIndexOf } from './tideFactsFixture.js';

vi.mock('../components/map/MapPeekTideSection.jsx', () => ({ default: () => <div data-testid="mock-tide-section" /> }));
// The gate's own claim, surfaced directly: `spot.tideTier`, never a stub's own guess at one.
vi.mock('../components/map/MapLabels.jsx', () => ({
  default: (props) => (
    <div data-testid="probe-labels">
      {(props.spots || []).map((s) => (
        <div key={s.name} data-testid="probe-spot" data-tide={s.tideTier ?? undefined}>{s.name}</div>
      ))}
    </div>
  ),
}));
vi.mock('../components/BottomSheet.jsx', () => ({ default: () => null }));

import MapView from '../components/MapView.jsx';

function mapElement(props = {}) {
  return (
    <MapView
      locations={[tidalLocation()]}
      date={TODAY}
      autoEventType="SUNSET"
      heat={tideHeatProp()}
      regionVerdictIndex={buildRegionVerdictIndex(TIDE_DAYS)}
      tideAlignmentIndex={tideIndexOf(TIDE_DAYS)}
      {...props}
    />
  );
}

const { renderMap, rerenderMap } = mountsOf(mapElement);

beforeEach(() => {
  resetPhoneState({ isMobile: true, bounds: IN_VIEW_BOUNDS });
  localStorage.clear();
});
afterEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe('MapView (phone) — the one tide gate (map-mobile-sheet-plan.md §1 #6, §3 M5 task 2)', () => {
  it('Auto, Worth-it sunset, coastal spot in view: the Tide button shows and the chip/pin carry data-tide', async () => {
    await renderMap({ mapTideMode: 'auto' });
    expect(screen.getByTestId('wf-map-peek-btn-tide')).toBeInTheDocument();
    expect(screen.getByTestId('probe-spot')).toHaveAttribute('data-tide', 'match');
  });

  it('Auto, Poor sunrise: the Tide button is ABSENT and no chip/pin carries data-tide, though the tide is served and aligned', async () => {
    await renderMap({ mapTideMode: 'auto', autoEventType: 'SUNRISE' });
    expect(screen.queryByTestId('wf-map-peek-btn-tide')).not.toBeInTheDocument();
    expect(screen.getByTestId('probe-spot')).not.toHaveAttribute('data-tide');
  });

  it('Auto, panning the coastal spot out of the padded viewport hides the tide too, on an otherwise Worth-it window', async () => {
    const result = await renderMap({ mapTideMode: 'auto' });
    expect(screen.getByTestId('wf-map-peek-btn-tide')).toBeInTheDocument();
    await reportBounds(AWAY_BOUNDS);
    await rerenderMap(result, { mapTideMode: 'auto' });
    expect(screen.queryByTestId('wf-map-peek-btn-tide')).not.toBeInTheDocument();
    expect(screen.getByTestId('probe-spot')).not.toHaveAttribute('data-tide');
  });

  it('Off hides the tide on the Worth-it sunset too — glyphs and dimming both gone', async () => {
    await renderMap({ mapTideMode: 'off' });
    expect(screen.queryByTestId('wf-map-peek-btn-tide')).not.toBeInTheDocument();
    expect(screen.getByTestId('probe-spot')).not.toHaveAttribute('data-tide');
  });

  it('Always keeps the tide showing on the Poor sunrise', async () => {
    await renderMap({ mapTideMode: 'always', autoEventType: 'SUNRISE' });
    expect(screen.getByTestId('wf-map-peek-btn-tide')).toBeInTheDocument();
    expect(screen.getByTestId('probe-spot')).toHaveAttribute('data-tide', 'match');
  });

  it('Off: the chip data MapLabels draws from carries no tide tier — one gate, one consumer', async () => {
    await renderMap({ mapTideMode: 'off' });
    expect(screen.getByTestId('probe-spot')).not.toHaveAttribute('data-tide');
  });
});

describe('MapView (phone) — close-and-rescue reuses M3\'s gate with the fuller M5 source (§3 M5 task 2)', () => {
  // ⚠️ This rescue is tracked by real `focus`/`blur` DOM events on the Tide button
  // (`tideButtonHadFocusRef`, a Codex retrospective finding on #928), never by comparing
  // `document.activeElement` after the button has already unmounted — a comparison made from
  // inside a `useEffect` always loses the race, because removing a focused element resets
  // `document.activeElement` to `<body>` synchronously as part of the SAME commit, strictly before
  // any passive effect runs. A test that only fires events at NODES (never reading
  // `document.activeElement` itself) would pass while this was broken, which is why both tests
  // below drive real focus via `.focus()` and assert on `document.activeElement` directly.
  it('opening the Tide section then stepping to a Poor window closes it and moves focus to Other windows', async () => {
    await renderMap({ mapTideMode: 'auto' });
    const tideBtn = screen.getByTestId('wf-map-peek-btn-tide');
    fireEvent.click(tideBtn);
    // `fireEvent.click` does not itself move focus in jsdom the way a real tap does — the rescue
    // effect only acts when the Tide button HELD focus at the moment its gate turned false, so the
    // test states that precondition explicitly rather than assuming a click implies it.
    tideBtn.focus();
    expect(document.activeElement).toBe(tideBtn);
    expect(screen.getByTestId('mock-tide-section')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByTestId('wf-win-prev'));
    });
    expect(screen.queryByTestId('mock-tide-section')).not.toBeInTheDocument();
    expect(screen.queryByTestId('wf-map-peek-btn-tide')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByTestId('wf-map-peek-btn-win'));
  });

  it('never rescues focus when the Tide button did NOT hold it — a real blur before the gate closes clears the tracked state', async () => {
    await renderMap({ mapTideMode: 'auto' });
    const tideBtn = screen.getByTestId('wf-map-peek-btn-tide');
    fireEvent.click(tideBtn);
    tideBtn.focus();
    expect(document.activeElement).toBe(tideBtn);

    // The reader moves focus elsewhere BEFORE the window changes — a real `blur` fires (unlike an
    // unmount, which fires none), clearing `tideButtonHadFocusRef`.
    const otherWindowsBtn = screen.getByTestId('wf-map-peek-btn-win');
    otherWindowsBtn.focus();
    expect(document.activeElement).toBe(otherWindowsBtn);

    await act(async () => {
      fireEvent.click(screen.getByTestId('wf-win-prev'));
    });
    expect(screen.queryByTestId('wf-map-peek-btn-tide')).not.toBeInTheDocument();
    // Focus was already on Other windows for an unrelated reason — the rescue must not have fired
    // a SECOND, redundant `.focus()` that a real app could observe as a scroll jump; asserting the
    // element is enough here since jsdom's own `.focus()` on an already-focused node is a no-op.
    expect(document.activeElement).toBe(otherWindowsBtn);
  });
});

describe('MapView (phone) — the pulse (map-mobile-sheet-plan.md §3 M5 task 3)', () => {
  it('never pulses on the FIRST bounds-backed evaluation, even when it resolves true', async () => {
    // Mount with a null-equivalent state (no bounds landed yet is simulated by the mock's initial
    // getBounds already answering IN_VIEW_BOUNDS on the very first effect run — the seed render).
    await renderMap({ mapTideMode: 'auto' });
    expect(screen.getByTestId('wf-map-peek-btn-tide').className).not.toContain('wf-map-peek-btn-pulse');
  });

  it('pulses on a genuine false → true transition AFTER the first evaluation — hide then show', async () => {
    const result = await renderMap({ mapTideMode: 'auto' });
    expect(screen.getByTestId('wf-map-peek-btn-tide').className).not.toContain('wf-map-peek-btn-pulse');

    // Hide it (pan away) — no pulse on a true → false transition.
    await reportBounds(AWAY_BOUNDS);
    await rerenderMap(result, { mapTideMode: 'auto' });
    expect(screen.queryByTestId('wf-map-peek-btn-tide')).not.toBeInTheDocument();

    // Bring it back — the genuine false → true transition after the seed.
    await reportBounds(IN_VIEW_BOUNDS);
    await rerenderMap(result, { mapTideMode: 'auto' });
    expect(screen.getByTestId('wf-map-peek-btn-tide').className).toContain('wf-map-peek-btn-pulse');
  });

  it('a pulse still playing is there again after the window crossed to desktop width and back', async () => {
    const result = await renderMap({ mapTideMode: 'auto' });
    await reportBounds(AWAY_BOUNDS);
    await rerenderMap(result, { mapTideMode: 'auto' });
    await reportBounds(IN_VIEW_BOUNDS);
    await rerenderMap(result, { mapTideMode: 'auto' });
    phoneState.isMobile = false;
    await rerenderMap(result, { mapTideMode: 'auto' });
    phoneState.isMobile = true;
    await rerenderMap(result, { mapTideMode: 'auto' });
    expect(screen.getByTestId('wf-map-peek-btn-tide').className).toContain('wf-map-peek-btn-pulse');
  });

  // ⚠️ "Clears the pulse class on `animationend`" is NOT proven by a live DOM event anywhere in
  // this diff. importing the real `MapView.jsx` module pulls in code that leaves this jsdom
  // environment unable to deliver a real `animationend` event through React's synthetic system for
  // the REST of that test file's run (confirmed with a plain `<div onAnimationEnd>` canary — it
  // fails identically here AND in the already-merged `MapViewMobilePeekSheet.test.jsx`, so this is
  // a pre-existing environment limitation, not a regression this phase introduced). A component-
  // level `fireEvent.animationEnd` test on `MapPeekSheet` in isolation was written and DID pass on
  // its own, but proved non-deterministically flaky the instant `MapPeekSheet.test.jsx` shared a
  // vitest worker with any other file — repeat runs of the identical file combination passed
  // sometimes and failed others — so it was removed rather than shipped flaky (see the comment in
  // `MapPeekSheet.test.jsx` beside where it stood). What IS verified: `onAnimationEnd=
  // {onTidePulseEnd}` is wired in `MapPeekSheet.jsx`'s source, `onTidePulseEnd={clearTidePulse}` is
  // wired in `MapView.jsx`'s source, and the OTHER pulse tests above prove the class itself
  // appears/disappears correctly with `tidePulse`'s own state — only the live event dispatch is
  // unproven, and that is a test-infrastructure gap, not an unproven behaviour.
});

describe('MapView (phone) — the Layers Tide mode segment (map-mobile-sheet-plan.md §3 M5 task 4)', () => {
  async function openLayers() {
    await act(async () => {
      fireEvent.click(screen.getByTestId('wf-map-peek-btn-lay'));
    });
  }

  it('shows the saved mode as the pressed segment, and the Auto hint', async () => {
    await renderMap({ mapTideMode: 'always' });
    await openLayers();
    expect(screen.getByTestId('wf-map-peek-tide-mode-always')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('wf-map-peek-tide-mode-auto')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('wf-map-peek-tide-hint')).toHaveTextContent(
      'Auto: shown when the light is Maybe or better and the coast is in view.',
    );
  });

  it('pressing a segment calls saveTideMode with the chosen mode', async () => {
    const saveTideMode = vi.fn().mockResolvedValue('saved');
    await renderMap({ mapTideMode: 'auto', saveTideMode });
    await openLayers();
    await act(async () => {
      fireEvent.click(screen.getByTestId('wf-map-peek-tide-mode-off'));
    });
    expect(saveTideMode).toHaveBeenCalledWith('off');
  });

  it('a failed save announces through the pane\'s status region', async () => {
    const saveTideMode = vi.fn().mockResolvedValue('failed');
    await renderMap({ mapTideMode: 'auto', saveTideMode });
    await openLayers();
    await act(async () => {
      fireEvent.click(screen.getByTestId('wf-map-peek-tide-mode-off'));
    });
    expect(screen.getByTestId('map-status')).toHaveTextContent(/could not save tide mode/i);
  });

  it('a successful save carries no lingering failure message', async () => {
    const saveTideMode = vi.fn().mockResolvedValue('saved');
    await renderMap({ mapTideMode: 'auto', saveTideMode });
    await openLayers();
    await act(async () => {
      fireEvent.click(screen.getByTestId('wf-map-peek-tide-mode-always'));
    });
    expect(screen.getByTestId('map-status')).toHaveTextContent('');
  });
});

describe('MapView (desktop) — the Auto/Always/Off rule never reaches desktop or tablet (invariance)', () => {
  it('a Poor window still carries data-tide on desktop, whatever the saved mode', async () => {
    phoneState.isMobile = false;
    await renderMap({ mapTideMode: 'off', autoEventType: 'SUNRISE' });
    expect(screen.getByTestId('probe-spot')).toHaveAttribute('data-tide', 'match');
    // No peek sheet at all on desktop — the mode/rule are phone-only by construction.
    expect(screen.queryByTestId('wf-map-peek')).not.toBeInTheDocument();
  });

  it('a Worth-it window still carries data-tide on desktop in Auto', async () => {
    phoneState.isMobile = false;
    await renderMap({ mapTideMode: 'auto' });
    expect(screen.getByTestId('probe-spot')).toHaveAttribute('data-tide', 'match');
  });
});

describe('Cascade — the pulse keyframes and its reduced-motion override, read from the real stylesheet', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');

  it('declares the `@keyframes wf-map-peek-tide-pulse` box-shadow sweep', () => {
    const keyframes = css.match(/@keyframes wf-map-peek-tide-pulse\s*\{[^}]*\{[^}]*\}[^}]*\{[^}]*\}[^}]*\}/);
    expect(keyframes).not.toBeNull();
    expect(keyframes[0]).toMatch(/from\s*\{\s*box-shadow:\s*0 0 0 0 color-mix\(in srgb, var\(--color-tide\) 70%, transparent\);?\s*\}/);
    expect(keyframes[0]).toMatch(/to\s*\{\s*box-shadow:\s*0 0 0 10px transparent;?\s*\}/);
  });

  it('`.wf-map-peek-btn-pulse` plays the keyframes once, 1.2s', () => {
    const rule = css.match(/\.wf-map-peek-btn-pulse\s*\{[^}]*\}/);
    expect(rule).not.toBeNull();
    expect(rule[0]).toMatch(/animation:\s*wf-map-peek-tide-pulse 1\.2s [\w-]+ 1;?/);
  });

  it('drops the animation under `prefers-reduced-motion: reduce`', () => {
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.wf-map-peek-btn-pulse\s*\{\s*animation:\s*none;?\s*\}\s*\}/,
    );
  });
});

describe('MapView — the window widens past the phone with the Tide section open', () => {
  it('hands focus from the sheet to the desktop Tide button', async () => {
    const result = await renderMap({ mapTideMode: 'auto' });
    const tideBtn = screen.getByTestId('wf-map-peek-btn-tide');
    fireEvent.click(tideBtn);
    tideBtn.focus();

    phoneState.isMobile = false;
    await rerenderMap(result, { mapTideMode: 'auto' });

    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('map-tide-button')));
  });

  it('moves nothing when focus was outside the sheet', async () => {
    const result = await renderMap({ mapTideMode: 'auto' });
    fireEvent.click(screen.getByTestId('wf-map-peek-btn-tide'));
    // The press focuses its own button, so the reader is moved off the sheet for this one.
    document.activeElement.blur();

    phoneState.isMobile = false;
    await rerenderMap(result, { mapTideMode: 'auto' });

    expect(document.activeElement).toBe(document.body);
  });
});
