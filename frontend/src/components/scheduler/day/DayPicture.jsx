import { useId, useRef } from 'react';
import PropTypes from 'prop-types';
import useElementWidth from '../../../hooks/useElementWidth.js';
import { useIsMobile } from '../../../hooks/useIsMobile.js';
import { ZOOM_DAY } from '../../../utils/schedulerDay.js';
import { LABEL_TIP_X, MIN_PLOT_WIDTH, pictureLayout, pictureTips } from '../../../utils/schedulerDayPicture.js';
import DayPlot from './DayPlot.jsx';
import DayRowLabels from './DayRowLabels.jsx';
import DayTooltip, { useDayTooltip } from './DayTooltip.jsx';

export { BOTTOM_PAD, DIVIDER_HEIGHT, MIN_PLOT_WIDTH, TOP_PAD } from '../../../utils/schedulerDayPicture.js';

/**
 * The Day's jobs picture (scheduler-redesign-plan.md D12): a label column of one button per job beside an SVG of the
 * UK civil day (00:00 to 24:00, 23 or 25 hours on a clock-change day, with 3-hourly gridlines) or of the 02:00 to
 * 05:00 close-up (every 30 minutes), the night shaded from the served sunrise and sunset, dashed Sunrise and Sunset
 * lines, and a Now line on today.
 *
 * <p>Scheduled jobs come first. Each fire is a bar (or a diamond below 6px, or a tick when it would touch a neighbour)
 * in the job's colour, then a status dot and the time; future fires have a 30% fill and a full outline, a missed fire
 * is an outline only, a running fire on today is a bar growing to Now, and a Claude job carries a gold £. A paused
 * job's would-be fires are dashed outline diamonds with their time ({@code row.wouldBe}); with none it says "Paused".
 * A forecast cycle's watchdog window is a faint band with a red deadline line.
 *
 * <p>Under a "Repeating through the day" divider each repeating job has a row: ticks at its served slots (past ones in
 * the repeating ink, future ones faint) or, when there are none to list or they would sit closer than 3px, a band with
 * "every 5 min"; failed and partial runs are coral and amber ticks over it. Dependency arrows run between the rows the
 * catalogue links; a selected job's turn gold and the rows unrelated to it dim to 25%.
 *
 * <p>Hovering a mark, or focusing or hovering a row label, shows a tooltip (an HTML layer, never inside the SVG). The
 * SVG is sized from its container with a {@code ResizeObserver} (never below {@link MIN_PLOT_WIDTH}). Rows are 24px, or
 * 44px on a phone, where the picture sits in a horizontal scroller (about 720px wide) with the label column sticky.
 * The SVG is {@code aria-hidden}; the label buttons carry the information. In the close-up, fires outside the window
 * are not drawn and the night shading, lines and arrows are clipped to it.
 *
 * @param {object} props
 * @param {object} props.day the served day
 * @param {Array<object>} props.rows the scheduled rows from {@code buildRows}
 * @param {Array<object>} [props.repeatingRows] the repeating rows from {@code buildRepeatingRows}
 * @param {Array<{kind: string, from: string, to: string}>} [props.links] the catalogue's declared links between rows
 * @param {boolean} [props.showArrows] whether the dependency arrows are drawn
 * @param {string|null} [props.selectedKey] the job whose panel is open
 * @param {string} [props.zoom] {@code day} (the whole day) or {@code closeup}
 * @param {number} props.nowMs the clock, epoch ms, for the Now line
 * @param {(jobKey: string, opener: HTMLElement|null) => void} props.onSelect opens a job's panel
 * @param {(geometry: {xOf: (ms: number) => number, width: number, height: number, rowHeight: number,
 *   rowCenters: Object<string, number>}) => import('react').ReactNode} [props.renderOverlay] extra SVG above the marks
 */
export default function DayPicture({
  day, rows, repeatingRows = [], links = [], showArrows = true, selectedKey = null, zoom = ZOOM_DAY, nowMs, onSelect,
  renderOverlay = undefined,
}) {
  const isMobile = useIsMobile();
  const plotRef = useRef(null);
  const width = useElementWidth(plotRef, MIN_PLOT_WIDTH);
  const scrollerRef = useRef(null);
  const tooltip = useDayTooltip(selectedKey, zoom, day);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const layout = pictureLayout({
    day, rows, repeatingRows, links, selectedKey, zoom, nowMs, isMobile, width,
  });
  if (!layout) return null;

  // Every tooltip this render can show is built here, before any child draws, so the open one is always in the list.
  const tips = pictureTips(layout, day.isToday === true);
  // A row label's tooltip sits at the left edge of the part of the plot that is visible: the sticky label column covers
  // the first scrolled-off pixels, so on a phone that is the scroller's scrollLeft, not 0.
  const showAtLabel = (id) => {
    const scroller = scrollerRef.current;
    const x = (scroller?.scrollLeft ?? 0) + LABEL_TIP_X;
    // On a phone the scroller cuts the plot off on the right: say where, in the plot's own px, and how wide it shows.
    const span = isMobile ? scroller?.clientWidth : 0;
    const clip = span
      ? { edge: scroller.getBoundingClientRect().right - plotRef.current.getBoundingClientRect().left, span }
      : null;
    tooltip.show(id, x, clip);
  };
  const labelHandlers = (id) => ({
    onFocus: () => showAtLabel(id),
    onBlur: () => tooltip.hide(id),
    onMouseEnter: () => showAtLabel(id),
    onMouseLeave: () => tooltip.hide(id),
  });
  const markHandlers = (id) => ({ onMouseEnter: () => tooltip.show(id), onMouseLeave: () => tooltip.hide(id) });
  // A click on a mark opens the panel: the tooltip over it has done its job.
  const selectFromMark = (jobKey, opener) => {
    tooltip.hide();
    onSelect(jobKey, opener);
  };
  const open = tooltip.id == null ? undefined : tips.get(tooltip.id);

  return (
    <div
      ref={scrollerRef}
      className={`overflow-x-auto ${isMobile ? 'rounded-lg border border-line' : ''}`}
      data-testid="scheduler-day-scroller"
    >
      <div className={`flex ${isMobile ? 'min-w-[720px]' : ''}`} data-testid="scheduler-day-picture" data-zoom={zoom}>
        <DayRowLabels
          rows={layout.drawnRows}
          repeatingRows={repeatingRows}
          isMobile={isMobile}
          selectedKey={selectedKey}
          dimmed={layout.dimmed}
          openTipId={tooltip.id}
          onSelect={onSelect}
          tipHandlers={labelHandlers}
        />
        <div ref={plotRef} className="relative min-w-0 flex-1">
          <DayPlot
            day={day}
            layout={layout}
            links={links}
            showArrows={showArrows}
            selectedKey={selectedKey}
            uid={uid}
            onSelect={selectFromMark}
            tipHandlers={markHandlers}
            renderOverlay={renderOverlay}
          />
          {open && (
            <DayTooltip
              tip={{ id: tooltip.id, x: tooltip.anchorX ?? open.x, y: open.y, content: open.content }}
              width={width}
              height={layout.height}
              compact={isMobile}
              clip={tooltip.clip}
            />
          )}
        </div>
      </div>
    </div>
  );
}

DayPicture.propTypes = {
  day: PropTypes.object.isRequired,
  rows: PropTypes.arrayOf(PropTypes.object).isRequired,
  repeatingRows: PropTypes.arrayOf(PropTypes.object),
  links: PropTypes.arrayOf(PropTypes.shape({ kind: PropTypes.string, from: PropTypes.string, to: PropTypes.string })),
  showArrows: PropTypes.bool,
  selectedKey: PropTypes.string,
  zoom: PropTypes.oneOf(['day', 'closeup']),
  nowMs: PropTypes.number.isRequired,
  onSelect: PropTypes.func.isRequired,
  renderOverlay: PropTypes.func,
};
