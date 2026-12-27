import PropTypes from 'prop-types';

const ref = PropTypes.shape({ current: PropTypes.any });

/** What `useAccountDeletion` returns, as the danger zone's two components are handed it. */
export const deletionShape = PropTypes.shape({
  deleteOpen: PropTypes.bool.isRequired,
  deletePassword: PropTypes.string.isRequired,
  setDeletePassword: PropTypes.func.isRequired,
  deleting: PropTypes.bool.isRequired,
  deleteError: PropTypes.shape({ text: PropTypes.string, passwordRefused: PropTypes.bool }),
  setDeleteError: PropTypes.func.isRequired,
  deleteOpenerRef: ref.isRequired,
  deletePasswordRef: ref.isRequired,
  deleteHeadingId: PropTypes.string.isRequired,
  deleteSentenceId: PropTypes.string.isRequired,
  deleteErrorId: PropTypes.string.isRequired,
  openDelete: PropTypes.func.isRequired,
  cancelDelete: PropTypes.func.isRequired,
  handleDelete: PropTypes.func.isRequired,
});
