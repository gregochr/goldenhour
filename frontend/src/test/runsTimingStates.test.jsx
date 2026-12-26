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
    expect(kinds[0]).toBe('g');
    expect(kinds.filter((kind) => kind === 'rect:runs-hist-bar')).toHaveLength(1);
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

  it('keeps a curve that is taller than the bars inside the plot', () => {
    render(<DurationHistogram timing={timingResponse({ runs: timingRuns([119, 121]) })} />);
    const heights = screen.getByTestId('runs-hist-kde').getAttribute('points').split(' ').map((p) => Number(p.split(',')[1]));
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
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
    expect(kinds[0]).toBe('g');
    expect(kinds.indexOf('circle:runs-scatter-dot')).toBeGreaterThan(kinds.lastIndexOf('g'));
    expect(kinds.lastIndexOf('circle:runs-scatter-dot')).toBeLessThan(rolling);
    expect(kinds.slice(rolling + 1)).toEqual(['text', 'text', 'text', 'text', 'text', 'g:runs-scatter-tooltip']);
  });

  it('moves the one tab stop to a dot focused directly', () => {
    render(scatter());
    const fourth = screen.getByTestId('runs-scatter-dot-cycle-103');
    act(() => fourth.focus());
    expect(fourth).toHaveAttribute('tabindex', '0');
    expect(screen.getByTestId('runs-scatter-dot-cycle-100')).toHaveAttribute('tabindex', '-1');
  });

  it('takes Enter and Space for itself, so the page does not also act on them', () => {
    render(scatter());
    const dot = screen.getByTestId('runs-scatter-dot-cycle-100');
    expect(fireEvent.keyDown(dot, { key: 'Enter' })).toBe(false);
    expect(fireEvent.keyDown(dot, { key: ' ' })).toBe(false);
  });

  it('says a change of nothing as a figure', () => {
    render(scatter({ stats: timingStats({ changePercent: 0 }) }));
    expect(textOf('runs-scatter-trend')).toMatch(/\(\+?0%\)\.$/);
  });

  /** Where the tooltip of a run starting this share of the way across a 30-day axis is drawn. */
  const tooltipX = (share) => {
    const startedAt = new Date(NOW.getTime() - (1 - share) * 30 * 86_400_000).toISOString();
    const runs = [{ ...timingRuns([900])[0], startedAt, date: startedAt.slice(0, 10) }];
    render(scatter({ ...ONE_RUN, runs, rangeDays: 30 }));
    fireEvent.mouseEnter(screen.getByTestId('runs-scatter-dot-cycle-100'));
    return Number(/translate\(([\d.]+) /.exec(screen.getByTestId('runs-scatter-tooltip').getAttribute('transform'))[1]);
  };

  // At the 420 fallback the plot runs from 52 to 412, and the tooltip changes side past 55% of it.
  it('sets the tooltip right of a dot half way across', () => {
    expect(tooltipX(0.5)).toBeCloseTo(240, 0);
  });

  it('holds a right-hand tooltip inside the chart', () => {
    expect(tooltipX(0.54)).toBe(242);
  });

  it('sets the tooltip left of a dot past the change of side', () => {
    expect(tooltipX(0.6)).toBeCloseTo(84, 0);
  });

  it('holds a left-hand tooltip clear of the axis labels on a narrow chart', () => {
    stubOneMeasure(300);
    expect(tooltipX(0.6)).toBe(52);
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

  it('keeps the same slider and live result through a slider and a buffer change', () => {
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

  const labelAndLine = (name) => {
    const label = screen.getByText(name, { selector: 'text' });
    return { label, gap: Number(label.getAttribute('x')) - Number(label.previousElementSibling.getAttribute('x1')) };
  };

  it('sets the labels apart as if the start were first when both lines coincide', () => {
    render(<SunsetPlanner timing={timingResponse()} />);
    slide('30');
    expect(screen.getByText('Start', { selector: 'text' })).toHaveAttribute('text-anchor', 'end');
    expect(screen.getByText('Needed by', { selector: 'text' })).toHaveAttribute('text-anchor', 'start');
  });

  it('nudges the Needed by label off its line only when the lines are close', () => {
    render(<SunsetPlanner timing={timingResponse()} />);
    expect(labelAndLine('Needed by').gap).toBe(0);
    slide('35');
    expect(labelAndLine('Needed by').gap).toBeCloseTo(4);
  });

  it('marks an hour after sunset with a plus and one before with a minus', () => {
    render(<SunsetPlanner timing={timingResponse({ runs: timingRuns([440, 5400]) })} />);
    slide('20');
    const strip = screen.getByTestId('runs-planner-svg');
    expect(strip).toHaveTextContent('+1h');
    slide('250');
    expect(strip).toHaveTextContent('\u22124h');
  });

  it('says a run finished, not that answers were ready, on the cycle measure', () => {
    render(<SunsetPlanner timing={timingResponse({ measure: 'cycle' })} />);
    expect(screen.getAllByTestId('runs-planner-dot')[0].textContent).toBe('Fri 23 Oct: took 7m 20s, finished 4h 3m before sunset');
  });

  it('ends today\'s sentence at the sunset when there is one run and so no 9-in-10 time', () => {
    render(<SunsetPlanner timing={timingResponse(ONE_RUN)} />);
    expect(textOf('runs-planner-result')).toBe(
      '1 of 1 runs (100%) would have had answers ready 30 min before sunset. Today that means starting at 12:39 (sunset 16:49).',
    );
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
    render(<ReadyByCard timing={overnightTiming({
      ...ONE_RUN, typicalReadyAt: '2026-11-02T03:10:00Z', worstReadyAt: '2026-11-02T03:10:00Z', p90ReadyAt: null,
      slackAtP90Minutes: null,
    })} />);
    expect(textOf('runs-ready-sunrise')).toBe('06:50 today');
  });

  it('puts the briefing in the chain after a cycle', () => {
    render(<ReadyByCard timing={timingResponse({ type: 'BRIEFING', typeLabel: 'Daily briefing', trigger: null, todaySunset: null })} />);
    expect(textOf('runs-ready-explainer')).toContain('Daily briefing runs after each cycle finishes');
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

  it('lays out the stale note, strip, unlinked note, histogram and lower row in that order', () => {
    view({ data: overnightTiming({ withoutAnswersLink: 2 }), error: 'Could not refresh' });
    const root = screen.getByTestId('runs-timing-view');
    const ids = ['runs-timing-controls', 'runs-timing-stale', 'runs-timing-stats', 'runs-timing-unlinked', 'runs-hist-card', 'runs-timing-lower'];
    const found = ids.map((id) => screen.getByTestId(id));
    found.slice(1).forEach((node, i) => {
      expect(found[i].compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });
    expect(root).toContainElement(found[5]);
  });
});
