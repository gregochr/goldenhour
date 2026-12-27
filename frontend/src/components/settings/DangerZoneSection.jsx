import DeleteAccountRegion from './DeleteAccountRegion.jsx';
import { deletionShape } from './deletionPropTypes.js';

/**
 * The danger zone, drawn for every role, the administrator included. The server answers an admin's
 * attempt with a 409 and the region shows its words, so the refusal is not repeated here.
 */
export default function DangerZoneSection({ deletion }) {
  const {
    deleteOpen, deleteOpenerRef, deleteHeadingId, openDelete,
  } = deletion;
  return (
    <section className="border-t border-line pt-4">
      <h3
        id={deleteHeadingId}
        className="text-xs font-semibold text-ink-3 mb-2"
      >
        Danger zone
      </h3>
      {deleteOpen ? (
        <DeleteAccountRegion deletion={deletion} />
      ) : (
        <button
          ref={deleteOpenerRef}
          type="button"
          className="btn-secondary"
          onClick={openDelete}
          data-testid="settings-delete-open"
        >
          Delete account
        </button>
      )}
    </section>
  );
}

DangerZoneSection.propTypes = {
  deletion: deletionShape.isRequired,
};
