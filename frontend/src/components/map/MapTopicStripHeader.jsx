import React from 'react';
import PropTypes from 'prop-types';
import GuideLink from '../guide/GuideLink.jsx';
import Chevron from '../shared/Chevron.jsx';
import { topicDays } from '../../utils/mapTopicDays.js';

/** The accessible name of a day group's button: the current day's lead does not say the visible day label. */
function dayAriaLabel(d) {
  return d.current ? `${d.label}, ${d.tooltip.lead}` : d.tooltip.lead;
}

/** A day group's body: its label, its topic dots (or the empty dot) and its tooltip when it has one. */
export function DayBody({ d }) {
  return (
    <>
      <span aria-hidden="true">{d.label}</span>
      <span className="wf-tl-dots" aria-hidden="true">
        {d.dots.length === 0
          ? <i className="wf-tl-dot wf-tl-dot-empty" data-testid={`wf-topic-day-empty-${d.index}`} />
          : d.dots.map((dot) => (
            <i
              key={dot.type}
              className="wf-tl-dot"
              data-state={dot.state}
              data-testid={`wf-topic-dot-${d.index}-${dot.type}`}
              style={{ '--wf-tc': dot.colour }}
            />
          ))}
      </span>
      {d.tooltip && (
        <span className="wf-tl-tip" aria-hidden="true" data-testid={`wf-topic-day-tip-${d.index}`}>
          {d.tooltip.lead}
          {d.tooltip.rest && <span>{d.tooltip.rest}</span>}
        </span>
      )}
    </>
  );
}

DayBody.propTypes = { d: PropTypes.object.isRequired };

/** One collapsed-row day group: a button when it has a window to open, else a plain span with a spoken reason. */
export function DayGroup({ d, onPressDay }) {
  const common = {
    className: 'wf-tl-day',
    'data-current': d.current ? 'true' : undefined,
    'data-edge': d.index === 0 ? 'left' : undefined,
    'data-testid': `wf-topic-day-${d.index}`,
  };
  if (d.tooltip) {
    return (
      <button
        type="button"
        {...common}
        // The current day's lead ("On this window · ...") does not say the visible day label, so
        // lead with it (WCAG 2.5.3); other days' leads already name their day ("Show Sat ...").
        aria-label={dayAriaLabel(d)}
        aria-current={d.current ? 'true' : undefined}
        aria-disabled={d.current ? 'true' : undefined}
        onClick={() => onPressDay(d)}
      >
        <DayBody d={d} />
      </button>
    );
  }
  return (
    <span {...common}>
      <DayBody d={d} />
      <span className="sr-only">{`${d.dow}: ${d.topicCount > 0 ? 'no window to open' : 'no hot topics'}`}</span>
    </span>
  );
}

DayGroup.propTypes = {
  d: PropTypes.object.isRequired,
  onPressDay: PropTypes.func.isRequired,
};

/** The sheet variant's header: the guide door sits BESIDE the header button, never inside it (a button cannot nest in one). */
export function SheetHeader({
  open, headerRef, gridId, describedBy, onToggle,
}) {
  return (
    <div className="wf-tl-head-row">
      <button
        ref={headerRef}
        type="button"
        className="wf-tl-head"
        aria-expanded={open}
        aria-controls={open ? gridId : undefined}
        aria-describedby={describedBy}
        data-testid="wf-topic-strip-toggle"
        onClick={onToggle}
      >
        <span>Hot topics · next four days</span>
        <Chevron open={open} docked="bottom" className="wf-tl-cv" />
      </button>
      <GuideLink section="mapHotTopics" label="How the hot topics panel works" />
    </div>
  );
}

SheetHeader.propTypes = {
  open: PropTypes.bool,
  headerRef: PropTypes.object.isRequired,
  gridId: PropTypes.string.isRequired,
  describedBy: PropTypes.string,
  onToggle: PropTypes.func.isRequired,
};

/** The collapsed row's body: the day groups, or {@code none ahead} when the grid has no topic row. */
export function CollapsedDays({ grid, onPressDay }) {
  if (grid.rows.length === 0) {
    return <span className="wf-tl-none" data-testid="wf-topic-strip-none">none ahead</span>;
  }
  return (
    <span className="wf-tl-days" data-testid="wf-topic-strip-days">
      {topicDays(grid).map((d) => <DayGroup key={d.date} d={d} onPressDay={onPressDay} />)}
    </span>
  );
}

CollapsedDays.propTypes = {
  grid: PropTypes.object.isRequired,
  onPressDay: PropTypes.func.isRequired,
};

/**
 * The panel's header row (collapse-and-topic-pips-plan.md §1): a div, because the day groups are
 * buttons and cannot nest in one. The whole row is a mouse target for the toggle; the toggle button
 * is the keyboard and screen-reader control.
 */
export function PanelHeader({
  open, headerRef, gridId, describedBy, grid, onToggle, onPressDay,
}) {
  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div
      className="wf-tl-collapsed"
      data-testid="wf-topic-strip-head"
      onClick={(e) => {
        if (!e.target.closest('button')) onToggle();
      }}
    >
      <span className="wf-tide-strip-kicker">{open ? 'Hot topics · next four days' : 'Hot topics'}</span>
      <GuideLink section="mapHotTopics" label="How the hot topics panel works" />
      {!open && <CollapsedDays grid={grid} onPressDay={onPressDay} />}
      <button
        ref={headerRef}
        type="button"
        className="wf-tide-strip-toggle"
        aria-expanded={open}
        aria-controls={open ? gridId : undefined}
        aria-describedby={describedBy}
        aria-label="Hot topics"
        data-testid="wf-topic-strip-toggle"
        onClick={onToggle}
      >
        <Chevron open={open} docked="bottom" />
      </button>
    </div>
  );
}

/** The strip's header: the sheet's single button, or the panel's row (with the day groups while collapsed). */
export function StripHeader({
  inSheet, grid, open, headerRef, gridId, describedBy, onToggle, onPressDay,
}) {
  if (inSheet) {
    return (
      <SheetHeader
        open={open}
        headerRef={headerRef}
        gridId={gridId}
        describedBy={describedBy}
        onToggle={onToggle}
      />
    );
  }
  return (
    <PanelHeader
      open={open}
      headerRef={headerRef}
      gridId={gridId}
      describedBy={describedBy}
      grid={grid}
      onToggle={onToggle}
      onPressDay={onPressDay}
    />
  );
}

StripHeader.propTypes = {
  inSheet: PropTypes.bool.isRequired,
  grid: PropTypes.object.isRequired,
  open: PropTypes.bool,
  headerRef: PropTypes.object.isRequired,
  gridId: PropTypes.string.isRequired,
  describedBy: PropTypes.string,
  onToggle: PropTypes.func.isRequired,
  onPressDay: PropTypes.func.isRequired,
};

PanelHeader.propTypes = {
  open: PropTypes.bool,
  headerRef: PropTypes.object.isRequired,
  gridId: PropTypes.string.isRequired,
  describedBy: PropTypes.string,
  grid: PropTypes.object.isRequired,
  onToggle: PropTypes.func.isRequired,
  onPressDay: PropTypes.func.isRequired,
};
