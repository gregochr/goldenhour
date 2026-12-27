import PropTypes from 'prop-types';

/** What the save confirmation is drawn from: the section builds it, the dialogs pass it on. */
export const confirmPropTypes = {
  date: PropTypes.string,
  adding: PropTypes.arrayOf(PropTypes.string).isRequired,
  removing: PropTypes.arrayOf(PropTypes.string).isRequired,
  onConfirm: PropTypes.func.isRequired,
  onKeepEditing: PropTypes.func.isRequired,
  busy: PropTypes.bool,
};
