/**
 * `MapBottomLeftChrome` in isolation (code-quality-plan.md §4.1, Phase 2f-2): the wrapper condition, the
 * panel-only gating, the viewline chip's dismiss, the tide toggle's yield branch, the topic strip's held
 * flag, and the session state surviving an emptied corner. The MapView suites pin the real mounts.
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
vi.mock('../components/map/MapTopicStrip.jsx', () => ({
  default: (p) => (
    <div data-testid="stub-topic" data-open={String(p.open)} data-held={String(p.held)}>
      <button type="button" data-testid="stub-topic-toggle" onClick={() => p.onOpenChange(!p.open)}>t</button>
      <button type="button" data-testid="stub-topic-held" onClick={p.onOpenHeld}>h</button>
      <button type="button" data-testid="stub-topic-focus" onClick={p.fallbackFocus}>f</button>
    </div>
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
    topicStripMounted: false,
    legend: { variant: 'solar', onOpenChange: vi.fn() },
    topicStrip: { onOpenHeld: vi.fn() },
    tideStrip: { model: { visible: false }, yielded: false, onClearYield: vi.fn() },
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
    ['topic strip', { topicStripMounted: true }],
    ['legend on a panel', { heatOffered: true }],
    ['tide strip on a panel', { tideStrip: { model: { visible: true }, yielded: false } }],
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
      tideStrip: { model: { visible: true }, yielded: false },
    });
    render(<MapBottomLeftChrome {...props} />);
    // Neither the legend nor the tide strip alone opens the wrapper on a phone.
    expect(screen.queryByTestId(WRAPPER)).toBeNull();
  });

  it('keeps the legend and tide strip out of a phone wrapper opened by something else', () => {
    const props = makeProps({
      isMobile: true,
      heatOffered: true,
      topicStripMounted: true,
      tideStrip: { model: { visible: true }, yielded: false },
    });
    render(<MapBottomLeftChrome {...props} />);
    expect(screen.getByTestId('stub-topic')).toBeInTheDocument();
    expect(screen.queryByTestId('stub-legend')).toBeNull();
    expect(screen.queryByTestId('stub-tide')).toBeNull();
  });

  it('stacks the children in flex order: chip, legend, topics, upsell, tide strip', () => {
    const props = makeProps({
      heatOffered: true,
      topicStripMounted: true,
      viewlineUpsell: { show: true, onDismiss: vi.fn() },
      tideStrip: { model: { visible: true }, yielded: false },
      tideUpsell: { open: true, id: 'u', openerRef: { current: null } },
    });
    render(<MapBottomLeftChrome {...props} />);
    const ids = [...screen.getByTestId(WRAPPER).children].map((el) => el.getAttribute('data-testid'));
    expect(ids).toEqual([
      'viewline-upsell-chip', 'stub-legend', 'stub-topic', 'stub-tide-upsell', 'stub-tide',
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

  it('routes the legend and the topic strip callbacks', () => {
    const props = makeProps({ heatOffered: true, topicStripMounted: true });
    render(<MapBottomLeftChrome {...props} />);
    fireEvent.click(screen.getByTestId('stub-legend'));
    expect(props.legend.onOpenChange).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByTestId('stub-topic-held'));
    expect(props.topicStrip.onOpenHeld).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('stub-topic-focus'));
    expect(document.activeElement).toBe(props.mapPaneRef.current);
  });

  it('passes the upsell id to the strips only while the upsell is open', () => {
    const open = makeProps({
      tideStrip: { model: { visible: true }, yielded: false },
      tideUpsell: { open: true, id: 'up-9', openerRef: { current: 'opener' } },
    });
    const { unmount } = render(<MapBottomLeftChrome {...open} />);
    expect(screen.getByTestId('stub-tide')).toHaveAttribute('data-upsell', 'up-9');
    expect(screen.getByTestId('stub-tide-upsell')).toHaveAttribute('data-return', 'opener');
    unmount();
    render(<MapBottomLeftChrome {...makeProps({
      tideStrip: { model: { visible: true }, yielded: false },
    })}
    />);
    expect(screen.getByTestId('stub-tide')).toHaveAttribute('data-upsell', 'undefined');
  });
});

describe('MapBottomLeftChrome tide toggle', () => {
  const tideProps = (yielded) => makeProps({
    topicStripMounted: true,
    tideStrip: {
      model: { visible: true }, yielded, onClearYield: vi.fn(),
    },
  });

  it('starts collapsed and toggles open and closed', () => {
    render(<MapBottomLeftChrome {...tideProps(false)} />);
    expect(screen.getByTestId('stub-tide')).toHaveAttribute('data-collapsed', 'true');
    fireEvent.click(screen.getByTestId('stub-tide-toggle'));
    expect(screen.getByTestId('stub-tide')).toHaveAttribute('data-collapsed', 'false');
    fireEvent.click(screen.getByTestId('stub-tide-toggle'));
    expect(screen.getByTestId('stub-tide')).toHaveAttribute('data-collapsed', 'true');
  });

  it('when yielded, clears the yield row and opens the strip instead of toggling', () => {
    const props = tideProps(true);
    const { rerender } = render(<MapBottomLeftChrome {...props} />);
    expect(screen.getByTestId('stub-tide')).toHaveAttribute('data-collapsed', 'true');
    fireEvent.click(screen.getByTestId('stub-tide-toggle'));
    expect(props.tideStrip.onClearYield).toHaveBeenCalledTimes(1);
    // The parent clears the yield; the strip is now open.
    rerender(<MapBottomLeftChrome {...{ ...props, tideStrip: { ...props.tideStrip, yielded: false } }} />);
    expect(screen.getByTestId('stub-tide')).toHaveAttribute('data-collapsed', 'false');
  });

  it('holds the topic strip only while the tide strip is visible, open and not yielded', () => {
    const props = tideProps(false);
    const { rerender } = render(<MapBottomLeftChrome {...props} />);
    expect(screen.getByTestId('stub-topic')).toHaveAttribute('data-held', 'false');
    fireEvent.click(screen.getByTestId('stub-tide-toggle'));
    expect(screen.getByTestId('stub-topic')).toHaveAttribute('data-held', 'true');
    rerender(<MapBottomLeftChrome {...{ ...props, tideStrip: { ...props.tideStrip, yielded: true } }} />);
    expect(screen.getByTestId('stub-topic')).toHaveAttribute('data-held', 'false');
    rerender(<MapBottomLeftChrome {...{
      ...props, tideStrip: { ...props.tideStrip, model: { visible: false } },
    }}
    />);
    expect(screen.getByTestId('stub-topic')).toHaveAttribute('data-held', 'false');
  });
});

describe('MapBottomLeftChrome session state persistence', () => {
  it('keeps the tide strip expanded and the topic strip open across an emptied corner', () => {
    const open = makeProps({
      topicStripMounted: true,
      tideStrip: { model: { visible: true }, yielded: false },
    });
    const { rerender } = render(<MapBottomLeftChrome {...open} />);
    fireEvent.click(screen.getByTestId('stub-tide-toggle'));
    fireEvent.click(screen.getByTestId('stub-topic-toggle'));
    expect(screen.getByTestId('stub-tide')).toHaveAttribute('data-collapsed', 'false');
    expect(screen.getByTestId('stub-topic')).toHaveAttribute('data-open', 'true');

    // A window change empties the corner: the wrapper goes, the component (and its state) stays.
    rerender(<MapBottomLeftChrome {...makeProps({ mapPaneRef: open.mapPaneRef })} />);
    expect(screen.queryByTestId(WRAPPER)).toBeNull();

    rerender(<MapBottomLeftChrome {...open} />);
    expect(screen.getByTestId('stub-tide')).toHaveAttribute('data-collapsed', 'false');
    expect(screen.getByTestId('stub-topic')).toHaveAttribute('data-open', 'true');
  });
});
