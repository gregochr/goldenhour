import { Fragment } from 'react';
import PropTypes from 'prop-types';

/**
 * A run of facts as separate items with a gap, not one string joined by middots (Fell F1c).
 *
 * <p>Falsy items are dropped. Between the survivors a visually hidden ", " keeps a pause in the
 * accessible name (the comma and its space are separate nodes: a name computation trims a
 * span's own edge whitespace), so a fact run inside a button still reads "Seascape, 45 min" rather than
 * running together. The row sets no font size; it inherits the surface's own type.
 *
 * @param {object} props
 * @param {Array<import('react').ReactNode>} props.items the facts, in order
 * @param {string} [props.className] extra classes for the row
 */
export default function Facts({ items, className = '' }) {
  const kept = items.filter(Boolean);
  if (kept.length === 0) return null;
  return (
    <span className={`wf-fact-row ${className}`.trim()}>
      {kept.map((item, i) => (
        <Fragment key={i}>
          {i > 0 && (
            <>
              <span className="sr-only">,</span>
              {' '}
            </>
          )}
          <span>{item}</span>
        </Fragment>
      ))}
    </span>
  );
}

Facts.propTypes = {
  items: PropTypes.arrayOf(PropTypes.node).isRequired,
  className: PropTypes.string,
};
