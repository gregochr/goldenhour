import PropTypes from 'prop-types';

/** One mono figure with its label, as the tide sections print them (Avg range, P95 high, Spring, Highest high). */
export default function StatFigure({ label, value, tone = '', testId }) {
  return (
    <div className="min-w-0">
      <p className="text-meta text-ink-2">{label}</p>
      <p className={`tabular-nums text-read ${tone || 'text-ink'}`} data-testid={testId}>{value}</p>
    </div>
  );
}

StatFigure.propTypes = {
  label: PropTypes.string.isRequired,
  value: PropTypes.string.isRequired,
  tone: PropTypes.string,
  testId: PropTypes.string.isRequired,
};
