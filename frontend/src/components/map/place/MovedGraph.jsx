import { useLayoutEffect, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { graphLayout } from '../../../utils/movedGraph.js';

/** The text size the graph is drawn for; the measured size over it is the scale. */
const BASE_TEXT_PX = 11;

/** The plot's width and text scale, re-read when its box changes (jsdom has neither, so the defaults stand). */
function useMeasured() {
  const ref = useRef(null);
  const [size, setSize] = useState({ width: 320, scale: 1 });
  useLayoutEffect(() => {
    const node = ref.current;
    const read = () => {
      const width = node.clientWidth || 320;
      const px = Number.parseFloat(window.getComputedStyle(node).fontSize) || BASE_TEXT_PX;
      setSize((was) => (was.width === width && was.scale === px / BASE_TEXT_PX
        ? was : { width, scale: px / BASE_TEXT_PX }));
    };
    read();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(read);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return { ref, ...size };
}

/** One point: a dot for a rating, a ring for not rated, a dash for stood down. */
function Point({ dot }) {
  if (dot.state === 'NOT_RATED') {
    return <circle className="wf-moved-ring" cx={dot.x} cy={dot.y} r={dot.r - 1} data-testid="moved-point" data-state="not-rated" />;
  }
  if (dot.state === 'STOOD_DOWN') {
    return (
      <line className="wf-moved-dash" x1={dot.x - dot.r} x2={dot.x + dot.r} y1={dot.y} y2={dot.y} data-testid="moved-point" data-state="stood-down" />
    );
  }
  return (
    <circle className={dot.now ? 'wf-moved-now' : 'wf-moved-dot'} cx={dot.x} cy={dot.y} r={dot.r} data-testid="moved-point" data-state="rated" />
  );
}

Point.propTypes = { dot: PropTypes.object.isRequired };

/** The dotted line at a past window's event, its name, and the reader's ◆. */
function EventMarks({ layout, kind, mine, scale }) {
  if (layout.eventX == null) return null;
  const x = layout.eventX;
  const size = 5 * scale;
  return (
    <>
      <line className="wf-moved-event" x1={x} x2={x} y1={layout.top - 4 * scale} y2={layout.bottom} />
      <text className="wf-moved-mark" x={x + 4 * scale} y={layout.top - 8 * scale}>{kind}</text>
      {layout.mine && (
        <>
          <path
            className="wf-moved-mine"
            d={`M ${x} ${layout.mine.y - size} l ${size} ${size} l ${-size} ${size} l ${-size} ${-size} Z`}
            data-testid="moved-mine"
          />
          <text className="wf-moved-mark" x={x + 7 * scale} y={layout.mine.y + 4 * scale}>{`you ${mine}★`}</text>
        </>
      )}
    </>
  );
}

EventMarks.propTypes = {
  layout: PropTypes.object.isRequired,
  kind: PropTypes.string.isRequired,
  mine: PropTypes.number,
  scale: PropTypes.number.isRequired,
};

/** The key, only for the gap marks that are on the graph. */
function Key({ states }) {
  const ring = states.includes('NOT_RATED');
  const dash = states.includes('STOOD_DOWN');
  if (!ring && !dash) return null;
  return (
    <p className="wf-moved-key" data-testid="moved-key">
      {ring && <span>○ not rated</span>}
      {dash && <span>– stood down</span>}
    </p>
  );
}

Key.propTypes = { states: PropTypes.arrayOf(PropTypes.string).isRequired };

/**
 * The rating at each forecast, as plain SVG: no colour carries meaning, no hover, no animation. Its accessible name says
 * every point in words.
 *
 * @param {object} props
 * @param {Array<object>} props.points oldest first, two or more
 * @param {string} props.name the accessible name
 * @param {'sunrise'|'sunset'} props.kind
 * @param {boolean} [props.past] the window has passed: no "now"
 * @param {?string} [props.eventAt] the event instant of a past window
 * @param {?number} [props.mine] the reader's rating of a past window
 * @param {boolean} [props.compact] the plan page's small form, without row or day labels
 */
export default function MovedGraph({
  points, name, kind, past = false, eventAt = null, mine = null, compact = false,
}) {
  const { ref, width, scale } = useMeasured();
  const layout = graphLayout({
    points, width, scale, past, eventAt, mine, compact,
  });
  return (
    <div className="wf-moved-graph" ref={ref}>
      <svg width="100%" height={layout.height} viewBox={`0 0 ${width} ${layout.height}`} role="img" aria-label={name}>
        {layout.rows.map(({ stars, y }) => (
          <g key={stars}>
            <line className="wf-moved-row" x1={layout.left - 6 * scale} x2={width} y1={y} y2={y} />
            {!compact && <text className="wf-moved-label" x={0} y={y + 4 * scale}>{`${stars}★`}</text>}
          </g>
        ))}
        {layout.days.map((d) => (
          <line key={d.x} className="wf-moved-day" x1={d.x} x2={d.x} y1={layout.rows[0].y} y2={layout.bottom} />
        ))}
        {!compact && layout.dayLabels.map((d) => (
          <text key={d.x} className="wf-moved-label" x={d.x} y={layout.labelY} textAnchor="middle">{d.label}</text>
        ))}
        {layout.steps.map((d) => <path key={d} className="wf-moved-step" d={d} />)}
        <EventMarks layout={layout} kind={kind} mine={mine} scale={scale} />
        {layout.dots.map((dot, i) => <Point key={points[i].at} dot={dot} />)}
        {layout.dots.filter((dot) => dot.now).map((dot) => (
          <text key="now" className="wf-moved-nowword" x={dot.x + 10 * scale} y={dot.y + 4 * scale}>now</text>
        ))}
      </svg>
      <Key states={points.map((p) => p.state)} />
    </div>
  );
}

MovedGraph.propTypes = {
  points: PropTypes.arrayOf(PropTypes.shape({
    at: PropTypes.string.isRequired, state: PropTypes.string.isRequired, stars: PropTypes.number,
  })).isRequired,
  name: PropTypes.string.isRequired,
  kind: PropTypes.oneOf(['sunrise', 'sunset']).isRequired,
  past: PropTypes.bool,
  eventAt: PropTypes.string,
  mine: PropTypes.number,
  compact: PropTypes.bool,
};
