import { useId, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import { Chip, ChipDivider, ChipGroup, ChipRow } from '../../data/Chips.jsx';
import Segmented from '../../data/Segmented.jsx';
import useMeasuredWidth from '../../../hooks/useMeasuredWidth.js';
import useRovingSlots from '../../../hooks/useRovingSlots.js';
import { SkeletonBlock } from '../RunsViewState.jsx';
import {
  COST_ORDER, TEST_SUITES, TEST_SWATCH, chartSeries, costSelection, costTypeLabel, selectionSummary, sinceLabel,
  testingDayMap, testingOf,
} from '../../../utils/runsCost.js';
import { toggleType } from '../../../utils/runsQuery.js';
import { formatGbp, typeStyle } from '../../../utils/runsDay.js';
import { COST_RANGES, niceScale } from '../../../utils/runsTiming.js';
import { useIsMobile } from '../../../hooks/useIsMobile.js';
import { formatDay, formatDayMonth } from '../../../utils/travelDays.js';

const CARD = 'rounded-xl border border-line bg-surface p-4 max-[639px]:px-3';
// The drawing space. The viewBox is as wide as the card in pixels (measured), so the text stays real pixels.
const VIEW_W_FALLBACK = 800;
const HEIGHT = 260;
const LEFT = 46;
const RIGHT = 8;
const TOP = 10;
const BOTTOM = 24;
const TOOLTIP_W = 196;
const LINE_H = 15;
/** The share of a slot left empty between two bars. */
const GAP_SHARE = 0.2;
/** Below this slot width (px) the gap goes and the bars touch, so a long history keeps its bars. */
const MIN_GAP_SLOT = 5;
/** The widest a bar is drawn (px), so a short range does not read as blocks. */
const MAX_BAR = 40;
/** How faint the types that are not selected are drawn. */
const DIM = 0.12;
/** The most labels on the x axis, roughly. */
const X_LABELS = 8;
/** A date label's width per character at its 10px, and the least room left between two labels (px). */
const CHAR_W = 6;
const LABEL_GAP = 4;
/** The period buttons: the long labels, and the short ones a phone has room for (the accessible name stays long). */
const rangeOptions = (short) => COST_RANGES.map((range) => {
  const long = range === 'all' ? 'All time' : `${range} days`;
  const brief = range === 'all' ? 'All' : `${range}d`;
  return { value: String(range), label: short ? brief : long, ariaLabel: long };
});

/**
 * The testing layer's pattern fills and strokes, one class set per suite. Whole class names, so Tailwind's scanner
 * keeps each colour token (a name built at runtime would be pruned).
 */
const TEST_FILL = { SKY: 'fill-test-sky', ASK: 'fill-test-ask', SMOKE: 'fill-test-smoke' };
const TEST_TINT = { SKY: 'fill-test-sky/20', ASK: 'fill-test-ask/20', SMOKE: 'fill-test-smoke/20' };
const TEST_STROKE = { SKY: 'stroke-test-sky', ASK: 'stroke-test-ask', SMOKE: 'stroke-test-smoke' };
const TEST_LABEL = { SKY: 'CI tests · sky', ASK: 'CI tests · ask', SMOKE: 'CI tests · smoke' };

/** One suite's hatch: a faint tint under 2.5px diagonal stripes, in the suite's own colour token. */
function HatchPattern({ id, tint, stripe }) {
  return (
    <pattern id={id} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="6" height="6" className={tint} />
      <rect width="2.5" height="6" className={stripe} />
    </pattern>
  );
}

HatchPattern.propTypes = { id: PropTypes.string.isRequired, tint: PropTypes.string.isRequired, stripe: PropTypes.string.isRequired };

/** The y axis label for a gridline: pence only while the scale is small. */
const axisLabel = (value, step) => `£${value.toFixed(step < 1 ? 2 : (step % 1 !== 0 ? 1 : 0))}`;

/** Where everything sits in the drawing space, for the days drawn at this measured width. */
function plotGeometry(measured, shown, testingDays, withTesting) {
  const viewW = measured > 0 ? measured : VIEW_W_FALLBACK;
  const plotW = viewW - LEFT - RIGHT;
  const plotH = HEIGHT - TOP - BOTTOM;
  const n = shown.length;
  const peak = Math.max(0, ...shown.map((day) => Number((withTesting && testingDays.get(day.date)?.appPlusTestingGbp) || day.totalGbp)));
  const scale = niceScale(peak * 1.05);
  const slot = n > 0 ? plotW / n : plotW;
  const gap = slot >= MIN_GAP_SLOT ? Math.max(1, slot * GAP_SHARE) : 0;
  const barW = Math.min(MAX_BAR, Math.max(1, slot - gap));
  const y = (value) => TOP + plotH - (value / scale.max) * plotH;
  return { viewW, plotW, plotH, n, scale, slot, barW, y, empty: peak === 0 };
}

/**
 * One day's bar, stacked once before it is drawn: the app types in the handoff's order, then the testing suites on top
 * of the same running total.
 */
function stackDay(day, testingByType, y) {
  let stacked = 0;
  const stack = (keys, byType) => keys.map((key) => ({ key, amount: Number(byType?.[key] ?? 0) }))
    .filter((segment) => segment.amount > 0)
    .map((segment) => {
      const top = y(stacked + segment.amount);
      stacked += segment.amount;
      return { ...segment, top };
    });
  const app = stack(COST_ORDER, day.byType);
  return { app, tests: stack(TEST_SUITES, testingByType) };
}

/** The gridlines and their pound labels. */
function SpendGrid({ geometry }) {
  const { scale, plotW, y } = geometry;
  return Array.from({ length: 5 }, (_, i) => scale.step * i).map((value) => (
    <g key={value}>
      <line x1={LEFT} x2={LEFT + plotW} y1={y(value)} y2={y(value)} className="stroke-line" strokeWidth="1" />
      <text x={LEFT - 6} y={y(value) + 3} fontSize="10" textAnchor="end" className="fill-ink-3 tabular-nums">
        {axisLabel(value, scale.step)}
      </text>
    </g>
  ));
}

SpendGrid.propTypes = { geometry: PropTypes.object.isRequired };

/** One stacked bar per day; the app types that are not picked are faint, the testing suites are hatched. */
function SpendBars({ days, picked, testing, geometry }) {
  const { slot, barW, plotH, scale, y } = geometry;
  return days.map((day, i) => {
    const stack = stackDay(day, testing.days.get(day.date)?.byType, y);
    const x = LEFT + i * slot + (slot - barW) / 2;
    return (
      <g key={day.date} data-testid={`runs-cost-bar-${day.date}`}>
        {stack.app.map(({ key: type, amount, top }) => (
          <rect
            key={type}
            x={x}
            y={top}
            width={barW}
            height={(amount / scale.max) * plotH}
            className={typeStyle(type).fill}
            opacity={picked.length > 0 && !picked.includes(type) ? DIM : 1}
            data-type={type}
          />
        ))}
        {testing.on && stack.tests.map(({ key: suite, amount, top }) => (
          <rect
            key={suite}
            x={x}
            y={top}
            width={barW}
            height={(amount / scale.max) * plotH}
            fill={`url(#${testing.patternId}-${suite.toLowerCase()})`}
            className={TEST_STROKE[suite]}
            strokeWidth="1"
            data-testing={suite}
          />
        ))}
      </g>
    );
  });
}

SpendBars.propTypes = {
  days: PropTypes.array.isRequired,
  picked: PropTypes.arrayOf(PropTypes.string).isRequired,
  testing: PropTypes.object.isRequired,
  geometry: PropTypes.object.isRequired,
};

/** A day's accessible name: the total, and with the testing layer the app and each suite apart. */
function dayLabel(day, testing) {
  const dayTesting = testing.on ? testing.days.get(day.date) ?? null : null;
  const soFar = day.costComplete === false ? ' so far' : '';
  return dayTesting
    ? `${formatDay(day.date)}: ${formatGbp(dayTesting.appPlusTestingGbp)} in total${soFar}. `
      + `App ${formatGbp(day.totalGbp)}. `
      + `${TEST_SUITES.map((suite) => `${testing.label(suite)} ${formatGbp(dayTesting.byType?.[suite] ?? 0)}`).join('. ')}. `
      + 'Open this day.'
    : `${formatDay(day.date)}: ${formatGbp(day.totalGbp)}${soFar}. Open this day.`;
}

/** The full-height transparent targets over the days: hover or focus shows the tooltip, click or Enter opens the day. */
function DayHitTargets({ days, testing, geometry, slotProps, onHover, onOpenDay }) {
  const { slot, plotH } = geometry;
  return days.map((day, i) => {
    const roving = slotProps(i);
    return (
      <rect
        key={day.date}
        x={LEFT + i * slot}
        y={TOP}
        width={slot}
        height={plotH}
        className="cursor-pointer fill-transparent focus-visible:stroke-focus"
        role="button"
        aria-label={dayLabel(day, testing)}
        data-slot={roving['data-slot']}
        tabIndex={roving.tabIndex}
        onClick={() => onOpenDay(day.date)}
        onKeyDown={(event) => {
          roving.onKeyDown(event);
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onOpenDay(day.date);
          }
        }}
        onFocus={() => {
          roving.onFocus();
          onHover(i);
        }}
        onBlur={() => onHover(null)}
        onMouseEnter={() => onHover(i)}
        onMouseLeave={() => onHover(null)}
        data-testid={`runs-cost-day-${day.date}`}
      />
    );
  });
}

DayHitTargets.propTypes = {
  days: PropTypes.array.isRequired,
  testing: PropTypes.object.isRequired,
  geometry: PropTypes.object.isRequired,
  slotProps: PropTypes.func.isRequired,
  onHover: PropTypes.func.isRequired,
  onOpenDay: PropTypes.func.isRequired,
};

/**
 * Below the type lines: [Selected], [App], Total. The App line appears only with the testing layer, where the Total is
 * the app and the CI tests together.
 */
function tooltipFooter(day, dayTesting, picked, withTesting) {
  const footer = [];
  if (picked.length > 1) {
    const subtotal = picked.reduce((sum, type) => sum + Number(day.byType?.[type] ?? 0), 0);
    footer.push({ key: 'selected', label: 'Selected', value: formatGbp(subtotal), testId: 'runs-cost-tooltip-selected' });
  }
  if (withTesting) {
    footer.push({ key: 'app', label: 'App', value: formatGbp(day.totalGbp), testId: 'runs-cost-tooltip-app' });
  }
  footer.push({
    key: 'total',
    label: 'Total',
    value: `${formatGbp(withTesting && dayTesting ? dayTesting.appPlusTestingGbp : day.totalGbp)}${day.costComplete === false ? ' so far' : ''}`,
    testId: 'runs-cost-tooltip-total',
    strong: true,
  });
  return footer;
}

/** The tooltip of the hovered or focused day, drawn inside the SVG beside its slot. */
function SpendTooltip({ day, index, picked, types, testing, geometry }) {
  const { n, slot, viewW } = geometry;
  const lines = COST_ORDER.filter((type) => Number(day.byType?.[type] ?? 0) > 0);
  const dayTesting = testing.on ? testing.days.get(day.date) ?? null : null;
  const testLines = dayTesting ? TEST_SUITES.filter((suite) => Number(dayTesting.byType?.[suite] ?? 0) > 0) : [];
  const footer = tooltipFooter(day, dayTesting, picked, testing.on);
  const rows = 1 + lines.length + testLines.length + footer.length;
  const height = rows * LINE_H + 12;
  const footerY = (k) => 18 + (1 + lines.length + testLines.length + k) * LINE_H;
  const left = index > n * 0.6;
  const rawX = left ? LEFT + index * slot - TOOLTIP_W - 4 : LEFT + (index + 1) * slot + 4;
  const tx = Math.max(LEFT, Math.min(rawX, viewW - TOOLTIP_W - 2));
  const ty = Math.max(TOP, Math.min(TOP + 20, HEIGHT - BOTTOM - height));
  return (
    <g transform={`translate(${tx} ${ty})`} pointerEvents="none" data-testid="runs-cost-tooltip">
      <rect width={TOOLTIP_W} height={height} rx="6" className="fill-bg stroke-line" />
      <text x="10" y="18" fontSize="11" className="fill-ink font-semibold">{formatDay(day.date)}</text>
      {lines.map((type, i) => (
        <g key={type} transform={`translate(10 ${18 + (i + 1) * LINE_H})`}>
          <rect y="-8" width="8" height="8" rx="1" className={typeStyle(type).fill} />
          <text x="14" fontSize="11" className="fill-ink-2">{costTypeLabel(type, types)}</text>
          <text x={TOOLTIP_W - 20} fontSize="11" textAnchor="end" className="fill-ink tabular-nums">{formatGbp(day.byType[type])}</text>
        </g>
      ))}
      {testLines.map((suite, i) => (
        <g key={suite} transform={`translate(10 ${18 + (lines.length + i + 1) * LINE_H})`} data-testid={`runs-cost-tooltip-${suite.toLowerCase()}`}>
          <rect y="-8" width="8" height="8" rx="1" fill={`url(#${testing.patternId}-${suite.toLowerCase()})`} className={TEST_STROKE[suite]} strokeWidth="1" />
          <text x="14" fontSize="11" className="fill-ink-2">{testing.label(suite)}</text>
          <text x={TOOLTIP_W - 20} fontSize="11" textAnchor="end" className="fill-ink tabular-nums">{formatGbp(dayTesting.byType[suite])}</text>
        </g>
      ))}
      {footer.map((line, k) => (
        <g key={line.key}>
          <text x="10" y={footerY(k)} fontSize="11" className={line.strong ? 'fill-ink font-semibold' : 'fill-ink-2'}>{line.label}</text>
          <text
            x={TOOLTIP_W - 20}
            y={footerY(k)}
            fontSize="11"
            textAnchor="end"
            className={`fill-ink tabular-nums ${line.strong ? 'font-semibold' : ''}`}
            data-testid={line.testId}
          >
            {line.value}
          </text>
        </g>
      ))}
    </g>
  );
}

SpendTooltip.propTypes = {
  day: PropTypes.object.isRequired,
  index: PropTypes.number.isRequired,
  picked: PropTypes.arrayOf(PropTypes.string).isRequired,
  types: PropTypes.array.isRequired,
  testing: PropTypes.object.isRequired,
  geometry: PropTypes.object.isRequired,
};

/**
 * The drawing itself. It owns the hovered day and the roving tab stop, and paints in this order: hatch patterns, grid,
 * bars, the 7-day average, the hit targets, the date labels and last the tooltip, so nothing covers it.
 */
function SpendSvg({ days, average, picked, types, testing, geometry, label, onOpenDay }) {
  const [hover, setHover] = useState(null);
  const { containerRef, slotProps } = useRovingSlots(days.length);
  const { viewW, slot, n, y } = geometry;
  const now = new Date();
  const dates = days.map((day) => formatDayMonth(day.date, now));
  // Every label gets room of its own: where the slots are narrow, fewer than the usual number are written.
  const labelW = Math.max(0, ...dates.map((date) => date.length)) * CHAR_W + LABEL_GAP;
  const everyNth = Math.max(Math.ceil(n / X_LABELS), Math.ceil(labelW / slot));
  // The index is kept across a change of period, so it can be past the end of the days now drawn.
  const hovered = hover != null ? days[hover] : null;
  return (
    <svg
      ref={containerRef}
      viewBox={`0 0 ${viewW} ${HEIGHT}`}
      className="h-auto w-full"
      role="group"
      aria-label={label}
      data-testid="runs-cost-svg"
    >
      {testing.on && (
        <defs>
          {TEST_SUITES.map((suite) => (
            <HatchPattern key={suite} id={`${testing.patternId}-${suite.toLowerCase()}`} tint={TEST_TINT[suite]} stripe={TEST_FILL[suite]} />
          ))}
        </defs>
      )}
      <SpendGrid geometry={geometry} />
      <SpendBars days={days} picked={picked} testing={testing} geometry={geometry} />
      <polyline
        fill="none"
        strokeWidth="1.5"
        className="stroke-ink"
        points={average.map((v, i) => `${LEFT + i * slot + slot / 2},${y(v)}`).join(' ')}
        pointerEvents="none"
        data-testid="runs-cost-average"
      />
      <DayHitTargets days={days} testing={testing} geometry={geometry} slotProps={slotProps} onHover={setHover} onOpenDay={onOpenDay} />
      {days.map((day, i) => ((n - 1 - i) % everyNth === 0 ? (
        <text key={day.date} x={LEFT + i * slot + slot / 2} y={HEIGHT - 6} fontSize="10" textAnchor="middle" className="fill-ink-3 tabular-nums">
          {dates[i]}
        </text>
      ) : null))}
      {hovered && (
        <SpendTooltip day={hovered} index={hover} picked={picked} types={types} testing={testing} geometry={geometry} />
      )}
    </svg>
  );
}

SpendSvg.propTypes = {
  days: PropTypes.array.isRequired,
  average: PropTypes.arrayOf(PropTypes.number).isRequired,
  picked: PropTypes.arrayOf(PropTypes.string).isRequired,
  types: PropTypes.array.isRequired,
  testing: PropTypes.object.isRequired,
  geometry: PropTypes.object.isRequired,
  label: PropTypes.string.isRequired,
  onOpenDay: PropTypes.func.isRequired,
};

/** The card's title line and the period buttons. */
function SpendHeader({ range, short, onRangeChange }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h3 className="text-ctl font-semibold text-ink">Daily spend by type</h3>
      <span className="tabular-nums text-meta text-ink-2">
        through yesterday {'·'} line is the 7-day average {'·'} click a day to open it
      </span>
      <span className="ml-auto">
        <Segmented
          label="Period"
          options={rangeOptions(short)}
          value={String(range)}
          onChange={(value) => onRangeChange(value === 'all' ? 'all' : Number(value))}
          testId="runs-cost-range"
          tightOnPhone
        />
      </span>
    </div>
  );
}

SpendHeader.propTypes = {
  range: PropTypes.oneOfType([PropTypes.number, PropTypes.oneOf(['all'])]).isRequired,
  short: PropTypes.bool.isRequired,
  onRangeChange: PropTypes.func.isRequired,
};

/** The legend chips: they pick any number of app types, and the CI tests chip shows or hides the testing layer. */
function SpendLegend({ types, selected, onSelect, hasTesting, showTesting, onShowTestingChange }) {
  const picked = costSelection(selected);
  return (
    <ChipRow testId="runs-cost-legend">
      <ChipGroup label="Show types" wrap>
        <Chip label="All app types" nowrap on={picked.length === 0} onClick={() => onSelect(null)} testId="runs-cost-iso-all" />
        {COST_ORDER.map((type) => (
          <Chip
            key={type}
            nowrap
            label={costTypeLabel(type, types)}
            swatchClass={typeStyle(type).swatch}
            on={picked.includes(type)}
            onClick={() => onSelect(toggleType(selected, type))}
            testId={`runs-cost-iso-${type.toLowerCase()}`}
          />
        ))}
      </ChipGroup>
      {hasTesting && (
        <>
          <ChipDivider testId="runs-cost-testing-divider" />
          <ChipGroup label="CI tests">
            <Chip
              label="CI tests"
              nowrap
              swatchClass={TEST_SWATCH.SKY}
              on={showTesting}
              onClick={() => onShowTestingChange(!showTesting)}
              testId="runs-cost-iso-testing"
            />
          </ChipGroup>
        </>
      )}
    </ChipRow>
  );
}

SpendLegend.propTypes = {
  types: PropTypes.array.isRequired,
  selected: PropTypes.string,
  onSelect: PropTypes.func.isRequired,
  hasTesting: PropTypes.bool.isRequired,
  showTesting: PropTypes.bool.isRequired,
  onShowTestingChange: PropTypes.func.isRequired,
};

/**
 * Everything under the card's header once the period has been answered: the legend chips, the picked types' total and
 * the drawing. Its props are {@link DailySpendChart}'s.
 */
function SpendBody({
  data, selected, onSelect, range, onOpenDay, showTesting, onShowTestingChange,
}) {
  const patternId = useId().replace(/:/g, '');
  const testing = testingOf(data);
  // The testing layer is drawn only while it is asked for and there is something to draw; it never follows the
  // picked app types (those live in the address) and is always full strength, on top of the day's whole app stack.
  const withTesting = testing != null && showTesting;
  const testingDays = useMemo(() => testingDayMap(data), [data]);
  const suiteLabel = (suite) => testing?.types.find((t) => t.suite === suite)?.label ?? TEST_LABEL[suite];
  const [widthRef, measured] = useMeasuredWidth();
  const allTime = data.allTime === true;
  const since = allTime ? sinceLabel(data.firstDay) : null;
  const picked = costSelection(selected);
  const { shown, average } = chartSeries(data, picked);
  const summary = selectionSummary(data, picked);
  const geometry = plotGeometry(measured, shown, testingDays, withTesting);
  const chartName = allTime ? `Daily spend by type since ${since}` : `Daily spend by type over the last ${range} days`;

  return (
    <>
      <div className="mt-3">
        <SpendLegend
          types={data.types}
          selected={selected}
          onSelect={onSelect}
          hasTesting={testing != null}
          showTesting={showTesting}
          onShowTestingChange={onShowTestingChange}
        />
        {summary && (
          <p className="mt-2 text-row text-ink-2" aria-live="polite" data-testid="runs-cost-selection-total">
            {summary.labels.join(' + ')}: <span className="tabular-nums text-ink">{formatGbp(summary.gbp)}</span>
            {allTime ? ` since ${since}` : ` over the last ${range} days`}{summary.costComplete ? '' : ' so far'}
          </p>
        )}
      </div>
      <div ref={widthRef} className="mt-3" data-testid="runs-cost-chart">
        <SpendSvg
          days={shown}
          average={average}
          picked={picked}
          types={data.types}
          testing={{ on: withTesting, days: testingDays, label: suiteLabel, patternId }}
          geometry={geometry}
          label={`${chartName}${withTesting ? ', including CI tests' : ''}`}
          onOpenDay={onOpenDay}
        />
        {geometry.empty && (
          <p className="mt-1 text-row text-ink-2" data-testid="runs-cost-empty">
            {allTime ? `No spend since ${since}.` : `No spend in the last ${range} days.`}
          </p>
        )}
        {testing && (
          <p className="mt-1 tabular-nums text-meta text-ink-3" data-testid="runs-cost-testing-note">
            Hatched = CI tests, counted separately from the app. Off by default.
          </p>
        )}
      </div>
    </>
  );
}

SpendBody.propTypes = {
  data: PropTypes.object.isRequired,
  selected: PropTypes.string,
  onSelect: PropTypes.func.isRequired,
  range: PropTypes.oneOfType([PropTypes.number, PropTypes.oneOf(['all'])]).isRequired,
  onOpenDay: PropTypes.func.isRequired,
  showTesting: PropTypes.bool.isRequired,
  onShowTestingChange: PropTypes.func.isRequired,
};

/**
 * The Cost view's "Daily spend by type" card (the handoff's Daily spend chart): a hand-rolled SVG of one stacked bar
 * per full UK day (today is left out: it is incomplete), in the handoff's stack order, with a 7-day average line, the
 * legend chips that pick any number of types (the others drop to 12%, the line follows the picked types' sum, and a
 * line under the chips totals them), a hover and focus tooltip with each type's pounds, the picked types' subtotal
 * (when two or more are picked) and the total, and a click or Enter on a day that opens that day in the Day view. Tooltips live inside the SVG (no positioned overlay, no inline style).
 *
 * <p>The bars, their order and every figure are served; the 7-day average is the licensed derivation in
 * {@code utils/runsTiming.js}.
 *
 * <p>The card and its period buttons stay while a period is loading (so the button pressed keeps focus); only what is
 * under them waits.
 *
 * @param {object} props
 * @param {object|null} props.data the served {@code RunCostResponse}, or null while the period has no answer
 * @param {boolean} [props.loading] true while that answer is on its way: a skeleton stands under the header
 * @param {string|null} props.selected the picked types as a comma-separated list, or null for all
 * @param {(types: string|null) => void} props.onSelect picks types (the new list; null clears)
 * @param {number|'all'} props.range the period in days (7, 14, 30, 60 or 90), or {@code 'all'}
 * @param {(days: number|'all') => void} props.onRangeChange picks a period
 * @param {(date: string) => void} props.onOpenDay opens a day in the Day view
 */
export default function DailySpendChart({
  data, loading = false, selected, onSelect, range, onRangeChange, onOpenDay, showTesting = false,
  onShowTestingChange = () => {},
}) {
  const isMobile = useIsMobile();

  return (
    <section className={CARD} data-testid="runs-cost-chart-card">
      <SpendHeader range={range} short={isMobile} onRangeChange={onRangeChange} />
      {data && (
        <SpendBody
          data={data}
          selected={selected}
          onSelect={onSelect}
          range={range}
          onOpenDay={onOpenDay}
          showTesting={showTesting}
          onShowTestingChange={onShowTestingChange}
        />
      )}
      {!data && loading && <SkeletonBlock className="mt-3 h-[240px]" />}
    </section>
  );
}

DailySpendChart.propTypes = {
  data: PropTypes.shape({
    days: PropTypes.array.isRequired,
    types: PropTypes.array.isRequired,
    rangeDays: PropTypes.number.isRequired,
    firstDay: PropTypes.string,
    allTime: PropTypes.bool,
    testing: PropTypes.object,
  }),
  loading: PropTypes.bool,
  selected: PropTypes.string,
  onSelect: PropTypes.func.isRequired,
  range: PropTypes.oneOfType([PropTypes.number, PropTypes.oneOf(['all'])]).isRequired,
  onRangeChange: PropTypes.func.isRequired,
  onOpenDay: PropTypes.func.isRequired,
  showTesting: PropTypes.bool,
  onShowTestingChange: PropTypes.func,
};
