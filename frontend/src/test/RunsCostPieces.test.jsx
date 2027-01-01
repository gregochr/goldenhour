import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import DailySpendChart from '../components/runs/cost/DailySpendChart.jsx';
import CostChangeTable from '../components/runs/cost/CostChangeTable.jsx';
import {
  costAllTime, costDays, costResponse, testingBlock, testingType,
} from './runsCostTimingFixtures.js';

// The Cost view's chart and table pinned where a split could move them: the SVG's paint order, a hover index that
// outlives a shorter range, the running stack across app and testing bars, and the testing suite row's cells.

const measured = vi.hoisted(() => ({ width: 0 }));
vi.mock('../hooks/useMeasuredWidth.js', () => ({ default: () => [null, measured.width] }));

beforeEach(() => {
  // A date outside the clock's year is drawn with its year, so the clock sits in the fixtures' year.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-02T12:00:00Z'));
  measured.width = 0;
});
afterEach(() => vi.useRealTimers());

function testedData(rangeDays = 14) {
  const data = costResponse();
  const last = data.days.at(-1).date;
  data.testing = testingBlock(data, { [last]: { SKY: 0.95, ASK: 0.2 } });
  data.rangeDays = rangeDays;
  return data;
}

const chart = (data, over = {}) => (
  <DailySpendChart
    data={data}
    selected={null}
    onSelect={vi.fn()}
    range={data.rangeDays}
    onRangeChange={vi.fn()}
    onOpenDay={vi.fn()}
    showTesting
    onShowTestingChange={vi.fn()}
    {...over}
  />
);

const dayTargets = () => screen.getAllByRole('button', { name: /Open this day/ });

/** One word per direct child of the SVG, so the paint order reads as a list. */
function paintOrder() {
  return [...screen.getByTestId('runs-cost-svg').children].map((node) => {
    const id = node.getAttribute('data-testid') ?? '';
    if (node.tagName === 'defs') return 'defs';
    if (id === 'runs-cost-average') return 'average';
    if (id === 'runs-cost-tooltip') return 'tooltip';
    if (id.startsWith('runs-cost-bar-')) return 'bar';
    if (id.startsWith('runs-cost-day-')) return 'target';
    return node.tagName === 'text' ? 'label' : 'grid';
  });
}

const runsOf = (words) => words.filter((word, i) => word !== words[i - 1]);

describe('DailySpendChart paint order', () => {
  it('paints patterns, grid, bars, average, hit targets, axis labels and the tooltip last', () => {
    render(chart(testedData()));
    fireEvent.mouseEnter(dayTargets()[3]);
    const order = paintOrder();
    expect(runsOf(order)).toEqual(['defs', 'grid', 'bar', 'average', 'target', 'label', 'tooltip']);
    expect(order.filter((word) => word === 'grid')).toHaveLength(5);
    expect(order.filter((word) => word === 'bar')).toHaveLength(14);
    expect(order.filter((word) => word === 'target')).toHaveLength(14);
  });
});

describe('DailySpendChart hover index across a range change', () => {
  it('draws no tooltip while the index is past the shorter range and shows it again after', () => {
    const long = testedData(14);
    const { rerender } = render(chart(long));
    fireEvent.mouseEnter(dayTargets()[10]);
    const shown = screen.getByTestId('runs-cost-tooltip').querySelector('text').textContent;
    rerender(chart(testedData(7)));
    expect(dayTargets()).toHaveLength(7);
    expect(screen.queryByTestId('runs-cost-tooltip')).toBeNull();
    rerender(chart(long));
    expect(screen.getByTestId('runs-cost-tooltip').querySelector('text')).toHaveTextContent(shown);
  });

  it('points at the same slot of the new range when the index still fits', () => {
    const { rerender } = render(chart(testedData(14)));
    fireEvent.mouseEnter(dayTargets()[2]);
    const before = screen.getByTestId('runs-cost-tooltip').querySelector('text').textContent;
    rerender(chart(testedData(7)));
    expect(screen.getByTestId('runs-cost-tooltip').querySelector('text').textContent).not.toBe(before);
  });
});

describe('DailySpendChart stack', () => {
  it('stacks every app type and then every testing suite on one running total', () => {
    render(chart(testedData()));
    const last = testedData().days.at(-1).date;
    const rects = [...screen.getByTestId(`runs-cost-bar-${last}`).querySelectorAll('rect')];
    expect(rects.map((r) => r.getAttribute('data-type') ?? r.getAttribute('data-testing')))
      .toEqual(['ASK_READY', 'SKY_EVAL', 'OVERNIGHT', 'AFTERNOON', 'SKY', 'ASK']);
    rects.slice(1).forEach((rect, i) => {
      const bottom = Number(rect.getAttribute('y')) + Number(rect.getAttribute('height'));
      expect(bottom).toBeCloseTo(Number(rects[i].getAttribute('y')), 8);
    });
    expect(Number(rects[0].getAttribute('y')) + Number(rects[0].getAttribute('height'))).toBeCloseTo(236, 8);
  });
});

describe('CostChangeTable testing suite row', () => {
  it('lays its cells out as name, last, prior, change, why and sparkline', () => {
    render(<CostChangeTable data={testedData()} selected={null} onSelect={vi.fn()} />);
    const row = screen.getByTestId('runs-cost-testing-row-sky');
    const cells = within(row).getAllByRole('cell');
    expect(cells).toHaveLength(6);
    expect(cells[0]).toHaveTextContent('CI tests · sky');
    expect(cells[0].querySelector('i')).toHaveAttribute('aria-hidden', 'true');
    expect(cells[1]).toHaveAttribute('data-testid', 'runs-cost-testing-row-sky-last');
    expect(cells[2]).toHaveTextContent('£1.10');
    expect(within(cells[3]).getByTestId('runs-cost-testing-row-sky-change')).toHaveTextContent('+£1.54');
    expect(cells[4]).toHaveAttribute('data-testid', 'runs-cost-testing-row-sky-why');
    expect(within(cells[5]).getByTestId('runs-cost-testing-spark-sky')).toBeInTheDocument();
  });

  it('keeps the suites in served order between the group row and the testing subtotal', () => {
    render(<CostChangeTable data={testedData()} selected={null} onSelect={vi.fn()} />);
    const ids = [...screen.getByTestId('runs-cost-table').children].map((n) => n.getAttribute('data-testid'));
    const from = ids.indexOf('runs-cost-testing-group');
    expect(ids.slice(from)).toEqual([
      'runs-cost-testing-group', 'runs-cost-testing-row-sky', 'runs-cost-testing-row-ask',
      'runs-cost-testing-subtotal', 'runs-cost-total',
    ]);
  });
});

describe('DailySpendChart hit targets and tooltip side', () => {
  it('opens the day on Enter and on Space, and on neither for another key', () => {
    const onOpenDay = vi.fn();
    const data = testedData();
    render(chart(data, { onOpenDay }));
    const target = dayTargets()[1];
    fireEvent.keyDown(target, { key: 'Enter' });
    fireEvent.keyDown(target, { key: ' ' });
    fireEvent.keyDown(target, { key: 'a' });
    const date = target.getAttribute('data-testid').replace('runs-cost-day-', '');
    expect(onOpenDay.mock.calls).toEqual([[date], [date]]);
  });

  it('sits right of an early day and left of a late one', () => {
    render(chart(testedData()));
    const tooltipX = (index) => {
      fireEvent.mouseEnter(dayTargets()[index]);
      return Number(screen.getByTestId('runs-cost-tooltip').getAttribute('transform').match(/\((\S+) /)[1]);
    };
    const slotX = (index) => Number(dayTargets()[index].getAttribute('x'));
    expect(tooltipX(1)).toBeGreaterThan(slotX(1));
    // The whole 196px box clears the slot; a clamp to the right edge alone would overlap it.
    expect(tooltipX(9) + 196).toBeLessThan(slotX(9));
  });
});

/** A response of {@code rangeDays} days (twice as many served), every shown day spending the same per type. */
const spending = (rangeDays, perDay) => costResponse({ rangeDays, days: costDays(rangeDays, '2026-11-01', perDay) });

const box = (node) => ({
  x: Number(node.getAttribute('x')), y: Number(node.getAttribute('y')),
  width: Number(node.getAttribute('width')), height: Number(node.getAttribute('height')),
});
const barRects = (date) => [...screen.getByTestId(`runs-cost-bar-${date}`).querySelectorAll('rect')];
const tooltipX = () => Number(screen.getByTestId('runs-cost-tooltip').getAttribute('transform').match(/\((\S+) /)[1]);
const hoverDay = (index) => fireEvent.mouseEnter(dayTargets()[index]);
const axisText = () => [...screen.getByTestId('runs-cost-svg').querySelectorAll(':scope > text')];

describe('DailySpendChart geometry', () => {
  it('keeps sub-penny amounts exact as they stack', () => {
    render(chart(spending(14, { ASK_READY: 0.004, SKY_EVAL: 0.004, OVERNIGHT: 0.004, AFTERNOON: 0.004 })));
    const rects = barRects('2026-11-01').map(box);
    rects.slice(1).forEach((rect, i) => expect(rect.y + rect.height).toBeCloseTo(rects[i].y, 8));
  });

  it('scales the axis to five per cent above the tallest day', () => {
    render(chart(spending(14, { OTHER: 8 })));
    expect(screen.getByTestId('runs-cost-svg')).toHaveTextContent('£10');
  });

  it('leaves a gap between the bars of a long history', () => {
    render(chart(spending(90, { OTHER: 1 })));
    const slot = box(dayTargets()[0]).width;
    expect(box(barRects('2026-11-01')[0]).width).toBeCloseTo(slot * 0.8, 8);
  });

  it('counts the date labels back from the last day', () => {
    render(chart(spending(30, { OTHER: 1 })));
    const labels = axisText();
    const last = box(dayTargets().at(-1));
    expect(labels).toHaveLength(8);
    expect(Number(labels.at(-1).getAttribute('x'))).toBeCloseTo(last.x + last.width / 2, 8);
  });
});

describe('DailySpendChart date labels in a new year', () => {
  it('shows the year of last year\'s days, each label clear of the next and the last inside the drawing', () => {
    vi.setSystemTime(new Date('2027-01-05T12:00:00Z'));
    measured.width = 343;
    render(chart(spending(30, { OTHER: 1 })));
    const labels = axisText().filter((node) => /^\d{1,2} (Oct|Nov) 2026$/.test(node.textContent));
    expect(labels.length).toBeGreaterThan(1);
    // The chart's own estimate of a label: 6px a character at its 10px.
    const spans = labels.map((node) => {
      const width = node.textContent.length * 6;
      const x = Number(node.getAttribute('x'));
      const left = node.getAttribute('text-anchor') === 'end' ? x - width : x - width / 2;
      return { left, right: left + width };
    });
    spans.slice(1).forEach((span, i) => expect(span.left).toBeGreaterThanOrEqual(spans[i].right));
    expect(spans.at(-1).right).toBeLessThanOrEqual(343);
  });
});

describe('DailySpendChart tooltip edges', () => {
  it('stays to the right of its day up to six tenths of the way along, then turns left', () => {
    render(chart(spending(30, { OTHER: 1 })));
    hoverDay(18);
    expect(tooltipX()).toBeGreaterThan(box(dayTargets()[18]).x);
    hoverDay(19);
    expect(tooltipX()).toBeLessThan(box(dayTargets()[19]).x);
  });

  it('is held at the plot edge on either side of a phone-width card', () => {
    measured.width = 320;
    render(chart(spending(14, { OTHER: 1 })));
    hoverDay(8);
    expect(tooltipX()).toBe(320 - 196 - 2);
    hoverDay(9);
    expect(tooltipX()).toBe(46);
  });
});

describe('DailySpendChart tooltip words', () => {
  it('names a suite as served and sets only the Total in bold', () => {
    const data = testedData();
    data.testing.types = data.testing.types.map((t) => (t.suite === 'SKY' ? { ...t, label: 'Served sky name' } : t));
    render(chart(data));
    hoverDay(13);
    expect(screen.getByTestId('runs-cost-tooltip-sky')).toHaveTextContent('Served sky name');
    expect(screen.getByTestId('runs-cost-tooltip-total')).toHaveClass('font-semibold');
    expect(screen.getByTestId('runs-cost-tooltip-app')).not.toHaveClass('font-semibold');
  });

  it('reads £0.00 in a day label for a suite that day does not carry', () => {
    render(chart(testedData()));
    expect(dayTargets()[13].getAttribute('aria-label')).toContain('CI tests · smoke £0.00');
  });
});

describe('DailySpendChart focus', () => {
  it('moves the tab stop with focus and drops the tooltip on blur', () => {
    render(chart(testedData()));
    fireEvent.focus(dayTargets()[4]);
    expect(dayTargets()[4]).toHaveAttribute('tabindex', '0');
    expect(screen.getByTestId('runs-cost-tooltip')).toBeInTheDocument();
    fireEvent.blur(dayTargets()[4]);
    expect(screen.queryByTestId('runs-cost-tooltip')).toBeNull();
  });

  it('takes End to the last day drawn', () => {
    render(chart(testedData()));
    dayTargets()[0].focus();
    fireEvent.keyDown(dayTargets()[0], { key: 'End' });
    expect(dayTargets().at(-1)).toHaveFocus();
  });

  it('keeps a day its own node when an earlier day is drawn in front of it', () => {
    const { rerender } = render(chart(testedData(14)));
    const node = screen.getByTestId('runs-cost-day-2026-11-01');
    rerender(chart(testedData(15)));
    expect(dayTargets()).toHaveLength(15);
    expect(screen.getByTestId('runs-cost-day-2026-11-01')).toBe(node);
  });
});

const table = (data) => <CostChangeTable data={data} selected={null} onSelect={vi.fn()} />;

describe('CostChangeTable testing rows', () => {
  const unknownData = (over) => {
    const data = costResponse(over);
    data.testing = testingBlock(data);
    data.testing.types = [testingType('SKY', { unknownRuns: 2 })];
    return data;
  };

  it('counts unknown usage in the row only in all time', () => {
    const { unmount } = render(table(unknownData()));
    expect(screen.queryByTestId('runs-cost-testing-row-sky-unknown')).toBeNull();
    unmount();
    render(table({ ...costAllTime(30), testing: unknownData(costAllTime(30)).testing }));
    expect(screen.getByTestId('runs-cost-testing-row-sky-unknown')).toHaveTextContent('2 usage unknown');
  });

  it('draws each suite its own sparkline', () => {
    const data = costResponse();
    const dates = data.days.map((d) => d.date);
    data.testing = testingBlock(data, {
      [dates[1]]: { SKY: 0.5 }, [dates[2]]: { SKY: 0.5 }, [dates[3]]: { SKY: 0.5 }, [dates[4]]: { ASK: 0.5 },
    });
    render(table(data));
    const bars = (suite) => screen.getByTestId(`runs-cost-testing-spark-${suite}`).querySelectorAll(':scope > rect');
    expect(bars('sky')).toHaveLength(3);
    expect(bars('ask')).toHaveLength(1);
  });

  it('lays an all-time suite row on the all-time columns', () => {
    const data = costAllTime(30);
    data.testing = testingBlock(data);
    render(table(data));
    const columns = (node) => [...node.classList].filter((c) => c.includes('grid-cols'));
    const header = screen.getByTestId('runs-cost-table').firstElementChild;
    expect(columns(screen.getByTestId('runs-cost-testing-row-sky'))).toEqual(columns(header));
  });
});
