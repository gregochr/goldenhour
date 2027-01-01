/**
 * `MapBottomLeftChrome` in isolation (code-quality-plan.md §4.1, Phase 2f-2): the wrapper condition, the
 * panel-only gating, the viewline chip's dismiss, the tide toggle, and the session state surviving an emptied
 * corner. The MapView suites pin the real mounts.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('../components/map/MapLegendPanel.jsx', () => ({
  default: (p) => (
    <button type="button" data-testid="stub-legend" onClick={() => p.onOpenChange(true)}>
      legend {p.variant}
    </button>
  ),
}));
vi.mock('../components/shared/ProUpsell.jsx', () => ({
  default: () => <span data-testid="stub-door" />,
  AURORA_UPSELL_HEADING: 'h',
  AURORA_UPSELL_BODY: 'b',
}));

import MapBottomLeftChrome from '../components/map/MapBottomLeftChrome.jsx';

function makeProps(overrides = {}) {
  const mapPane = document.createElement('div');
  mapPane.tabIndex = -1;
  document.body.appendChild(mapPane);
  return {
    isMobile: false,
    chromeBlRef: { current: null },
    mapPaneRef: { current: mapPane },
    heatOffered: false,
    legend: { variant: 'solar', onOpenChange: vi.fn() },
    viewlineUpsell: { show: false, onDismiss: vi.fn() },
    ...overrides,
  };
}

const WRAPPER = 'wf-map-chrome-bl';

describe('MapBottomLeftChrome wrapper condition', () => {
  it('renders nothing when no reason holds', () => {
    render(<MapBottomLeftChrome {...makeProps()} />);
    expect(screen.queryByTestId(WRAPPER)).toBeNull();
  });

  it.each([
    ['viewline offer', { viewlineUpsell: { show: true, onDismiss: vi.fn() } }],
    ['legend on a panel', { heatOffered: true }],
  ])('renders the wrapper for the %s alone', (_label, overrides) => {
    const props = makeProps(overrides);
    render(<MapBottomLeftChrome {...props} />);
    expect(screen.getByTestId(WRAPPER)).toBeInTheDocument();
    expect(screen.getByTestId(WRAPPER)).toHaveAttribute('data-map-obstacle', 'box');
  });

  it('attaches chromeBlRef to the wrapper', () => {
    const props = makeProps({ heatOffered: true });
    render(<MapBottomLeftChrome {...props} />);
    expect(props.chromeBlRef.current).toBe(screen.getByTestId(WRAPPER));
  });

  it('calls a callback chromeBlRef with the wrapper, then null when the corner empties', () => {
    const ref = vi.fn();
    const props = makeProps({ chromeBlRef: ref, heatOffered: true });
    const { rerender } = render(<MapBottomLeftChrome {...props} />);
    expect(ref.mock.calls.at(-1)[0]).toBe(screen.getByTestId(WRAPPER));
    rerender(<MapBottomLeftChrome {...{ ...props, heatOffered: false }} />);
    expect(ref.mock.calls.at(-1)[0]).toBeNull();
  });

  it('gates the legend off on a phone', () => {
    const props = makeProps({ isMobile: true, heatOffered: true });
    render(<MapBottomLeftChrome {...props} />);
    // The legend alone does not open the wrapper on a phone.
    expect(screen.queryByTestId(WRAPPER)).toBeNull();
  });

  it('keeps the legend out of a phone wrapper opened by something else', () => {
    const props = makeProps({
      isMobile: true,
      heatOffered: true,
      viewlineUpsell: { show: true, onDismiss: vi.fn() },
    });
    render(<MapBottomLeftChrome {...props} />);
    expect(screen.getByTestId('viewline-upsell-chip')).toBeInTheDocument();
    expect(screen.queryByTestId('stub-legend')).toBeNull();
  });

  it('stacks the children in flex order: chip, legend', () => {
    const props = makeProps({
      heatOffered: true,
      viewlineUpsell: { show: true, onDismiss: vi.fn() },
    });
    render(<MapBottomLeftChrome {...props} />);
    const ids = [...screen.getByTestId(WRAPPER).children].map((el) => el.getAttribute('data-testid'));
    expect(ids).toEqual(['viewline-upsell-chip', 'stub-legend']);
  });
});

describe('MapBottomLeftChrome mounts', () => {
  it('dismisses the viewline offer and returns focus to the pane', () => {
    const props = makeProps({ viewlineUpsell: { show: true, onDismiss: vi.fn() } });
    render(<MapBottomLeftChrome {...props} />);
    fireEvent.click(screen.getByTestId('viewline-upsell-close'));
    expect(props.viewlineUpsell.onDismiss).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(props.mapPaneRef.current);
  });

  it('routes the legend callbacks', () => {
    const props = makeProps({ heatOffered: true });
    render(<MapBottomLeftChrome {...props} />);
    fireEvent.click(screen.getByTestId('stub-legend'));
    expect(props.legend.onOpenChange).toHaveBeenCalledWith(true);
  });
});
