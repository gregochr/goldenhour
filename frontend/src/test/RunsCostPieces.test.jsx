import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import DailySpendChart from '../components/runs/cost/DailySpendChart.jsx';
import CostChangeTable from '../components/runs/cost/CostChangeTable.jsx';
import { costResponse, testingBlock } from './runsCostTimingFixtures.js';

// The Cost view's chart and table pinned where a split could move them: the SVG's paint order, a hover index that
// outlives a shorter range, the running stack across app and testing bars, and the testing suite row's cells.

vi.mock('../hooks/useMeasuredWidth.js', () => ({ default: () => [null, 0] }));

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
