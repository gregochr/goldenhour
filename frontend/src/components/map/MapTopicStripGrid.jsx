import React from 'react';
import PropTypes from 'prop-types';
import BoltIcon from './BoltIcon.jsx';
import {
  arrowArea, barArea, barLight, barView, deadBarName, detailArea, dayHeadArea, hwArea, labelArea,
  hwTicksFor, labelView, lockedBarName, markArea, needsCustomRows, openBarName, pastArea, pastColumns,
  shadeArea, shadeSpan, tideAlignAttr, tideGapText, tideHeightText, tideKindText, tideMidKindText,
  tideSunText, trackRowsFor,
} from './mapTopicStripModel.js';
import { currentDayIndex } from '../../utils/mapTopicDays.js';

/** The "you are here" shade: one column for a window, the whole day for the daylight High-water row. */
export function ShadeLayer({ shade, rowCount }) {
  return (
    <div
      className="wf-tl-now"
      aria-hidden="true"
      data-testid="wf-topic-strip-now"
      data-whole-day={shade.end > shade.start ? 'true' : undefined}
      style={{ gridArea: shadeArea(shade, rowCount) }}
    />
  );
}

ShadeLayer.propTypes = {
  shade: PropTypes.shape({ start: PropTypes.number, end: PropTypes.number }).isRequired,
  rowCount: PropTypes.number.isRequired,
};

/** The past columns of today: drawn, never pressable. */
export function PastLayers({ grid, rowCount }) {
  return pastColumns(grid).map((col) => (
    <div
      key={`past-${col.index}`}
      className="wf-tl-past"
      aria-hidden="true"
      data-testid={`wf-topic-strip-past-${col.index}`}
      style={{ gridArea: pastArea(col.index, rowCount) }}
    />
  ));
}

PastLayers.propTypes = {
  grid: PropTypes.object.isRequired,
  rowCount: PropTypes.number.isRequired,
};

/** The two header rows: a head per day, then a sunrise or sunset arrow per column. */
export function GridHeads({ grid, currentDay }) {
  return (
    <>
      {grid.days.map((day, i) => (
        <div
          key={day.date}
          className="wf-tl-d"
          aria-hidden="true"
          data-testid={`wf-topic-strip-day-${day.date}`}
          data-today={day.today ? 'true' : undefined}
          data-current-day={i === currentDay ? 'true' : undefined}
          style={{ gridArea: dayHeadArea(i) }}
        >
          <i>{day.dow.slice(0, 3)}</i>
          <b>{day.dayNum}</b>
        </div>
      ))}
      {grid.columns.map((col) => (
        <div
          key={`x-${col.index}`}
          className="wf-tl-x"
          aria-hidden="true"
          style={{ gridArea: arrowArea(col.index) }}
        >
          {col.eventType === 'SUNRISE' ? '↑' : '↓'}
        </div>
      ))}
    </>
  );
}

GridHeads.propTypes = {
  grid: PropTypes.object.isRequired,
  currentDay: PropTypes.number.isRequired,
};

/** One topic row's label button: its glyph and name, or its name over the tide run's peak sub-line. */
export function TopicLabel({
  topicRow, view, gridRow, door, onPressLabel,
}) {
  const {
    rowLocked, isSelected, onHere, tall, sub, subText, labelName, ariaDisabled,
  } = view;
  return (
    <button
      type="button"
      className={`wf-tl-n${tall ? ' wf-tl-tall' : ''}`}
      aria-label={labelName}
      aria-pressed={onHere && !rowLocked ? isSelected : undefined}
      aria-haspopup={rowLocked && door.popup ? 'dialog' : undefined}
      aria-expanded={rowLocked ? door.upsellOpen : undefined}
      aria-controls={rowLocked && door.upsellId ? door.upsellId : undefined}
      aria-disabled={ariaDisabled}
      data-testid={`wf-topic-strip-label-${topicRow.type}`}
      data-selected={isSelected ? 'true' : undefined}
      style={{ gridArea: labelArea(gridRow), '--wf-tc': topicRow.colour }}
      onClick={() => onPressLabel(topicRow)}
    >
      {!sub && (
        <span className="wf-tl-g" aria-hidden="true">
          {topicRow.bigSeas ? <BoltIcon /> : topicRow.glyph}
        </span>
      )}
      {sub ? (
        <span className="wf-tl-nt" aria-hidden="true">
          <span className="wf-tl-n1">
            <span className="wf-tl-g">{topicRow.glyph}</span>
            {' '}
            {topicRow.name}
          </span>
          <span className="wf-tl-sub" data-testid={`wf-topic-strip-sub-${topicRow.type}`}>{subText}</span>
        </span>
      ) : (
        <span aria-hidden="true">{topicRow.name}</span>
      )}
    </button>
  );
}

TopicLabel.propTypes = {
  topicRow: PropTypes.object.isRequired,
  view: PropTypes.object.isRequired,
  gridRow: PropTypes.number.isRequired,
  door: PropTypes.object.isRequired,
  onPressLabel: PropTypes.func.isRequired,
};

/**
 * One bar: a locked door, a dead span (no window to open) or a pressable bar. "Current" means the window
 * on screen has this topic: a bar can cover the active column yet not be on the row (a sunset-only dust
 * bar under tonight's astro night row).
 */
export function TopicBar({
  grid, topicRow, bar, view, gridRow, shade, inSheet, door, onPressBar,
}) {
  const { rowLocked, isSelected, onHere, tall } = view;
  const { covers, target, span } = barView(grid, topicRow, bar, { shade, onHere });
  const barProps = {
    className: `wf-tl-b${tall ? ' wf-tl-tall' : ''}`,
    'data-testid': `wf-topic-bar-${topicRow.type}-${bar.start}`,
    'data-current': covers ? 'true' : undefined,
    'data-selected': isSelected && covers ? 'true' : undefined,
    // The panel's current day: the bar on the selected window glows, the same day's other light dashes.
    'data-light': barLight(grid, bar, inSheet),
    style: {
      gridArea: barArea(gridRow, bar),
      '--wf-tc': topicRow.colour,
    },
  };
  if (rowLocked) {
    return (
      <button
        type="button"
        {...barProps}
        aria-label={lockedBarName(topicRow, span, door.disabled)}
        aria-haspopup={door.popup ? 'dialog' : undefined}
        aria-expanded={door.upsellOpen}
        aria-controls={door.upsellId}
        aria-disabled={door.disabled ? 'true' : undefined}
        onClick={() => onPressBar(topicRow, bar)}
      />
    );
  }
  if (!target) {
    return (
      <span {...barProps} data-interactive="false">
        <span className="sr-only">
          {deadBarName(topicRow, span)}
        </span>
      </span>
    );
  }
  return (
    <button
      type="button"
      {...barProps}
      aria-label={openBarName(grid, topicRow, span, target, isSelected)}
      aria-current={target.stay ? 'true' : undefined}
      onClick={() => onPressBar(topicRow, bar)}
    />
  );
}

TopicBar.propTypes = {
  grid: PropTypes.object.isRequired,
  topicRow: PropTypes.object.isRequired,
  bar: PropTypes.shape({ start: PropTypes.number, end: PropTypes.number }).isRequired,
  view: PropTypes.object.isRequired,
  gridRow: PropTypes.number.isRequired,
  shade: PropTypes.shape({ start: PropTypes.number, end: PropTypes.number }),
  inSheet: PropTypes.bool.isRequired,
  door: PropTypes.object.isRequired,
  onPressBar: PropTypes.func.isRequired,
};

/** The tide-at-the-light marks: one per column whose window is served HW or LW on the light, over the bar, decoration only. */
export function TideMarks({ grid, topicRow, gridRow }) {
  return (topicRow.marks ?? []).map((mark) => (
    <div
      key={`m-${topicRow.type}-${mark.column}`}
      className="wf-tl-m"
      data-align={mark.align}
      data-current={grid.currentSolar && mark.column === grid.currentColumn ? 'true' : undefined}
      data-testid={`wf-topic-strip-mark-${topicRow.type}-${mark.column}`}
      aria-hidden="true"
      style={{ gridArea: markArea(gridRow, mark.column) }}
    >
      <span>{mark.align}</span>
    </div>
  ));
}

TideMarks.propTypes = {
  grid: PropTypes.object.isRequired,
  topicRow: PropTypes.object.isRequired,
  gridRow: PropTypes.number.isRequired,
};

/**
 * The daylight High-water ticks (M3), in the Big seas row's own fragment so the tab order runs label,
 * bars, ticks. A SIBLING of the bars, never inside one (a button in a button is invalid and the tick's
 * press is not the bar's), over the row's two columns for that day. The wrapper passes pointer events
 * through; the button is the only target, at least 24px square, and its printed "HW 12:40" rides inside
 * it (label in name).
 */
export function HwTicks({ hwTicks, gridRow, onPressTick }) {
  return hwTicks.map((tick) => (
    <div
      key={`hw-${tick.date}`}
      className="wf-tl-hw"
      data-testid={`wf-topic-strip-hw-${tick.date}`}
      style={{
        gridArea: hwArea(gridRow, tick),
        '--x': `${tick.percent}%`,
      }}
    >
      <button
        type="button"
        data-testid={`wf-topic-strip-hw-tick-${tick.date}`}
        data-current={tick.current ? 'true' : undefined}
        aria-label={`HW ${tick.time}, high water ${tick.dow}`}
        aria-current={tick.current ? 'true' : undefined}
        onClick={() => onPressTick(tick)}
      >
        <span className="wf-tl-hwl" aria-hidden="true">{`HW ${tick.time}`}</span>
      </button>
    </div>
  ));
}

HwTicks.propTypes = {
  hwTicks: PropTypes.array.isRequired,
  gridRow: PropTypes.number.isRequired,
  onPressTick: PropTypes.func.isRequired,
};

/**
 * One topic row: its label, bars, tide marks and (the Big seas row only) the High-water ticks.
 * `ctx` carries the strip's per-render facts (`shade`, `hwTicks`, `inSheet`, `door`, the label context)
 * and `on` its presses.
 */
export function TopicRow({
  grid, topicRow, gridRow, ctx, on,
}) {
  const view = labelView(grid, topicRow, ctx);
  return (
    <>
      <TopicLabel
        topicRow={topicRow}
        view={view}
        gridRow={gridRow}
        door={ctx.door}
        onPressLabel={on.label}
      />
      {topicRow.bars.map((bar) => (
        <TopicBar
          key={`${topicRow.type}-${bar.start}`}
          grid={grid}
          topicRow={topicRow}
          bar={bar}
          view={view}
          gridRow={gridRow}
          shade={ctx.shade}
          inSheet={ctx.inSheet}
          door={ctx.door}
          onPressBar={on.bar}
        />
      ))}
      <TideMarks grid={grid} topicRow={topicRow} gridRow={gridRow} />
      {topicRow.bigSeas && <HwTicks hwTicks={ctx.hwTicks} gridRow={gridRow} onPressTick={on.tick} />}
    </>
  );
}

TopicRow.propTypes = {
  grid: PropTypes.object.isRequired,
  topicRow: PropTypes.object.isRequired,
  gridRow: PropTypes.number.isRequired,
  ctx: PropTypes.object.isRequired,
  on: PropTypes.object.isRequired,
};

/**
 * The open grid: the "you are here" shade, the past columns, the two header rows, one group per topic row
 * and the tide-at-the-light detail line. `selection` is the reader's (`selectedType`, `currentTypes`,
 * `lockedTopicTypes`), `door` the locked rows' door, `presses` the strip's presses.
 */
export function TopicStripGrid({
  grid, gridId, inSheet, selection, door, presses,
}) {
  const rowCount = grid.rows.length;
  const shade = shadeSpan(grid);
  // The High-water ticks sit on the Big seas row, the only row that has a day with high water on it.
  const seasRowIndex = grid.rows.findIndex((r) => r.bigSeas);
  const hwTicks = hwTicksFor(grid, seasRowIndex);
  const tideDetail = grid.tideDetail ?? null;
  const rowCtx = {
    ...selection, door, inSheet, shade, hwTicks,
  };
  return (
    <div
      className="wf-tl-grid"
      id={gridId}
      data-testid="wf-topic-strip-grid"
      style={needsCustomRows(grid, hwTicks.length)
        ? { gridTemplateRows: trackRowsFor(grid, { seasRowIndex, tickCount: hwTicks.length, inSheet }) }
        : undefined}
    >
      {shade != null && <ShadeLayer shade={shade} rowCount={rowCount} />}
      <PastLayers grid={grid} rowCount={rowCount} />
      <GridHeads grid={grid} currentDay={inSheet ? -1 : currentDayIndex(grid)} />
      {grid.rows.map((topicRow, r) => (
        <TopicRow
          key={topicRow.type}
          grid={grid}
          topicRow={topicRow}
          gridRow={r + 3}
          ctx={rowCtx}
          on={presses}
        />
      ))}
      {tideDetail && <TideDetail detail={tideDetail} rowCount={rowCount} />}
    </div>
  );
}

TopicStripGrid.propTypes = {
  grid: PropTypes.object.isRequired,
  gridId: PropTypes.string.isRequired,
  inSheet: PropTypes.bool.isRequired,
  selection: PropTypes.object.isRequired,
  door: PropTypes.object.isRequired,
  presses: PropTypes.object.isRequired,
};

/** The full-width line for the window on the map, when a tide-at-the-light row covers it. */
export function TideDetail({ detail, rowCount }) {
  return (
    <p
      className="wf-tl-det"
      data-testid="wf-topic-strip-tide-detail"
      data-align={tideAlignAttr(detail)}
      data-type={detail.type}
      style={{ gridArea: detailArea(rowCount) }}
    >
      <b>{tideSunText(detail)}</b>
      {detail.align ? (
        <>
          {' · '}
          <span className="wf-tl-k">
            {tideKindText(detail)}
          </span>
          {tideGapText(detail)}
          {tideHeightText(detail)}
        </>
      ) : (
        <>
          {' · mid tide'}
          {tideMidKindText(detail)}
          {tideGapText(detail)}
        </>
      )}
      {detail.station && <span className="wf-tl-dim">{` · ${detail.station}`}</span>}
    </p>
  );
}

TideDetail.propTypes = {
  detail: PropTypes.shape({
    type: PropTypes.string,
    sunWord: PropTypes.string,
    eventTime: PropTypes.string,
    align: PropTypes.string,
    kindWord: PropTypes.string,
    time: PropTypes.string,
    gap: PropTypes.string,
    height: PropTypes.string,
    station: PropTypes.string,
  }).isRequired,
  rowCount: PropTypes.number.isRequired,
};
