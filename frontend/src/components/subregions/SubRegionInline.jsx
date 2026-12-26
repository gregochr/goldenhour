import PropTypes from 'prop-types';

/**
 * The picker drawn inside the section, with its buttons in a row under it.
 *
 * @param {object} props
 * @param {import('react').ReactNode} props.picker
 * @param {import('react').ReactNode} props.actions
 * @param {boolean} props.showActions a read-only picker has no row
 */
export default function SubRegionInline({ picker, actions, showActions }) {
  return (
    <div className="mt-3 flex flex-col gap-3" data-testid="sub-regions-inline">
      {picker}
      {showActions && <div className="flex items-center justify-end gap-3">{actions}</div>}
    </div>
  );
}

SubRegionInline.propTypes = {
  picker: PropTypes.node.isRequired,
  actions: PropTypes.node.isRequired,
  showActions: PropTypes.bool.isRequired,
};
