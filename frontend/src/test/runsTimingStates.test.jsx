import { render, screen, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: vi.fn(() => false) }));

import DurationHistogram from '../components/runs/timing/DurationHistogram.jsx';
import ReadyByCard from '../components/runs/timing/ReadyByCard.jsx';
import RunsTimingView from '../components/runs/timing/RunsTimingView.jsx';
import SlowerScatter from '../components/runs/timing/SlowerScatter.jsx';
import SunsetPlanner from '../components/runs/timing/SunsetPlanner.jsx';
import {
  overnightTiming, timingResponse, timingRuns, timingStats,
} from './runsCostTimingFixtures.js';

// The empty, one-run and no-suggestion states of the Runs Timing view's parts, with the structure the charts keep:
// paint order, one tab stop, the slider and the live result never remounting.

const NOW = new Date('2026-11-02T09:26:00Z');
const NO_RUNS = {
  runs: [],
  stats: timingStats({
    count: 0, medianSeconds: null, p90Seconds: null, slowest: null, fastest: null, firstHalfMedianSeconds: null,
    secondHalfMedianSeconds: null, changePercent: null, skewed: false,
  }),
};
const ONE_RUN = {
  runs: timingRuns([900]),
  stats: timingStats({
    count: 1, medianSeconds: 900, p90Seconds: null, slowest: { seconds: 900, date: '2026-11-01' },
    fastest: { seconds: 900, date: '2026-11-01' }, firstHalfMedianSeconds: null, secondHalfMedianSeconds: 900,
    changePercent: null, skewed: false,
  }),
};

const textOf = (testId) => screen.getByTestId(testId).textContent.replace(/\s+/g, ' ').trim();
/** The element children of a node, as "tag" or "tag:testid", in paint order. */
const childKinds = (node) => [...node.children].map((child) => {
  const id = child.dataset.testid;
  return id ? `${child.tagName}:${id.replace(/-cycle-\d+$/, '')}` : child.tagName;
});

/** A ResizeObserver that reports one width the first time anything is observed, and never again. */
function stubOneMeasure(width) {
  let reported = false;
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback) { this.callback = callback; }

    observe() {
      if (reported) return;
      reported = true;
      this.callback([{ contentRect: { width } }]);
    }

    disconnect() { this.callback = null; }
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('DurationHistogram', () => {
  it('with no runs shows the heading and the empty line only', () => {
    render(<DurationHistogram timing={timingResponse(NO_RUNS)} />);
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('How long Afternoon refresh takes');
    expect(childKinds(screen.getByTestId('runs-hist-card'))).toEqual(['DIV', 'P:runs-hist-empty']);
  });

  it('with one run paints gridlines, one bar, the median and slowest markers, then the time ticks', () => {
    render(<DurationHistogram timing={timingResponse(ONE_RUN)} />);
    const kinds = childKinds(screen.getByTestId('runs-hist-svg'));
    expect(kinds.filter((kind) => kind.startsWith('g:'))).toEqual(['g:runs-hist-marker-median', 'g:runs-hist-marker-slowest']);
    expect(kinds.indexOf('rect:runs-hist-bar')).toBeGreaterThan(kinds.indexOf('g'));
    expect(kinds.indexOf('rect:runs-hist-bar')).toBeLessThan(kinds.indexOf('g:runs-hist-marker-median'));
    expect(kinds.lastIndexOf('text')).toBe(kinds.length - 1);
    expect(screen.getByRole('img', { name: 'Histogram of 1 Afternoon refresh durations, bin width 3s' })).toBeInTheDocument();
  });

  it('paints the curve over the bars and under the markers', () => {
    render(<DurationHistogram timing={timingResponse()} />);
    const kinds = childKinds(screen.getByTestId('runs-hist-svg'));
    expect(kinds.lastIndexOf('rect:runs-hist-bar')).toBeLessThan(kinds.indexOf('polyline:runs-hist-kde'));
    expect(kinds.indexOf('polyline:runs-hist-kde')).toBeLessThan(kinds.indexOf('g:runs-hist-marker-median'));
  });

  it('keeps the measured width across a range with no runs', () => {
    stubOneMeasure(640);
    const { rerender } = render(<DurationHistogram timing={timingResponse()} />);
    expect(screen.getByTestId('runs-hist-svg')).toHaveAttribute('viewBox', '0 0 640 230');
    rerender(<DurationHistogram timing={timingResponse(NO_RUNS)} />);
    rerender(<DurationHistogram timing={timingResponse()} />);
    expect(screen.getByTestId('runs-hist-svg')).toHaveAttribute('viewBox', '0 0 640 230');
  });
});

describe('SlowerScatter', () => {
  const scatter = (over) => <SlowerScatter timing={timingResponse(over)} onOpenDay={vi.fn()} now={NOW} />;

  it('with no runs shows the heading and the empty line only', () => {
    render(scatter(NO_RUNS));
    expect(childKinds(screen.getByTestId('runs-scatter-card'))).toEqual(['DIV', 'P:runs-scatter-empty']);
  });

  it('with one run draws one tabbable dot, no trend note and five time labels', () => {
    render(scatter(ONE_RUN));
    const dots = screen.getAllByRole('button');
    expect(dots).toHaveLength(1);
    expect(dots[0]).toHaveAttribute('tabindex', '0');
    expect(screen.queryByTestId('runs-scatter-trend')).toBeNull();
    const kinds = childKinds(screen.getByTestId('runs-scatter-svg'));
    expect(kinds.filter((kind) => kind === 'text')).toHaveLength(5);
  });

  it('paints gridlines, dots, the rolling line, the time labels and the tooltip last', () => {
    render(scatter());
    fireEvent.mouseEnter(screen.getByTestId('runs-scatter-dot-cycle-103'));
    const kinds = childKinds(screen.getByTestId('runs-scatter-svg'));
    const rolling = kinds.indexOf('polyline:runs-scatter-rolling');
    expect(kinds.indexOf('circle:runs-scatter-dot')).toBeGreaterThan(kinds.indexOf('g'));
    expect(kinds.lastIndexOf('circle:runs-scatter-dot')).toBeLessThan(rolling);
    expect(kinds.slice(rolling + 1)).toEqual(['text', 'text', 'text', 'text', 'text', 'g:runs-scatter-tooltip']);
  });

  it('moves the one tab stop and the tooltip with the arrow keys', () => {
    render(scatter());
    const first = screen.getByTestId('runs-scatter-dot-cycle-100');
    act(() => first.focus());
    expect(textOf('runs-scatter-tooltip')).toContain('7m 20s');
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    const second = screen.getByTestId('runs-scatter-dot-cycle-101');
    expect(document.activeElement).toBe(second);
    expect(second).toHaveAttribute('tabindex', '0');
    expect(first).toHaveAttribute('tabindex', '-1');
    expect(textOf('runs-scatter-tooltip')).toContain('11m 40s');
  });
});

describe('SunsetPlanner', () => {
  const slide = (value) => fireEvent.change(screen.getByTestId('runs-planner-offset'), { target: { value } });

  it('with no runs replays nothing, suggests nothing and offers only the Scheduler', () => {
    render(<SunsetPlanner timing={timingResponse(NO_RUNS)} />);
    expect(textOf('runs-planner-result')).toBe('No runs measured in this range to replay.');
    expect(screen.getByTestId('runs-planner-result')).toHaveAttribute('data-tone', 'border-line');
    expect(screen.queryByTestId('runs-planner-dot')).toBeNull();
    expect(textOf('runs-planner-suggestion')).toBe('Not enough runs yet to suggest a start.Open in Scheduler');
  });

  it('with one run has no suggestion and no Try it, but still resets a moved slider', () => {
    render(<SunsetPlanner timing={timingResponse(ONE_RUN)} />);
    expect(textOf('runs-planner-suggestion-text')).toBe('Not enough runs yet to suggest a start.');
    expect(screen.queryByTestId('runs-planner-try')).toBeNull();
    slide('100');
    expect(textOf('runs-planner-suggestion')).toBe(
      'Not enough runs yet to suggest a start.Reset to current (4h 10m)Open in Scheduler',
    );
  });

  it('says nothing about today when no sunset is served', () => {
    render(<SunsetPlanner timing={timingResponse({ todaySunset: null })} />);
    expect(textOf('runs-planner-result')).toBe('10 of 10 runs (100%) would have had answers ready 30 min before sunset.');
  });

  it('keeps the same slider and live result through every change', () => {
    render(<SunsetPlanner timing={timingResponse()} />);
    const slider = screen.getByTestId('runs-planner-offset');
    const result = screen.getByTestId('runs-planner-result');
    act(() => slider.focus());
    slide('35');
    fireEvent.click(screen.getByTestId('runs-planner-buffer-60'));
    expect(screen.getByTestId('runs-planner-offset')).toBe(slider);
    expect(screen.getByTestId('runs-planner-result')).toBe(result);
    expect(document.activeElement).toBe(slider);
  });

  it('sets the labels outwards when the start is nearer sunset than the time answers are needed', () => {
    render(<SunsetPlanner timing={timingResponse()} />);
    slide('45');
    fireEvent.click(screen.getByTestId('runs-planner-buffer-60'));
    expect(screen.getByText('Start', { selector: 'text' })).toHaveAttribute('text-anchor', 'start');
    expect(screen.getByText('Needed by', { selector: 'text' })).toHaveAttribute('text-anchor', 'end');
  });

  it('words a run that finishes after sunset as after it', () => {
    render(<SunsetPlanner timing={timingResponse()} />);
    slide('20');
    const titles = screen.getAllByTestId('runs-planner-dot').map((dot) => dot.textContent);
    expect(titles[9]).toBe('Sun 1 Nov: took 52m 50s, ready 33m after sunset');
    expect(titles[0]).toBe('Fri 23 Oct: took 7m 20s, ready 13m before sunset');
  });
});

describe('ReadyByCard', () => {
  it('says a sunrise-relative Afternoon trigger leaves no sunset start to plan', () => {
    render(<ReadyByCard timing={timingResponse({ trigger: { solarEvent: 'SUNRISE', offsetMinutes: 60 } })} />);
    expect(textOf('runs-ready-fixed')).toBe(
      'Afternoon refresh starts relative to sunrise, not sunset, so there is no sunset start to plan. '
      + 'Switch it to a sunset trigger in the Scheduler to use the planner.',
    );
  });

  it('gives today\'s sunrise alone when there is no 9-in-10 line', () => {
    render(<ReadyByCard timing={overnightTiming({ p90ReadyAt: null, slackAtP90Minutes: null })} />);
    expect(textOf('runs-ready-sunrise')).toBe('06:50 today');
  });
});

describe('RunsTimingView', () => {
  const view = (timing, props = {}) => render(
    <RunsTimingView
      timing={{ loading: false, error: null, refresh: vi.fn(), ...timing }}
      type="OVERNIGHT"
      onTypeChange={vi.fn()}
      range={60}
      onRangeChange={vi.fn()}
      measure="ready"
      onMeasureChange={vi.fn()}
      onOpenDay={vi.fn()}
      now={NOW}
      {...props}
    />,
  );

  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', undefined);
  });

  it('says one cycle has no linked answers run, in the singular', () => {
    view({ data: overnightTiming({ withoutAnswersLink: 1 }) });
    expect(textOf('runs-timing-unlinked')).toBe('1 cycle has no linked answers run and is left out of this measure.');
  });

  it('says nothing about unlinked cycles on the cycle measure', () => {
    view({ data: overnightTiming({ withoutAnswersLink: 2 }) }, { measure: 'cycle' });
    expect(screen.queryByTestId('runs-timing-unlinked')).toBeNull();
  });

  it('lays out the stale note, strip, unlinked note, histogram and lower row in that order', () => {
    view({ data: overnightTiming({ withoutAnswersLink: 2 }), error: 'Could not refresh' });
    const root = screen.getByTestId('runs-timing-view');
    const ids = ['runs-timing-controls', 'runs-timing-stale', 'runs-timing-stats', 'runs-timing-unlinked', 'runs-hist-card', 'runs-timing-lower'];
    const found = ids.map((id) => screen.getByTestId(id));
    found.slice(1).forEach((node, i) => {
      expect(found[i].compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
    expect(root).toContainElement(found[5]);
  });

  it('shows the skeleton while loading and keeps the chips', () => {
    view({ data: null, loading: true });
    expect(screen.getByTestId('runs-timing-loading')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Run type' })).toBeInTheDocument();
  });

  it('shows the error with Retry when there is nothing to show', () => {
    const refresh = vi.fn();
    view({ data: null, error: 'No luck', refresh });
    expect(screen.getByTestId('runs-timing-error')).toHaveTextContent('No luck');
    expect(screen.queryByTestId('runs-timing-loading')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
