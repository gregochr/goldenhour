import PropTypes from 'prop-types';

/**
 * The tide-at-the-light line for the window on the map ("Sun 08:22 · High water 08:40, 18 min after · 4.9 m · Whitby"),
 * the one line the four-day strip's grid drew under its rows and the pull-down now holds (Fell F5e). Pro and Admin
 * only: {@code fourDayGrid} builds {@code tideDetail} only when the tide marks are on, so a Lite reader's pull-down
 * never receives it. Every piece is served ({@code utils/mapTopics.js#tideDetailOf}); nothing is derived here.
 *
 * @param {object} props
 * @param {object} props.detail the grid's {@code tideDetail}
 * @returns {JSX.Element} the line
 */
export default function MapTideDetail({ detail }) {
  const sun = `${detail.sunWord}${detail.eventTime ? ` ${detail.eventTime}` : ''}`;
  const gap = detail.gap ? `, ${detail.gap}` : '';
  const kind = `${detail.kindWord} water${detail.time ? ` ${detail.time}` : ''}`;
  return (
    <p
      className="wf-pd-tide"
      data-testid="wf-pulldown-tide-detail"
      data-align={detail.align ?? 'mid'}
      data-type={detail.type}
    >
      <b>{sun}</b>
      {detail.align ? (
        <>
          {' · '}
          <span className="wf-pd-tide-k">{kind}</span>
          {gap}
          {detail.height ? ` · ${detail.height}` : ''}
        </>
      ) : (
        <>
          {' · mid tide'}
          {detail.time ? ` · ${kind}` : ''}
          {gap}
        </>
      )}
      {detail.station && <span className="wf-pd-tide-dim">{` · ${detail.station}`}</span>}
    </p>
  );
}

MapTideDetail.propTypes = {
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
};
