import PropTypes from 'prop-types';
import Chevron from '../shared/Chevron.jsx';

/**
 * The sheet's way into its full view and back: a row of words under the first view, or, in the compact shape, a square
 * ⌄ beside ✕ with the same name.
 *
 * @param {object} props
 * @param {boolean} props.expanded the full view is showing
 * @param {function(): void} props.onToggle
 * @param {string} props.restId the full view's blocks, named while they are mounted
 * @param {?string} [props.words] the row's words; absent, the icon alone
 */
export default function SheetMore({
  expanded, onToggle, restId, words = null,
}) {
  let label;
  if (!words) label = expanded ? 'Less about this place' : 'More about this place';
  else if (words === 'More') label = 'More about this place';
  return (
    <button
      type="button"
      className={words ? 'wf-psheet-more' : 'wf-psheet-more wf-psheet-more--icon'}
      data-testid="map-sheet-more"
      aria-expanded={expanded}
      aria-controls={expanded ? restId : undefined}
      aria-label={label}
      onClick={onToggle}
    >
      {words && <span>{words}</span>}
      <Chevron open={expanded} />
    </button>
  );
}

SheetMore.propTypes = {
  expanded: PropTypes.bool.isRequired,
  onToggle: PropTypes.func.isRequired,
  restId: PropTypes.string.isRequired,
  words: PropTypes.string,
};
