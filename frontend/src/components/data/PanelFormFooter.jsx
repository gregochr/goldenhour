import PropTypes from 'prop-types';
import { textButtonClass } from '../users/userFormClasses.js';

/**
 * The pinned foot of a panel form: Cancel, then the form's own save button (passed as the child, because each form
 * holds it differently: `disabled`, or `aria-disabled` to keep focus while a save is out).
 *
 * @param {object} props
 * @param {() => void} props.onCancel leaves the form
 * @param {boolean} props.cancelDisabled Cancel is off (a save is out)
 * @param {string} props.cancelTestId Cancel's test id
 * @param {string} [props.cancelClassName] Cancel's classes
 * @param {import('react').ReactNode} props.children the save button
 */
export default function PanelFormFooter({
  onCancel, cancelDisabled, cancelTestId, cancelClassName = textButtonClass, children,
}) {
  return (
    <div className="flex items-center justify-end gap-3 px-[18px] py-3 max-[639px]:px-4">
      <button type="button" className={cancelClassName} onClick={onCancel} disabled={cancelDisabled} data-testid={cancelTestId}>
        Cancel
      </button>
      {children}
    </div>
  );
}

PanelFormFooter.propTypes = {
  onCancel: PropTypes.func.isRequired,
  cancelDisabled: PropTypes.bool.isRequired,
  cancelTestId: PropTypes.string.isRequired,
  cancelClassName: PropTypes.string,
  children: PropTypes.node.isRequired,
};
