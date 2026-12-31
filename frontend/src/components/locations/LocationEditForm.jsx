import PropTypes from 'prop-types';
import PanelShell from '../data/PanelShell.jsx';
import { PANEL_EDIT_FORM_ATTR } from '../../hooks/usePanelEscape.js';
import DrivePointField from './DrivePointField.jsx';
import LocationEditMore from './LocationEditMore.jsx';
import ParkingSpotsField from './ParkingSpotsField.jsx';
import SeasonTicksField from './SeasonTicksField.jsx';
import {
  Field, FieldError, RegionSelect, SubRegionSelect, heldButtonClass, heldFieldClass,
} from './LocationFormParts.jsx';
import LocationShootingFields from './LocationShootingFields.jsx';
import PanelFormFooter from '../data/PanelFormFooter.jsx';
import { inputClass, textButtonClass } from '../users/userFormClasses.js';
import { locationMeta } from '../../utils/locationAdmin.js';
import useShownError, { ERROR_SCROLL_MARGIN } from '../../hooks/useShownError.js';

const BLOCK = 'flex flex-col gap-4 border-b border-line px-[18px] py-4 phone:px-4';
const MONO_INPUT = `${inputClass} tabular-nums`;

/** The error of one field, when the form's current error belongs to it. */
function errorFor(editor, field) {
  return editor.errorField === field ? editor.error : '';
}

/** Name, then Latitude and Longitude side by side, each with its own error. */
function EditPinFields({ editor, held }) {
  const v = editor.values;
  return (
    <>
      <Field label="Name" htmlFor="location-edit-name">
        <input
          id="location-edit-name"
          type="text"
          autoComplete="off"
          className={heldFieldClass(inputClass, held)}
          readOnly={held}
          value={v.name}
          onChange={(e) => editor.change('name', e.target.value)}
          aria-invalid={editor.errorField === 'name' || undefined}
          data-testid="location-edit-name"
        />
        <FieldError message={errorFor(editor, 'name')} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Latitude" htmlFor="location-edit-lat">
          <input
            id="location-edit-lat"
            type="number"
            step="any"
            className={heldFieldClass(MONO_INPUT, held)}
            readOnly={held}
            value={v.lat}
            onChange={(e) => editor.change('lat', e.target.value)}
            aria-invalid={editor.errorField === 'lat' || undefined}
            data-testid="location-edit-lat"
          />
          <FieldError message={errorFor(editor, 'lat')} />
        </Field>
        <Field label="Longitude" htmlFor="location-edit-lon">
          <input
            id="location-edit-lon"
            type="number"
            step="any"
            className={heldFieldClass(MONO_INPUT, held)}
            readOnly={held}
            value={v.lon}
            onChange={(e) => editor.change('lon', e.target.value)}
            aria-invalid={editor.errorField === 'lon' || undefined}
            data-testid="location-edit-lon"
          />
          <FieldError message={errorFor(editor, 'lon')} />
        </Field>
      </div>
    </>
  );
}

EditPinFields.propTypes = { editor: PropTypes.object.isRequired, held: PropTypes.bool.isRequired };

/** The pin, the drive point, the walk from it and the other places to park. */
function EditPlaceFields({ editor, held }) {
  const v = editor.values;
  return (
    <div className={BLOCK}>
      <EditPinFields editor={editor} held={held} />
      <DrivePointField
        value={v.drivePoint}
        onChange={editor.setDrivePoint}
        lat={v.lat}
        lon={v.lon}
        required={v.drivePointRequired}
        error={errorFor(editor, 'drivePoint') || errorFor(editor, 'paste')}
        paste={v.paste}
        onPaste={editor.setPaste}
        pasteInvalid={editor.errorField === 'paste'}
        testIdPrefix="location-edit-drive-point"
        errorTestId="location-edit-error"
        held={held}
      />
      <ParkingSpotsField
        drivePoint={v.drivePoint}
        walk={v.drivePointWalk}
        onWalk={editor.setWalk}
        spots={v.parkingSpots}
        onSpots={editor.setSpots}
        onMakeMain={editor.makeMain}
        error={editor.error}
        errorField={editor.errorField}
        held={held}
        testIdPrefix="location-edit-parking"
        errorTestId="location-edit-error"
      />
    </div>
  );
}

EditPlaceFields.propTypes = { editor: PropTypes.object.isRequired, held: PropTypes.bool.isRequired };

/** Region (the enabled ones and the location's own) and Sub-region. */
function EditRegionFields({ editor, regions, subRegions, held }) {
  const v = editor.values;
  const regionOptions = regions.filter((r) => r.enabled || String(r.id) === v.regionId);
  return (
    <div className={BLOCK}>
      <Field label="Region" htmlFor="location-edit-region">
        <RegionSelect
          id="location-edit-region"
          regions={regionOptions}
          value={v.regionId}
          onChange={(value) => editor.change('regionId', value)}
          testId="location-edit-region"
          held={held}
        />
      </Field>
      <SubRegionSelect
        id="location-edit-sub-region"
        subRegions={subRegions}
        regionId={v.regionId}
        value={v.subRegionId}
        onChange={(value) => editor.change('subRegionId', value)}
        canBeEmpty={!v.subRegionBaseline || v.regionId !== v.regionBaseline}
        testId="location-edit-sub-region"
        held={held}
      />
    </div>
  );
}

EditRegionFields.propTypes = {
  editor: PropTypes.object.isRequired,
  regions: PropTypes.arrayOf(PropTypes.object).isRequired,
  subRegions: PropTypes.arrayOf(PropTypes.object).isRequired,
  held: PropTypes.bool.isRequired,
};

/**
 * The location edit form, in the panel (data-tabs-redesign-plan.md §6.4): Name; Latitude and Longitude; the Drive point; Type, Light and
 * Tides worth shooting (each a multi-select whose last choice is sticky); Region and Sub-region; then a More section
 * with the rest of what an admin can edit. The footer is pinned: Cancel and Save changes.
 *
 * <p>The state and the save sequence live in {@code useLocationEditor}; this only draws them. Each validation message
 * shows under its own field, and a refusal that belongs to no single field (a server error) shows under the form.
 * While a save is out the form is held: fields read-only, everything else `aria-disabled` (never `disabled`, which
 * would drop focus). Esc in any field of this form cancels the edit (the {@link PANEL_EDIT_FORM_ATTR} marks it for {@code usePanelEscape}).
 *
 * @param {object} props
 * @param {object} props.location the location being edited, as the list holds it
 * @param {object} props.editor the {@code useLocationEditor} result (its {@code values} are non-null here)
 * @param {Array<object>} props.regions every region
 * @param {Array<object>} props.subRegions every SUB_REGION area
 * @param {boolean} props.aliasesFailed whether the other names could not be loaded
 * @param {() => void} props.onClose closes the whole panel
 * @param {() => void} props.onCancel cancels the edit, back to the view
 */
export default function LocationEditForm({ location, editor, regions, subRegions, aliasesFailed, onClose, onCancel }) {
  const v = editor.values;
  const held = editor.saving;

  // The message sits under its field, which may be scrolled out of sight behind the pinned footer: bring it in.
  const body = useShownError(editor.error, editor.errorField, 'location-edit-error');

  const footer = (
    <PanelFormFooter
      onCancel={onCancel}
      cancelDisabled={editor.saving}
      cancelTestId="location-edit-cancel"
      cancelClassName={`${textButtonClass} disabled:opacity-50`}
    >
      <button
        type="button"
        className={`btn-primary phone:min-h-11 ${heldButtonClass} aria-disabled:hover:bg-on`}
        onClick={editor.save}
        disabled={v.floorBusy === true}
        aria-disabled={held || undefined}
        data-testid="location-edit-save"
      >
        {editor.saving ? 'Saving…' : 'Save changes'}
      </button>
    </PanelFormFooter>
  );

  // An error with no field of its own (a refused save) shows under the whole form.
  const unplaced = editor.errorField == null ? editor.error : '';

  return (
    <PanelShell
      title={`Edit ${location.name}`}
      subtitle={locationMeta(location)}
      onClose={onClose}
      testIdPrefix="location-panel"
      testId="location-edit-panel"
      footer={footer}
    >
      <div ref={body} {...{ [PANEL_EDIT_FORM_ATTR]: '' }}>
        <EditPlaceFields editor={editor} held={held} />

        <div className={BLOCK}>
          <LocationShootingFields
            values={v}
            held={held}
            onTypesChange={(next) => editor.change('locationTypes', next)}
            onLightChange={(next) => editor.patch({ solarEventTypes: next })}
            onTidesChange={(next) => editor.patch({ tideTypes: next })}
            typesError={<FieldError message={errorFor(editor, 'types')} />}
            tidesError={<FieldError message={errorFor(editor, 'tides')} />}
          />
        </div>

        <div className={BLOCK}>
          <SeasonTicksField
            seasons={v.seasons}
            knownFor={v.knownFor}
            onSeasons={(next) => editor.patch({ seasons: next })}
            onKnownFor={(next) => editor.patch({ knownFor: next })}
            held={held}
            testIdPrefix="location-edit"
          />
        </div>

        <EditRegionFields editor={editor} regions={regions} subRegions={subRegions} held={held} />

        <LocationEditMore editor={editor} aliasesFailed={aliasesFailed} />

        {unplaced && (
          <p className={`px-[18px] pb-4 text-xs text-danger phone:px-4 ${ERROR_SCROLL_MARGIN}`} role="alert" data-testid="location-edit-error">
            {unplaced}
          </p>
        )}
      </div>
    </PanelShell>
  );
}

LocationEditForm.propTypes = {
  location: PropTypes.object.isRequired,
  editor: PropTypes.object.isRequired,
  regions: PropTypes.arrayOf(PropTypes.object).isRequired,
  subRegions: PropTypes.arrayOf(PropTypes.object).isRequired,
  aliasesFailed: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
};
