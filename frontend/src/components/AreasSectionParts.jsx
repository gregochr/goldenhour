import React from 'react';
import PropTypes from 'prop-types';
import {
  aliasesFieldLabel, aliasesLabel, deleteQuestion, failureIsFor, isSubRegion, kindLabel, memberLabel,
  placesLabel, readonlyMemberName, uncoveredMore, uncoveredNames, uncoveredNoun,
} from './areasSectionModel.js';

const inputClass = 'w-full bg-plex-surface-light border border-plex-border rounded px-2 py-1 text-xs text-plex-text placeholder-plex-text-muted focus:outline-hidden focus:ring-1 focus:ring-plex-gold max-[639px]:min-h-11';

const areaShape = PropTypes.shape({
  id: PropTypes.number,
  kind: PropTypes.string,
  name: PropTypes.string,
  regionName: PropTypes.string,
  aliases: PropTypes.arrayOf(PropTypes.string),
  locationIds: PropTypes.arrayOf(PropTypes.number),
});

/** The sub-tab's heading and its "+ Add Area" button (hidden while the areas could not be loaded). */
export function AreasHeader({ loadError, busy, onAdd }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <p className="text-sm font-semibold text-plex-text">Areas</p>
        <p className="text-xs text-plex-text-muted">
          Named groups of places, such as a landmark, that Ask can answer about.
        </p>
      </div>
      {!loadError && (
      <button
        type="button"
        className="btn-secondary text-xs shrink-0 max-[639px]:min-h-11"
        onClick={onAdd}
        disabled={busy}
        data-testid="add-area-btn"
      >
        + Add Area
      </button>
      )}
    </div>
  );
}

AreasHeader.propTypes = {
  loadError: PropTypes.string.isRequired,
  busy: PropTypes.bool.isRequired,
  onAdd: PropTypes.func.isRequired,
};

/** The amber line naming the enabled locations that have a region but no sub-region. */
export function UncoveredLine({ uncovered }) {
  return (
    <p className="text-xs text-amber-400" data-testid="areas-uncovered">
      {uncovered.length} enabled {uncoveredNoun(uncovered.length)} no sub-region:{' '}
      {uncoveredNames(uncovered)}
      {uncoveredMore(uncovered.length)}
    </p>
  );
}

UncoveredLine.propTypes = {
  uncovered: PropTypes.arrayOf(PropTypes.shape({
    name: PropTypes.string,
    regionName: PropTypes.string,
  })).isRequired,
};

/** The name and other-names fields, shared by the create form and an area's editor. */
export function NameFields({
  prefix, subRegion = false, nameText, aliasText, onNameChange, onAliasChange,
}) {
  return (
    <div className="flex flex-col gap-2">
      <div>
        <label htmlFor={`${prefix}-name`} className="block text-xs text-plex-text-secondary mb-1">Area name</label>
        <input
          id={`${prefix}-name`}
          type="text"
          className={inputClass}
          value={nameText}
          onChange={(e) => onNameChange(e.target.value)}
          placeholder="e.g. Hadrian's Wall"
          data-testid="area-name-input"
        />
      </div>
      <div>
        <label htmlFor={`${prefix}-aliases`} className="block text-xs text-plex-text-secondary mb-1">
          {aliasesFieldLabel(subRegion)}
        </label>
        <input
          id={`${prefix}-aliases`}
          type="text"
          className={inputClass}
          value={aliasText}
          onChange={(e) => onAliasChange(e.target.value)}
          placeholder="e.g. Roman Wall, Hadrian Wall"
          data-testid="area-aliases-input"
        />
      </div>
    </div>
  );
}

NameFields.propTypes = {
  prefix: PropTypes.string.isRequired,
  subRegion: PropTypes.bool,
  nameText: PropTypes.string.isRequired,
  aliasText: PropTypes.string.isRequired,
  onNameChange: PropTypes.func.isRequired,
  onAliasChange: PropTypes.func.isRequired,
};


/** The create form: the name fields, the failure scoped to it, Cancel and Create. */
export function CreateForm({
  nameText, aliasText, onNameChange, onAliasChange, error = null, busy, onCancel, onCreate,
}) {
  return (
    <div className="border border-plex-border rounded p-3 flex flex-col gap-2" data-testid="area-create-form">
      <NameFields
        prefix="area-new"
        nameText={nameText}
        aliasText={aliasText}
        onNameChange={onNameChange}
        onAliasChange={onAliasChange}
      />
      {error && <p className="text-xs text-red-400" data-testid="area-error">{error.message}</p>}
      <div className="flex gap-2 justify-end">
        <button type="button" className="btn-secondary text-xs max-[639px]:min-h-11" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button
          type="button"
          className="btn-primary text-xs max-[639px]:min-h-11"
          onClick={onCreate}
          disabled={busy}
          data-testid="area-create-btn"
        >
          {busy ? 'Saving...' : 'Create'}
        </button>
      </div>
    </div>
  );
}

CreateForm.propTypes = {
  nameText: PropTypes.string.isRequired,
  aliasText: PropTypes.string.isRequired,
  onNameChange: PropTypes.func.isRequired,
  onAliasChange: PropTypes.func.isRequired,
  error: PropTypes.shape({ message: PropTypes.string }),
  busy: PropTypes.bool.isRequired,
  onCancel: PropTypes.func.isRequired,
  onCreate: PropTypes.func.isRequired,
};


/** An area's summary (name, kind, other names, count) and its Edit/Close and Delete buttons. */
export function AreaSummary({
  area, editing, busy, onToggleEdit, onAskDelete,
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm text-plex-text" data-testid={`area-name-${area.id}`}>{area.name}</p>
        <p className="text-xs text-plex-text-muted" data-testid={`area-kind-${area.id}`}>
          {kindLabel(area)}
        </p>
        <p className="text-xs text-plex-text-secondary" data-testid={`area-aliases-${area.id}`}>
          {aliasesLabel(area)}
        </p>
        <p className="text-xs text-plex-text-muted" data-testid={`area-count-${area.id}`}>
          {placesLabel(area)}
        </p>
      </div>
      <div className="flex gap-2 shrink-0">
        <button
          type="button"
          className="btn-secondary text-xs max-[639px]:min-h-11"
          onClick={onToggleEdit}
          disabled={busy}
          data-testid={`area-edit-${area.id}`}
        >
          {editing ? 'Close' : 'Edit'}
        </button>
        <button
          type="button"
          className="btn-secondary text-xs max-[639px]:min-h-11"
          onClick={onAskDelete}
          disabled={busy}
          data-testid={`area-delete-${area.id}`}
        >
          Delete
        </button>
      </div>
    </div>
  );
}

AreaSummary.propTypes = {
  area: areaShape.isRequired,
  editing: PropTypes.bool.isRequired,
  busy: PropTypes.bool.isRequired,
  onToggleEdit: PropTypes.func.isRequired,
  onAskDelete: PropTypes.func.isRequired,
};

/** The delete confirmation (Keep / Delete area) with the failure scoped to this area's delete. */
export function DeleteConfirm({
  area, busy, error = null, onKeep, onConfirm,
}) {
  return (
    <div className="flex items-center gap-2 text-xs" data-testid={`area-delete-confirm-${area.id}`}>
      <span className="text-plex-text">
        {deleteQuestion(area)}
      </span>
      <button
        type="button"
        className="btn-secondary text-xs max-[639px]:min-h-11"
        onClick={onKeep}
        disabled={busy}
      >
        Keep
      </button>
      <button
        type="button"
        className="btn-primary text-xs max-[639px]:min-h-11"
        onClick={onConfirm}
        disabled={busy}
        data-testid={`area-delete-yes-${area.id}`}
      >
        Delete area
      </button>
      {error && (
        <span className="text-red-400" data-testid="area-error">{error.message}</span>
      )}
    </div>
  );
}

DeleteConfirm.propTypes = {
  area: areaShape.isRequired,
  busy: PropTypes.bool.isRequired,
  error: PropTypes.shape({ message: PropTypes.string }),
  onKeep: PropTypes.func.isRequired,
  onConfirm: PropTypes.func.isRequired,
};


/** A sub-region's members, read-only: a location's sub-region is set on the location itself. */
export function SubRegionMembers({ area, locationNames }) {
  return (
    <div className="flex flex-col gap-1" data-testid={`area-readonly-members-${area.id}`}>
      <p className="text-xs text-plex-text-secondary">
        Places in this sub-region ({area.locationIds.length})
      </p>
      <p className="text-xs text-plex-text-muted">
        Membership is set on the location (its Sub-region field when you edit it), not here.
      </p>
      <ul className="max-h-48 overflow-y-auto border border-plex-border rounded p-1" data-testid="area-member-readonly-list">
        {area.locationIds.map((id) => (
          <li key={id} className="text-xs text-plex-text py-0.5">
            {readonlyMemberName(locationNames, id)}
          </li>
        ))}
        {area.locationIds.length === 0 && (
          <li className="text-xs text-plex-text-muted p-1">No places yet.</li>
        )}
      </ul>
    </div>
  );
}

SubRegionMembers.propTypes = {
  area: areaShape.isRequired,
  locationNames: PropTypes.instanceOf(Map).isRequired,
};

/** A named area's member picker: the filter box and one checkbox per shown location. */
export function MemberPicker({
  area, members, memberFilter, onFilterChange, shownLocations, onToggle,
}) {
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="text-xs text-plex-text-secondary">
        Places in this area ({members.size} selected)
      </legend>
      <label htmlFor={`area-${area.id}-filter`} className="block text-xs text-plex-text-secondary">
        Filter places
      </label>
      <input
        id={`area-${area.id}-filter`}
        type="text"
        className={inputClass}
        value={memberFilter}
        onChange={(e) => onFilterChange(e.target.value)}
        placeholder="Filter places by name"
        data-testid="area-member-filter"
      />
      <ul className="max-h-48 overflow-y-auto border border-plex-border rounded p-1" data-testid="area-member-list">
        {shownLocations.map((loc) => (
          <li key={loc.id}>
            <label className="flex items-center gap-2 text-xs text-plex-text cursor-pointer py-0.5 max-[639px]:min-h-11 max-[639px]:py-0">
              <input
                type="checkbox"
                className="max-[639px]:size-5"
                checked={members.has(loc.id)}
                onChange={() => onToggle(loc.id)}
                data-testid={`area-member-${loc.id}`}
              />
              <span>{memberLabel(loc)}</span>
            </label>
          </li>
        ))}
        {shownLocations.length === 0 && (
          <li className="text-xs text-plex-text-muted p-1">No places match.</li>
        )}
      </ul>
    </fieldset>
  );
}

MemberPicker.propTypes = {
  area: areaShape.isRequired,
  members: PropTypes.instanceOf(Set).isRequired,
  memberFilter: PropTypes.string.isRequired,
  onFilterChange: PropTypes.func.isRequired,
  shownLocations: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.number,
    name: PropTypes.string,
    enabled: PropTypes.bool,
  })).isRequired,
  onToggle: PropTypes.func.isRequired,
};

/** The editor under an area row: names, then either the read-only sub-region members or the member picker. */
export function AreaEditor({
  area, busy, nameText, aliasText, onNameChange, onAliasChange, onSaveNames, namesSaved,
  membersSaved, onSaveMembers, error = null, locationNames, members, memberFilter, onFilterChange,
  shownLocations, onToggle,
}) {
  return (
    <div className="flex flex-col gap-3" data-testid={`area-editor-${area.id}`}>
      <NameFields
        prefix={`area-${area.id}`}
        subRegion={isSubRegion(area)}
        nameText={nameText}
        aliasText={aliasText}
        onNameChange={onNameChange}
        onAliasChange={onAliasChange}
      />
      <div className="flex justify-end">
        <button
          type="button"
          className="btn-primary text-xs max-[639px]:min-h-11"
          onClick={onSaveNames}
          disabled={busy}
          data-testid="area-save-names"
        >
          Save names
        </button>
      </div>
      {namesSaved && (
        <p className="text-xs text-plex-text-secondary" data-testid="area-saved">Saved</p>
      )}

      {isSubRegion(area) ? (
        <SubRegionMembers area={area} locationNames={locationNames} />
      ) : (
        <>
          <MemberPicker
            area={area}
            members={members}
            memberFilter={memberFilter}
            onFilterChange={onFilterChange}
            shownLocations={shownLocations}
            onToggle={onToggle}
          />
          <div className="flex justify-end">
            <button
              type="button"
              className="btn-primary text-xs max-[639px]:min-h-11"
              onClick={onSaveMembers}
              disabled={busy}
              data-testid="area-save-members"
            >
              Save members
            </button>
          </div>
          {membersSaved && (
            <p className="text-xs text-plex-text-secondary" data-testid="area-saved">Saved</p>
          )}
        </>
      )}
      {error && (
        <p className="text-xs text-red-400" data-testid="area-error">{error.message}</p>
      )}
    </div>
  );
}

AreaEditor.propTypes = {
  area: areaShape.isRequired,
  busy: PropTypes.bool.isRequired,
  nameText: PropTypes.string.isRequired,
  aliasText: PropTypes.string.isRequired,
  onNameChange: PropTypes.func.isRequired,
  onAliasChange: PropTypes.func.isRequired,
  onSaveNames: PropTypes.func.isRequired,
  namesSaved: PropTypes.bool.isRequired,
  membersSaved: PropTypes.bool.isRequired,
  onSaveMembers: PropTypes.func.isRequired,
  error: PropTypes.shape({ message: PropTypes.string }),
  locationNames: PropTypes.instanceOf(Map).isRequired,
  members: PropTypes.instanceOf(Set).isRequired,
  memberFilter: PropTypes.string.isRequired,
  onFilterChange: PropTypes.func.isRequired,
  shownLocations: PropTypes.arrayOf(PropTypes.object).isRequired,
  onToggle: PropTypes.func.isRequired,
};


/**
 * One area's row: its summary, the delete confirmation when asked for, and the editor when open.
 * {@code fields} is the name form, {@code picker} the member picker's state, {@code actions} the callbacks.
 */
export function AreaRow({
  area, busy, editing, confirming, failure, saved, fields, picker, actions,
}) {
  return (
    <li
      className="border border-plex-border rounded p-3 flex flex-col gap-2"
      data-testid={`area-row-${area.id}`}
    >
      <AreaSummary
        area={area}
        editing={editing}
        busy={busy}
        onToggleEdit={() => (editing ? actions.onClose() : actions.onEdit(area))}
        onAskDelete={() => actions.onAskDelete(area.id)}
      />

      {confirming && (
        <DeleteConfirm
          area={area}
          busy={busy}
          error={failureIsFor(failure, `delete-${area.id}`) ? failure : null}
          onKeep={actions.onKeep}
          onConfirm={() => actions.onDelete(area.id)}
        />
      )}

      {editing && (
        <AreaEditor
          area={area}
          busy={busy}
          {...fields}
          {...picker}
          onSaveNames={actions.onSaveNames}
          namesSaved={saved === `names-${area.id}`}
          membersSaved={saved === `members-${area.id}`}
          onSaveMembers={actions.onSaveMembers}
          error={failureIsFor(failure, `edit-${area.id}`) ? failure : null}
        />
      )}
    </li>
  );
}

AreaRow.propTypes = {
  area: areaShape.isRequired,
  busy: PropTypes.bool.isRequired,
  editing: PropTypes.bool.isRequired,
  confirming: PropTypes.bool.isRequired,
  failure: PropTypes.shape({ key: PropTypes.string, message: PropTypes.string }),
  saved: PropTypes.string,
  fields: PropTypes.shape({
    nameText: PropTypes.string,
    aliasText: PropTypes.string,
    onNameChange: PropTypes.func,
    onAliasChange: PropTypes.func,
  }).isRequired,
  picker: PropTypes.shape({
    locationNames: PropTypes.instanceOf(Map),
    members: PropTypes.instanceOf(Set),
    memberFilter: PropTypes.string,
    onFilterChange: PropTypes.func,
    shownLocations: PropTypes.arrayOf(PropTypes.object),
    onToggle: PropTypes.func,
  }).isRequired,
  actions: PropTypes.shape({
    onClose: PropTypes.func,
    onEdit: PropTypes.func,
    onAskDelete: PropTypes.func,
    onKeep: PropTypes.func,
    onDelete: PropTypes.func,
    onSaveNames: PropTypes.func,
    onSaveMembers: PropTypes.func,
  }).isRequired,
};
