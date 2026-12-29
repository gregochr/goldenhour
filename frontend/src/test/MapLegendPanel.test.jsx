/**
 * `MapLegendPanel` in isolation — map-tab-v2-plan.md §3 P10, `docs/design/map-tab-v2/README.md`
 * "§8 Legend". Modelled on `FiltersPopover.test.jsx`'s own split: the MapView-integration suite
 * (`MapViewHeat.test.jsx`) already exercises the chip's mount/hide gating through a real `MapView`,
 * so this file tests the component as a pure, fully-controlled one instead.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import MapLegendPanel, { handoverPhase } from '../components/map/MapLegendPanel.jsx';
import { rampFor } from '../utils/scoreRamp.js';
import { AURORA_RAMP } from '../utils/auroraRamp.js';
import { mockOpenGuide } from './guideContextMock.js';
import { VERDICT_WORDS } from '../utils/verdictWords.js';

vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);

const { rampFor: realRampFor } = await vi.importActual('../utils/scoreRamp.js');

// Both variants' bar colours are read through the module under test's own imports, so a sentinel gradient on
// the theme's ramp shows up only if the aurora branch (wrongly) painted from it.
vi.mock('../utils/scoreRamp.js', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, rampFor: vi.fn(actual.rampFor) };
});

function baseProps(overrides = {}) {
  return {
    open: false,
    onOpenChange: vi.fn(),
    handoverFraction: 0,
    ringsEnabled: true,
    onToggleRings: vi.fn(),
    hasHome: true,
    reachMeasured: false,
    ...overrides,
  };
}

describe('MapLegendPanel — the ground key (thin-sample plan F4)', () => {
  it('names the hatch and the plain ground on a solar window', () => {
    render(<MapLegendPanel {...baseProps({ open: true })} />);
    const key = screen.getByTestId('wf-legend-ground');
    expect(key).toHaveTextContent('not rated yet');
    expect(key).toHaveTextContent('no places');
    expect(key.querySelectorAll('.wf-legend-swatch')).toHaveLength(2);
    expect(key.querySelectorAll('.wf-legend-swatch-hatch')).toHaveLength(1);
  });

  it('is not drawn on an aurora night, which paints no hatch', () => {
    render(<MapLegendPanel {...baseProps({ open: true })} variant="aurora" />);
    expect(screen.queryByTestId('wf-legend-ground')).toBeNull();
  });
});

describe('MapLegendPanel — the stand-down key (big-seas plan F3)', () => {
  it('names the hatch with the shared 26x13 swatch while a stand-down is drawn', () => {
    render(<MapLegendPanel {...baseProps({ open: true })} stoodKey />);
    const key = screen.getByTestId('wf-legend-standdown');
    expect(key).toHaveTextContent('ruled out by the weather, cause named on the ground');
    expect(key.querySelectorAll('.wf-legend-swatch-standdown')).toHaveLength(1);
    // Beside, not instead of, the thin-sample ground key.
    expect(screen.getByTestId('wf-legend-ground')).toBeInTheDocument();
  });

  it('is absent without a stand-down, and on an aurora night', () => {
    const { rerender } = render(<MapLegendPanel {...baseProps({ open: true })} />);
    expect(screen.queryByTestId('wf-legend-standdown')).toBeNull();
    rerender(<MapLegendPanel {...baseProps({ open: true })} variant="aurora" stoodKey />);
    expect(screen.queryByTestId('wf-legend-standdown')).toBeNull();
  });

  it('says the hatch is not a weather warning, whenever the hatch is drawn (WG: with or without a warning on the window)', () => {
    const { rerender } = render(<MapLegendPanel {...baseProps({ open: true })} stoodKey />);
    const note = screen.getByTestId('wf-legend-standdown-note');
    expect(note).toHaveTextContent('Hatched: a region stood down for this window. Not a weather warning.');
    expect(screen.getByTestId('wf-legend-standdown')).toContainElement(note);
    // Also on a whole-window stand-down (no ground key), and never without the hatch or on an aurora night.
    rerender(<MapLegendPanel {...baseProps({ open: true })} groundKey={false} stoodKey />);
    expect(screen.getByTestId('wf-legend-standdown-note')).toBeInTheDocument();
    rerender(<MapLegendPanel {...baseProps({ open: true })} />);
    expect(screen.queryByTestId('wf-legend-standdown-note')).toBeNull();
    rerender(<MapLegendPanel {...baseProps({ open: true })} variant="aurora" stoodKey />);
    expect(screen.queryByTestId('wf-legend-standdown-note')).toBeNull();
  });

  it('opens on a whole-window stand-down: the stood key without the unrated ground key', () => {
    render(<MapLegendPanel {...baseProps({ open: true })} groundKey={false} stoodKey />);
    expect(screen.getByTestId('wf-legend-standdown')).toBeInTheDocument();
    expect(screen.queryByTestId('wf-legend-ground')).toBeNull();
  });
});

describe('MapLegendPanel — the chip', () => {
  it('mounts the panel only while open — not merely CSS-hidden', () => {
    const { rerender } = render(<MapLegendPanel {...baseProps({ open: false })} />);
    expect(screen.queryByTestId('wf-legend-panel')).not.toBeInTheDocument();
    rerender(<MapLegendPanel {...baseProps({ open: true })} />);
    expect(screen.getByTestId('wf-legend-panel')).toBeInTheDocument();
  });

  it('calls onOpenChange with the flipped value on click, in both directions', () => {
    const onOpenChange = vi.fn();
    const { rerender } = render(<MapLegendPanel {...baseProps({ open: false, onOpenChange })} />);
    fireEvent.click(screen.getByTestId('wf-legend-chip'));
    expect(onOpenChange).toHaveBeenCalledWith(true);

    onOpenChange.mockClear();
    rerender(<MapLegendPanel {...baseProps({ open: true, onOpenChange })} />);
    fireEvent.click(screen.getByTestId('wf-legend-chip'));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('reflects open state via aria-expanded', () => {
    const { rerender } = render(<MapLegendPanel {...baseProps({ open: false })} />);
    expect(screen.getByTestId('wf-legend-chip')).toHaveAttribute('aria-expanded', 'false');
    rerender(<MapLegendPanel {...baseProps({ open: true })} />);
    expect(screen.getByTestId('wf-legend-chip')).toHaveAttribute('aria-expanded', 'true');
  });

  it('names the panel it controls via aria-controls, matching the panel\'s own id (map-tab-v2-plan.md §3 P12)', () => {
    const { rerender } = render(<MapLegendPanel {...baseProps({ open: false })} />);
    expect(screen.getByTestId('wf-legend-chip')).toHaveAttribute('aria-controls', 'wf-legend-panel');
    rerender(<MapLegendPanel {...baseProps({ open: true })} />);
    expect(screen.getByTestId('wf-legend-panel')).toHaveAttribute('id', 'wf-legend-panel');
    // A disclosure widget, not a dialog — no aria-modal, and this component never calls
    // `useDialogFocus`, so there is no focus trap to disable.
    expect(screen.getByTestId('wf-legend-panel')).not.toHaveAttribute('aria-modal');
  });
});

describe('MapLegendPanel — close semantics (the exclusivity group)', () => {
  it('does NOT dismiss on a press inside the map frame (map-landing-plan.md §3 L3)', () => {
    // ⚠️ The Legend is the fourth panel on the shared `useOutsideDismiss` rule and the only one
    // with no MapView-level coverage of it — it mounts there behind `heatOffered && !isMobile`.
    // Without this test, reverting this component to its own pre-L3 `document` listener is
    // invisible: the rest of this file renders the panel with no `map-container` ancestor, so
    // `isInsideMapFrame` is never true and old and new code behave identically.
    const onOpenChange = vi.fn();
    render(
      <div data-testid="map-container">
        <MapLegendPanel {...baseProps({ open: true, onOpenChange })} />
      </div>,
    );

    fireEvent.mouseDown(screen.getByTestId('map-container'));

    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('calls onOpenChange(false) on an outside click', () => {
    const onOpenChange = vi.fn();
    render(<MapLegendPanel {...baseProps({ open: true, onOpenChange })} />);
    fireEvent.mouseDown(document.body);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('does not close on a click inside the panel itself', () => {
    const onOpenChange = vi.fn();
    render(<MapLegendPanel {...baseProps({ open: true, onOpenChange })} />);
    fireEvent.mouseDown(screen.getByTestId('wf-legend-panel'));
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('closes on Escape while open', () => {
    const onOpenChange = vi.fn();
    render(<MapLegendPanel {...baseProps({ open: true, onOpenChange })} />);
    fireEvent.keyDown(screen.getByTestId('wf-legend'), { key: 'Escape' });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('does nothing on Escape while closed', () => {
    const onOpenChange = vi.fn();
    render(<MapLegendPanel {...baseProps({ open: false, onOpenChange })} />);
    fireEvent.keyDown(screen.getByTestId('wf-legend'), { key: 'Escape' });
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});

describe('MapLegendPanel — the ramp bar (map-tab-v2-plan.md §4.5: never the bundle\'s stale gradient)', () => {
  // jsdom normalises a hex-literal `linear-gradient()` to `rgb()` channels when read back off
  // `.style.background` (the same behaviour `MapViewHeat.test.jsx`'s own legend-ramp test notes) —
  // so the comparison goes through a probe element that has been asked to serialise the SAME
  // string, rather than a raw string comparison that would fail on the hex/rgb spelling alone even
  // when the two gradients are the source.
  function probeBackground(value) {
    const probe = document.createElement('div');
    probe.style.background = value;
    return probe.style.background;
  }

  it('paints from the ramp\'s gradientCss itself — source equality, not a re-typed literal', () => {
    render(<MapLegendPanel {...baseProps({ open: true })} />);
    const ramp = screen.getByTestId('wf-legend-ramp');
    expect(ramp.style.background).toBe(probeBackground(realRampFor('dark').gradientCss));
  });

  it('states the whole-star labels: 1★ poor / 3★ / 5★ worth it', () => {
    render(<MapLegendPanel {...baseProps({ open: true })} />);
    const panel = screen.getByTestId('wf-legend-panel');
    expect(panel).toHaveTextContent(`1★ ${VERDICT_WORDS.STAND_DOWN.toLowerCase()}`);
    expect(panel).toHaveTextContent('3★');
    expect(panel).toHaveTextContent(`5★ ${VERDICT_WORDS.WORTH_IT.toLowerCase()}`);
  });
});

describe('MapLegendPanel — the handover indicator (Regions → Zooming in → Places)', () => {
  it('handoverPhase reads Regions below 0.05, Places above 0.92, and Zooming in between', () => {
    expect(handoverPhase(0)).toEqual({ label: 'Regions', detail: 'the broad picture' });
    expect(handoverPhase(0.049)).toEqual({ label: 'Regions', detail: 'the broad picture' });
    expect(handoverPhase(0.5)).toEqual({ label: 'Zooming in', detail: 'regions giving way to places' });
    expect(handoverPhase(0.921)).toEqual({ label: 'Places', detail: 'individual spots, region colour behind' });
    expect(handoverPhase(1)).toEqual({ label: 'Places', detail: 'individual spots, region colour behind' });
  });

  it('renders the SAME phase the pure function reports, at three zoom-derived fractions', () => {
    const { rerender } = render(<MapLegendPanel {...baseProps({ open: true, handoverFraction: 0 })} />);
    expect(screen.getByTestId('wf-legend-hand')).toHaveTextContent('Regions');
    expect(screen.getByTestId('wf-legend-hand')).toHaveTextContent('the broad picture');

    rerender(<MapLegendPanel {...baseProps({ open: true, handoverFraction: 0.5 })} />);
    expect(screen.getByTestId('wf-legend-hand')).toHaveTextContent('Zooming in');

    rerender(<MapLegendPanel {...baseProps({ open: true, handoverFraction: 1 })} />);
    expect(screen.getByTestId('wf-legend-hand')).toHaveTextContent('Places');
  });

  it('shrinks the fill bar as the fraction climbs — 100−t×80, matching the prototype\'s own formula', () => {
    const { rerender, container } = render(
      <MapLegendPanel {...baseProps({ open: true, handoverFraction: 0 })} />,
    );
    const barFill = () => container.querySelector('.wf-legend-hand-bar i');
    expect(barFill().style.width).toBe('100%');
    rerender(<MapLegendPanel {...baseProps({ open: true, handoverFraction: 1 })} />);
    expect(barFill().style.width).toBe('20%');
  });
});

describe('MapLegendPanel — the reach-rings toggle (wiring P8\'s state)', () => {
  it('is withheld entirely without a home — "a control whose every press does nothing is banned outright"', () => {
    render(<MapLegendPanel {...baseProps({ open: true, hasHome: false })} />);
    expect(screen.queryByTestId('wf-legend-rings-toggle')).not.toBeInTheDocument();
  });

  it('reflects ringsEnabled via aria-pressed and the "on" class', () => {
    const { rerender } = render(
      <MapLegendPanel {...baseProps({ open: true, ringsEnabled: true })} />,
    );
    const toggle = screen.getByTestId('wf-legend-rings-toggle');
    expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(toggle.className).toContain('on');

    rerender(<MapLegendPanel {...baseProps({ open: true, ringsEnabled: false })} />);
    expect(screen.getByTestId('wf-legend-rings-toggle')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('wf-legend-rings-toggle').className).not.toContain('on');
  });

  it('calls onToggleRings on click — this is P8\'s ringsEnabled state\'s first and only writer', () => {
    const onToggleRings = vi.fn();
    render(<MapLegendPanel {...baseProps({ open: true, onToggleRings })} />);
    fireEvent.click(screen.getByTestId('wf-legend-rings-toggle'));
    expect(onToggleRings).toHaveBeenCalledTimes(1);
  });

  it('states the tiers as a DISTANCE by default, a DURATION only under reachMeasured (§5.2\'s honesty rule)', () => {
    const { rerender } = render(
      <MapLegendPanel {...baseProps({ open: true, reachMeasured: false })} />,
    );
    const toggle = screen.getByTestId('wf-legend-rings-toggle');
    expect(toggle).toHaveTextContent('25 mi');
    expect(toggle).toHaveTextContent('50 mi');
    expect(toggle).not.toHaveTextContent('min');

    rerender(<MapLegendPanel {...baseProps({ open: true, reachMeasured: true })} />);
    const toggleMeasured = screen.getByTestId('wf-legend-rings-toggle');
    expect(toggleMeasured).toHaveTextContent('45 min');
    expect(toggleMeasured).toHaveTextContent('1h 30min');
  });
});

describe('MapLegendPanel — the confidence note', () => {
  it('states the exact copy, verbatim', () => {
    render(<MapLegendPanel {...baseProps({ open: true })} />);
    expect(screen.getByTestId('wf-legend-note')).toHaveTextContent(
      'Colour appears only near rated locations, and only over land. Later days look hazier — lower confidence.',
    );
  });
});

/**
 * The default-variant rendered HTML, captured BEFORE the aurora variant existed (aurora-heat-plan.md
 * §3 A3) with the temperature scale, handover 0.5, rings on and a home. Any pixel the aurora work
 * moves in the solar legend breaks this literal. Thin-sample plan F4 added the ground key (the hatch and
 * plain-ground swatches) on purpose; nothing else moved. The ramp's inline gradient is written the way
 * jsdom 31 serialises it (`0%`, not `0.0%`): the markup is the same, only the serialiser trims the zero.
 */
const SOLAR_BASELINE_HTML = `<div data-testid="wf-legend" class="wf-legend"><button type="button" data-testid="wf-legend-chip" class="wf-legend-bar" aria-haspopup="dialog" aria-expanded="true" aria-controls="wf-legend-panel">Legend<svg class="wf-caret wf-caret--up" aria-hidden="true" focusable="false" viewBox="0 0 8 8" width="8" height="8"><path d="M1 2.5h6L4 6z" fill="currentColor"></path></svg></button><div id="wf-legend-panel" data-testid="wf-legend-panel" class="wf-legend-panel" role="dialog" aria-label="Map legend"><div data-testid="wf-legend-ramp" class="wf-legend-ramp" style="background: linear-gradient(90deg, rgb(43, 58, 75) 0%, rgb(52, 73, 95) 30%, rgb(79, 97, 119) 45%, rgb(196, 136, 58) 50%, rgb(207, 140, 54) 55%, rgb(255, 159, 64) 72.5%, rgb(255, 182, 80) 82.5%, rgb(255, 210, 122) 100%);"></div><div class="wf-legend-ramp-row"><span>1★ ${VERDICT_WORDS.STAND_DOWN.toLowerCase()}</span><span>3★</span><span>5★ ${VERDICT_WORDS.WORTH_IT.toLowerCase()}</span></div><div data-testid="wf-legend-ground" class="wf-legend-ground"><span class="wf-legend-ground-item"><i aria-hidden="true" class="wf-legend-swatch wf-legend-swatch-hatch"></i><i aria-hidden="true" class="wf-legend-ring" data-testid="wf-legend-unrated-ring"></i>not rated yet</span><span class="wf-legend-ground-item"><i aria-hidden="true" class="wf-legend-swatch"></i>no places</span></div><div data-testid="wf-legend-hand" class="wf-legend-hand"><span class="wf-legend-hand-bar"><i style="width: 60%;"></i></span><span class="wf-legend-hand-txt"><b>Zooming in</b>regions giving way to places</span></div><button type="button" data-testid="wf-legend-rings-toggle" aria-pressed="true" class="wf-legend-ring-toggle on"><span aria-hidden="true" class="wf-legend-ring-box"></span>Reach rings · 25 mi, 50 mi</button><div data-testid="wf-legend-note" class="wf-legend-note">Colour appears only near rated locations, and only over land. Later days look hazier — lower confidence.</div></div></div>`;

describe('MapLegendPanel — the aurora variant (aurora heat, A3)', () => {
  afterEach(() => {
    vi.mocked(rampFor).mockReset().mockImplementation(realRampFor);
  });

  it('renders the default variant byte-identically to the pre-A3 markup (bar chip since Fell F5f), with and without the explicit prop', () => {
    const props = baseProps({ open: true, handoverFraction: 0.5 });
    // G3 appended one footer (`.wf-legend-guide`, the guide door); everything before it must be the baseline.
    const withoutGuide = (container) => {
      const clone = container.cloneNode(true);
      clone.querySelectorAll('.wf-legend-guide').forEach((node) => node.remove());
      return clone.innerHTML;
    };
    const implicit = render(<MapLegendPanel {...props} />);
    expect(withoutGuide(implicit.container)).toBe(SOLAR_BASELINE_HTML);
    implicit.unmount();
    const explicit = render(<MapLegendPanel {...props} variant="solar" viewlineShown />);
    expect(withoutGuide(explicit.container)).toBe(SOLAR_BASELINE_HTML);
  });

  it('words the label, ends and note for an aurora night', () => {
    render(<MapLegendPanel {...baseProps({ open: true })} variant="aurora" words eventType="AURORA" />);
    const panel = screen.getByTestId('wf-legend-panel');
    expect(panel).toHaveTextContent('Colour = aurora rating');
    // The plain words, as on any window: a cloudy or moonlit Poor and a clear-sky 4 make no claim about the aurora.
    expect([...screen.getByTestId('wf-legend-ramp').nextSibling.children].map((end) => end.textContent)).toEqual([
      VERDICT_WORDS.STAND_DOWN, VERDICT_WORDS.MAYBE, VERDICT_WORDS.WORTH_IT,
    ]);
    expect(panel).not.toHaveTextContent('\u2605');
    // No viewline, so no note at all (the old "Rating, not Kp." sentence is gone).
    expect(screen.queryByTestId('wf-legend-note')).toBeNull();
    expect(panel).not.toHaveTextContent('Rating, not Kp');
  });

  const SENTINEL = 'linear-gradient(90deg, red, blue)';

  it('paints the aurora bar from the aurora ramp with its glow class, never from the solar ramp', () => {
    // `gradientCss` is observable only if the aurora branch (wrongly) reads it (the old not-called assertion).
    let gradientReads = 0;
    vi.mocked(rampFor).mockReturnValue({
      ...realRampFor('dark'),
      get gradientCss() { gradientReads += 1; return SENTINEL; },
    });
    const { rerender } = render(<MapLegendPanel {...baseProps({ open: true })} variant="aurora" />);
    const bar = screen.getByTestId('wf-legend-ramp');
    const probe = document.createElement('div');
    probe.style.background = AURORA_RAMP.gradientCss();
    expect(bar.style.background).toBe(probe.style.background);
    expect(bar.style.background).not.toContain('blue');
    expect(bar).toHaveClass('wf-legend-ramp', 'wf-legend-ramp-aurora');
    expect(gradientReads).toBe(0);

    rerender(<MapLegendPanel {...baseProps({ open: true })} variant="solar" />);
    const solarBar = screen.getByTestId('wf-legend-ramp');
    expect(gradientReads).toBeGreaterThan(0);
    expect(solarBar.style.background).toContain('blue');
    expect(solarBar).not.toHaveClass('wf-legend-ramp-aurora');
  });

  it('describes the viewline only when it is shown', () => {
    const { rerender } = render(<MapLegendPanel {...baseProps({ open: true })} variant="aurora" />);
    expect(screen.queryByTestId('wf-legend-note')).toBeNull();
    rerender(<MapLegendPanel {...baseProps({ open: true })} variant="aurora" viewlineShown />);
    expect(screen.getByTestId('wf-legend-note').textContent).toBe(
      'The line is where the aurora clears the northern horizon on camera; a dashed line is the forecast, a solid one is live.',
    );
  });

  it('keeps the handover text and the home-gated reach-rings toggle as they are', () => {
    const { rerender } = render(
      <MapLegendPanel {...baseProps({ open: true, handoverFraction: 0.5 })} variant="aurora" />,
    );
    expect(screen.getByTestId('wf-legend-hand')).toHaveTextContent('Zooming in');
    expect(screen.getByTestId('wf-legend-rings-toggle')).toBeInTheDocument();
    rerender(<MapLegendPanel {...baseProps({ open: true, hasHome: false })} variant="aurora" />);
    expect(screen.queryByTestId('wf-legend-rings-toggle')).toBeNull();
  });
});

describe('MapLegendPanel — the big-seas key (big-seas plan F2)', () => {
  const KEY_TEXT = 'waves onto a pier or lighthouse at high water · ringed when high water is on the light';

  it('names the bolt chip while chips are drawn', () => {
    render(<MapLegendPanel {...baseProps({ open: true })} seasKey />);
    const key = screen.getByTestId('wf-legend-bigseas');
    expect(key).toHaveTextContent(KEY_TEXT);
    expect(key.querySelector('.wf-legend-swatch-seas [data-icon="BIG_SEAS"]')).not.toBeNull();
  });

  it('is withheld unless chips are drawn: no key, no chips', () => {
    render(<MapLegendPanel {...baseProps({ open: true })} />);
    expect(screen.queryByTestId('wf-legend-bigseas')).toBeNull();
  });

  it('shows beside the stand-down key when both are drawn', () => {
    render(<MapLegendPanel {...baseProps({ open: true })} seasKey stoodKey />);
    expect(screen.getByTestId('wf-legend-bigseas')).toHaveTextContent(KEY_TEXT);
    expect(screen.getByTestId('wf-legend-standdown')).toBeInTheDocument();
  });

  it('is not drawn on an aurora night, which has no chips', () => {
    render(<MapLegendPanel {...baseProps({ open: true })} variant="aurora" seasKey />);
    expect(screen.queryByTestId('wf-legend-bigseas')).toBeNull();
  });
});

describe('MapLegendPanel — the sub-regions key (sub-regions-plan S5a-1)', () => {
  const picks = (allowed, total = 260) => ({ allowed, total });

  it('adds the two ground rows after "not rated yet / no places", with a plain Pro label on the outside row', () => {
    render(<MapLegendPanel {...baseProps({ open: true })} picks={picks(40)} />);

    const ground = screen.getByTestId('wf-legend-ground');
    const rows = screen.getByTestId('wf-legend-picks');
    // After, not before: DOM order is the reading order.
    expect(ground.compareDocumentPosition(rows) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const outside = screen.getByTestId('wf-legend-outside');
    expect(outside).toHaveTextContent('outside your sub-regions');
    expect(outside.querySelector('.wf-legend-swatch-outside')).not.toBeNull();
    // A label, not a door: a pill inside plain text, no link. G3 adds one button, the guide's
    // "What does this do?" (was: no button at all).
    const pill = outside.querySelector('.wf-lens-pro');
    expect(pill).toHaveTextContent('Pro');
    expect(Array.from(outside.querySelectorAll('button')).map((b) => b.dataset.testid)).toEqual(['guide-why-outside']);
    expect(outside.querySelector('a')).toBeNull();
    expect(screen.getByTestId('wf-legend-yours')).toHaveTextContent('your sub-regions');
    expect(screen.getByTestId('wf-legend-yours').querySelector('.wf-legend-swatch-picks')).not.toBeNull();
  });

  it('words the note with the allowed count and the roster, plural', () => {
    render(<MapLegendPanel {...baseProps({ open: true })} picks={picks(40, 260)} />);

    expect(screen.getByTestId('wf-legend-picks-note'))
      .toHaveTextContent('Colour shows the 40 places in your sub-regions. Pro rates all 260.');
  });

  it('uses the singular for one place', () => {
    render(<MapLegendPanel {...baseProps({ open: true })} picks={picks(1, 260)} />);

    expect(screen.getByTestId('wf-legend-picks-note'))
      .toHaveTextContent('Colour shows the 1 place in your sub-regions. Pro rates all 260.');
  });

  it('for a reader with no picks: the settings note, and no dashed row for an outline that is not drawn', () => {
    render(<MapLegendPanel {...baseProps({ open: true })} picks={picks(0)} />);

    expect(screen.getByTestId('wf-legend-picks-note'))
      .toHaveTextContent('Choose your sub-regions in Settings to see ratings.');
    expect(screen.getByTestId('wf-legend-picks-note')).not.toHaveTextContent('Colour shows');
    expect(screen.getByTestId('wf-legend-outside')).toBeInTheDocument();
    expect(screen.queryByTestId('wf-legend-yours')).toBeNull();
  });

  it('is absent for everyone who is not shaped: no rows, no note, the legend as it was', () => {
    render(<MapLegendPanel {...baseProps({ open: true })} />);

    expect(screen.queryByTestId('wf-legend-picks')).toBeNull();
    expect(screen.queryByTestId('wf-legend-picks-note')).toBeNull();
    expect(screen.getByTestId('wf-legend-note')).toHaveTextContent('Colour appears only near rated locations');
  });

  it('shows on an astro night (no ground key there) but never on an aurora night, which is Pro-only', () => {
    const { rerender } = render(
      <MapLegendPanel {...baseProps({ open: true })} groundKey={false} picks={picks(5)} />,
    );
    expect(screen.queryByTestId('wf-legend-ground')).toBeNull();
    expect(screen.getByTestId('wf-legend-picks')).toBeInTheDocument();

    rerender(<MapLegendPanel {...baseProps({ open: true })} variant="aurora" picks={picks(5)} />);
    expect(screen.queryByTestId('wf-legend-picks')).toBeNull();
    expect(screen.queryByTestId('wf-legend-picks-note')).toBeNull();
  });

  it('draws with classes and tokens only: no inline style on any of its rows', () => {
    render(<MapLegendPanel {...baseProps({ open: true })} picks={picks(40)} />);

    const rows = screen.getByTestId('wf-legend-picks');
    expect(rows.querySelectorAll('[style]')).toHaveLength(0);
  });
});

describe('MapLegendPanel — guide doors (G3)', () => {
  it('ends the panel with a ? that opens reading-the-forecast#colour, and a press on it leaves the panel open', () => {
    mockOpenGuide.mockClear();
    const onOpenChange = vi.fn();
    render(<MapLegendPanel {...baseProps({ open: true, onOpenChange })} />);
    const panel = screen.getByTestId('wf-legend-panel');
    const link = screen.getByTestId('guide-link');
    expect(link).toHaveAccessibleName('What the map colours mean');
    expect(panel.lastElementChild).toContainElement(link);
    fireEvent.mouseDown(link);
    fireEvent.click(link);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(mockOpenGuide).toHaveBeenCalledWith('reading-the-forecast', 'colour', expect.any(Object));
  });

  it('opens settings#sub-regions from the outside-your-sub-regions row, which exists only for a shaped body', () => {
    mockOpenGuide.mockClear();
    const { rerender } = render(<MapLegendPanel {...baseProps({ open: true })} picks={{ allowed: 40, total: 260 }} />);
    fireEvent.click(screen.getByTestId('guide-why-outside'));
    expect(mockOpenGuide).toHaveBeenCalledWith('settings', 'sub-regions', expect.any(Object));
    rerender(<MapLegendPanel {...baseProps({ open: true })} />);
    expect(screen.queryByTestId('guide-why-outside')).toBeNull();
  });
});

const COLOUR_KEY = {
  label: 'Rating', aurora: false, low: 'poor', high: 'worth it', gradient: 'linear-gradient(90deg, #000, #fff)',
};
const COUNTS_PROPS = {
  activeMapEvent: { kind: 'SUNSET' },
  bigSeasCount: 0,
  filterActiveCount: 0,
  counts: {
    noPicks: false, scopedOwnCount: 4, scopeOwnCount: 9, scopedRatedCount: 4, standFooterCount: 0,
  },
  secondLine: null,
};

describe('MapLegendPanel — the legend bar and its one popover (Fell F5f)', () => {
  it('draws the bar as the colour key: the ramp between its two words, a up-pointing caret, named by the key', () => {
    render(<MapLegendPanel {...baseProps()} colourKey={COLOUR_KEY} countsProps={COUNTS_PROPS} />);
    const bar = screen.getByTestId('wf-legend-chip');
    expect(bar).toHaveClass('wf-legend-bar');
    // WCAG 2.5.3: no aria-label; the name is the drawn words in order, then the hidden context.
    expect(bar).not.toHaveAttribute('aria-label');
    expect(bar).toHaveAccessibleName(/^poor\s+worth it, map legend: Rating$/);
    expect(bar).toHaveAttribute('aria-expanded', 'false');
    expect(bar).toHaveAttribute('aria-haspopup', 'dialog');
    expect(bar.querySelector('.wf-caret--up')).not.toBeNull();
    expect(screen.queryByTestId('wf-legend-panel')).toBeNull();
  });

  it('says "not scored yet" in the bar in place of the ramp, and as a row in the popover', () => {
    render(
      <MapLegendPanel
        {...baseProps({ open: true })}
        colourKey={COLOUR_KEY}
        windowUnscored
        unscoredLineShown
        unscoredLineText="This window is not scored yet"
        countsProps={COUNTS_PROPS}
      />,
    );
    expect(screen.queryByTestId('wf-map-heat-legend')).toBeNull();
    expect(screen.getByTestId('wf-map-heat-unscored')).toHaveTextContent('This window is not scored yet');
    expect(screen.getByTestId('wf-legend-unscored')).toHaveTextContent('This window is not scored yet');
  });

  it('holds every key row, the rings toggle, the confidence note and the counts in the ONE popover', () => {
    render(<MapLegendPanel {...baseProps({ open: true })} colourKey={COLOUR_KEY} countsProps={COUNTS_PROPS} />);
    const panel = screen.getByTestId('wf-legend-panel');
    expect(panel).toContainElement(screen.getByTestId('wf-legend-ramp'));
    expect(panel).toContainElement(screen.getByTestId('wf-legend-ground'));
    expect(panel).toContainElement(screen.getByTestId('wf-legend-rings-toggle'));
    expect(panel).toContainElement(screen.getByTestId('wf-legend-note'));
    expect(screen.getByTestId('wf-legend-note')).toHaveTextContent('lower confidence');
    expect(panel).toContainElement(screen.getByTestId('wf-map-counts-footer'));
    expect(screen.getByTestId('wf-map-counts-footer')).toHaveTextContent('4 of 9 shown');
    expect(screen.getByTestId('wf-map-counts-footer')).not.toHaveClass('sr-only');
  });

  it('keeps exactly one counts element while closed, visually hidden', () => {
    render(<MapLegendPanel {...baseProps()} colourKey={COLOUR_KEY} countsProps={COUNTS_PROPS} />);
    expect(screen.getAllByTestId('wf-map-counts-footer')).toHaveLength(1);
    expect(screen.getByTestId('wf-map-counts-footer')).toHaveClass('sr-only');
  });

  it('keeps the rings toggle a pressed-state chip that flips the layer', () => {
    const props = baseProps({ open: true, ringsEnabled: false });
    const { rerender } = render(<MapLegendPanel {...props} colourKey={COLOUR_KEY} />);
    const toggle = screen.getByTestId('wf-legend-rings-toggle');
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    expect(props.onToggleRings).toHaveBeenCalledTimes(1);
    rerender(<MapLegendPanel {...props} ringsEnabled colourKey={COLOUR_KEY} />);
    expect(screen.getByTestId('wf-legend-rings-toggle')).toHaveAttribute('aria-pressed', 'true');
  });

  it('opens and closes from the bar, and Escape inside it closes the popover', () => {
    const props = baseProps({ open: true });
    render(<MapLegendPanel {...props} colourKey={COLOUR_KEY} />);
    fireEvent.click(screen.getByTestId('wf-legend-chip'));
    expect(props.onOpenChange).toHaveBeenLastCalledWith(false);
    fireEvent.keyDown(screen.getByTestId('wf-legend-chip'), { key: 'Escape' });
    expect(props.onOpenChange).toHaveBeenCalledTimes(2);
  });

  it('names itself plainly when no key is handed over', () => {
    render(<MapLegendPanel {...baseProps()} />);
    expect(screen.getByTestId('wf-legend-chip')).toHaveTextContent('Legend');
  });
});

describe('MapLegendPanel — Escape from inside the popover', () => {
  it('returns focus to the chip that opened it', () => {
    const onOpenChange = vi.fn();
    render(<MapLegendPanel {...baseProps({ open: true, onOpenChange })} />);
    const toggle = screen.getByTestId('wf-legend-panel').querySelector('button, a, input');
    toggle.focus();

    fireEvent.keyDown(toggle, { key: 'Escape' });

    expect(document.activeElement).toBe(screen.getByTestId('wf-legend-chip'));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('leaves focus alone when it was not inside the popover', () => {
    render(<MapLegendPanel {...baseProps({ open: true })} />);
    const chip = screen.getByTestId('wf-legend-chip');
    chip.blur();

    fireEvent.keyDown(chip, { key: 'Escape' });

    expect(document.activeElement).toBe(document.body);
  });
});
