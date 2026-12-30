import PropTypes from 'prop-types';

/** One cell of the stat strip: a label, a value and a sub-line. */
function Cell({ label, value, sub = '', valueClass = 'text-ink', className = '', testId }) {
  return (
    <div className={`min-w-0 bg-surface px-4 py-3 phone:px-3 ${className}`} data-testid={testId}>
      <p className="text-row text-ink-2">{label}</p>
      <p className={`mt-0.5 tabular-nums text-[20px] leading-tight ${valueClass}`} data-testid={`${testId}-value`}>{value}</p>
      <p className="mt-0.5 min-h-4 text-row text-ink-2" data-testid={`${testId}-sub`}>{sub}</p>
    </div>
  );
}

Cell.propTypes = {
  label: PropTypes.string.isRequired,
  value: PropTypes.string.isRequired,
  sub: PropTypes.string,
  valueClass: PropTypes.string,
  className: PropTypes.string,
  testId: PropTypes.string.isRequired,
};

/**
 * A five-cell stat strip, shared by the Runs views: five columns, two under 700px of its own width, where the last cell
 * takes the whole row. The caller words every figure.
 *
 * @param {object} props
 * @param {Array<{testId: string, label: string, value: string, sub?: string, valueClass?: string}>} props.cells the
 *   five cells, in order; each value's and sub-line's test ids are {@code {testId}-value} and {@code {testId}-sub}
 * @param {string} props.testId the grid's test id
 */
export default function StatStrip({ cells, testId }) {
  return (
    <div className="@container">
      <div
        className="grid grid-cols-5 gap-px overflow-hidden rounded-ctl border border-line bg-line @max-[700px]:grid-cols-2"
        data-testid={testId}
      >
        {cells.map((cell, i) => (
          <Cell key={cell.testId} {...cell} className={i === cells.length - 1 ? '@max-[700px]:col-span-2' : ''} />
        ))}
      </div>
    </div>
  );
}

StatStrip.propTypes = {
  cells: PropTypes.arrayOf(PropTypes.shape({
    testId: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
    value: PropTypes.string.isRequired,
    sub: PropTypes.string,
    valueClass: PropTypes.string,
  })).isRequired,
  testId: PropTypes.string.isRequired,
};
