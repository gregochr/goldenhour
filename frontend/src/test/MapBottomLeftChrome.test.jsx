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
vi.mock('../components/map/MapTideStrip.jsx', () => ({
  default: (p) => (
    <div data-testid="stub-tide" data-collapsed={String(p.collapsed)} data-upsell={String(p.upsellId)}>
      <button type="button" data-testid="stub-tide-toggle" onClick={p.onToggleCollapse}>c</button>
    </div>
  ),
}));
vi.mock('../components/map/TideUpsell.jsx', () => ({
  default: (p) => (
    <div data-testid="stub-tide-upsell" data-return={String(p.returnFocus() ?? 'none')}>{p.id}</div>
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
    tideStrip: { model: { visible: false } },
    tideUpsell: {
      open: false, id: 'up-1', openerRef: { current: null }, onOpen: vi.fn(),
    },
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
    ['tide strip on a panel', { tideStrip: { model: { visible: true } } }],
    ['tide upsell', { tideUpsell: { open: true, id: 'u', openerRef: { current: null } } }],
  ])('renders the wrapper for the %s alone', (_label, overrides) => {
    const props = makeProps(overrides);
    render(<MapBottomLeftChrome {...props} />);
    expect(screen.getByTestId(WRAPPER)).toBeInTheDocument();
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

  it('gates the legend and the tide strip off on a phone', () => {
    const props = makeProps({
      isMobile: true,
      heatOffered: true,
      tideStrip: { model: { visible: true } },
    });
    render(<MapBottomLeftChrome {...props} />);
    // Neither the legend nor the tide strip alone opens the wrapper on a phone.
    expect(screen.queryByTestId(WRAPPER)).toBeNull();
  });

  it('keeps the legend and tide strip out of a phone wrapper opened by something else', () => {
    const props = makeProps({
      isMobile: true,
      heatOffered: true,
      viewlineUpsell: { show: true, onDismiss: vi.fn() },
      tideStrip: { model: { visible: true } },
    });
    render(<MapBottomLeftChrome {...props} />);
    expect(screen.getByTestId('viewline-upsell-chip')).toBeInTheDocument();
    expect(screen.queryByTestId('stub-legend')).toBeNull();
    expect(screen.queryByTestId('stub-tide')).toBeNull();
  });

  it('stacks the children in flex order: chip, legend, upsell, tide strip', () => {
    const props = makeProps({
      heatOffered: true,
      viewlineUpsell: { show: true, onDismiss: vi.fn() },
      tideStrip: { model: { visible: true } },
      tideUpsell: { open: true, id: 'u', openerRef: { current: null } },
    });
    render(<MapBottomLeftChrome {...props} />);
    const ids = [...screen.getByTestId(WRAPPER).children].map((el) => el.getAttribute('data-testid'));
    expect(ids).toEqual([
      'viewline-upsell-chip', 'stub-legend', 'stub-tide-upsell', 'stub-tide',
    ]);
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

  it('passes the upsell id to the strips only while the upsell is open', () => {
    const open = makeProps({
      tideStrip: { model: { visible: true } },
      tideUpsell: { open: true, id: 'up-9', openerRef: { current: 'opener' } },
    });
    const { unmount } = render(<MapBottomLeftChrome {...open} />);
    expect(screen.getByTestId('stub-tide')).toHaveAttribute('data-upsell', 'up-9');
    expect(screen.getByTestId('stub-tide-upsell')).toHaveAttribute('data-return', 'opener');
    unmount();
    render(<MapBottomLeftChrome {...makeProps({
      tideStrip: { model: { visible: true } },
    })}
    />);
    expect(screen.getByTestId('stub-tide')).toHaveAttribute('data-upsell', 'undefined');
  });
});

describe('MapBottomLeftChrome tide toggle', () => {
  it('starts collapsed and toggles open and closed', () => {
    render(<MapBottomLeftChrome {...makeProps({ tideStrip: { model: { visible: true } } })} />);
    expect(screen.getByTestId('stub-tide')).toHaveAttribute('data-collapsed', 'true');
    fireEvent.click(screen.getByTestId('stub-tide-toggle'));
    expect(screen.getByTestId('stub-tide')).toHaveAttribute('data-collapsed', 'false');
    fireEvent.click(screen.getByTestId('stub-tide-toggle'));
    expect(screen.getByTestId('stub-tide')).toHaveAttribute('data-collapsed', 'true');
  });
});

describe('MapBottomLeftChrome session state persistence', () => {
  it('keeps the tide strip expanded across an emptied corner', () => {
    const open = makeProps({ tideStrip: { model: { visible: true } } });
    const { rerender } = render(<MapBottomLeftChrome {...open} />);
    fireEvent.click(screen.getByTestId('stub-tide-toggle'));
    expect(screen.getByTestId('stub-tide')).toHaveAttribute('data-collapsed', 'false');

    // A window change empties the corner: the wrapper goes, the component (and its state) stays.
    rerender(<MapBottomLeftChrome {...makeProps({ mapPaneRef: open.mapPaneRef })} />);
    expect(screen.queryByTestId(WRAPPER)).toBeNull();

    rerender(<MapBottomLeftChrome {...open} />);
    expect(screen.getByTestId('stub-tide')).toHaveAttribute('data-collapsed', 'false');
  });
});
