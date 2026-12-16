import { Fragment } from 'react';
import PropTypes from 'prop-types';

/**
 * A run of facts as separate items with a gap, not one string joined by middots (Fell F1c).
 *
 * <p>Null, undefined, false and empty-string items are dropped (a numeric 0 is kept). Between the survivors a visually hidden ", " keeps a pause in the
 * accessible name (the comma ends the previous item and the space is a separate node: a name computation
 * trims a span's own edge whitespace, and Chromium puts a space before a comma that opens a flex item), so a fact run inside a button still reads "Seascape, 45 min" rather than
 * running together. The row sets no font size; it inherits the surface's own type.
 *
 * @param {object} props
 * @param {Array<import('react').ReactNode>} props.items the facts, in order
 * @param {string} [props.className] extra classes for the row
 */
export default function Facts({ items, className = '' }) {
  const kept = items.filter((item) => item !== null && item !== undefined && item !== false && item !== '');
  if (kept.length === 0) return null;
  return (
    <span className={`wf-fact-row ${className}`.trim()}>
      {kept.map((item, i) => (
        <Fragment key={i}>
          {i > 0 && ' '}
          <span>
            {item}
            {i < kept.length - 1 && <span className="sr-only">,</span>}
          </span>
        </Fragment>
      ))}
    </span>
  );
}

Facts.propTypes = {
  items: PropTypes.arrayOf(PropTypes.node).isRequired,
  className: PropTypes.string,
};
