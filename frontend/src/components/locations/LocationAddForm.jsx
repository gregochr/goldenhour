import { useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import PanelShell from '../data/PanelShell.jsx';
import DrivePointField from './DrivePointField.jsx';
import KvList from '../data/KvList.jsx';
import { PANEL_EDIT_FORM_ATTR } from '../../hooks/usePanelEscape.js';
import {
  CheckRow, Field, FieldError, RegionSelect, SubRegionSelect, heldButtonClass, heldFieldClass,
} from './LocationFormParts.jsx';
import LocationShootingFields from './LocationShootingFields.jsx';
import ParkingSpotsField from './ParkingSpotsField.jsx';
import SeasonTicksField from './SeasonTicksField.jsx';
import PanelFormFooter from '../data/PanelFormFooter.jsx';
import { inputClass, textButtonClass } from '../users/userFormClasses.js';
import { bortleBlurb } from '../../utils/locationAdmin.js';
import { pastePending } from '../../utils/parkingSpots.js';
import useShownError from '../../hooks/useShownError.js';

const BLOCK = 'flex flex-col gap-4 border-b border-line px-[18px] py-4 phone:px-4';
const MONO_INPUT = `${inputClass} tabular-nums`;

/** A found value, or an em dash. */
function found(value, unit = '') {
  return value == null ? '—' : `${value}${unit}`;
}

/** The auto-detected facts for a looked-up place, or the pulsing line while they are still being found. */
function Detected({ enriching, data }) {
  if (enriching) {
    return (
      <p className="animate-pulse text-xs text-ink-3" data-testid="enriching-spinner">
        Detecting elevation, Bortle, grid cell…
      </p>
    );
  }
  if (!data) return null;
  return (
    <div data-testid="enrichment-panel">
      <p className="mb-2 text-kicker text-ink-3 font-semibold">Auto-detected</p>
      <KvList
        items={[
          { label: 'Elevation', value: found(data.elevationMetres, ' m'), mono: true, testId: 'enrichment-elevation' },
          {
            label: 'Bortle',
            value: data.bortleClass == null ? '—' : `${data.bortleClass} ${bortleBlurb(data.bortleClass)}`,
            mono: true,
            testId: 'enrichment-bortle',
          },
          { label: 'Sky brightness', value: found(data.skyBrightnessSqm, data.skyBrightnessSqm == null ? '' : ' SQM'), mono: true, testId: 'enrichment-sqm' },
          {
            label: 'Grid cell',
            value: data.gridLat != null && data.gridLng != null ? `${data.gridLat}, ${data.gridLng}` : '—',
            mono: true,
            testId: 'enrichment-grid',
          },
        ]}
      />
    </div>
  );
}

Detected.propTypes = { enriching: PropTypes.bool.isRequired, data: PropTypes.object };

/** The place-name branch: the lookup, its result, the detected facts and the way to manual coordinates. */
function lookupFields(add, held) {
  const { form } = add;
  return (
    <>
      <Field label="Place name" htmlFor="place-name">
        <div className="flex gap-2">
          <input
            id="place-name"
            type="text"
            autoComplete="off"
            className={heldFieldClass(inputClass, held)}
            readOnly={held}
            placeholder="e.g. Bamburgh, Northumberland"
            value={form.placeName}
            onChange={(e) => add.set('placeName', e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') add.geocode(); }}
            data-testid="place-name-input"
          />
          <button
            type="button"
            className={`btn-secondary shrink-0 text-xs phone:min-h-11 ${heldButtonClass} aria-disabled:hover:bg-chip`}
            // `aria-disabled` while looking up, not `disabled`, which would drop keyboard focus.
            onClick={() => { if (!add.geocoding) add.geocode(); }}
            aria-disabled={held || add.geocoding || undefined}
            data-testid="geocode-btn"
          >
            {add.geocoding ? 'Looking up...' : 'Look up'}
          </button>
        </div>
        <FieldError message={form.geocodeError} testId="location-geocode-error" />
      </Field>

      {form.geocodeResult && (
        <div className="rounded-md border border-line bg-chip px-3 py-2" data-testid="location-geocode-result">
          <p className="tabular-nums text-row text-ink">
            {form.geocodeResult.lat.toFixed(4)}, {form.geocodeResult.lon.toFixed(4)}
          </p>
          <p className="mt-0.5 text-xs text-ink-2">{form.geocodeResult.displayName}</p>
          <p className="mt-1 text-xs text-ink-3" data-testid="location-add-save-name">
            Added as <span className="text-ink">{form.placeName.trim() || '—'}</span>
          </p>
        </div>
      )}

      <Detected enriching={add.enriching} data={form.enrichmentData} />

      {!form.geocodeResult && (
        <p className="text-xs text-ink-3" data-testid="location-add-hint">
          Search for a place above, or enter its coordinates instead.
        </p>
      )}
      <button
        type="button"
        className={`${textButtonClass} ${heldButtonClass} self-start underline`}
        onClick={add.enterManually}
        aria-disabled={held || undefined}
        data-testid="manual-entry-btn"
      >
        Enter coordinates instead
      </button>
    </>
  );
}

/** The manual branch: a name and the two coordinates, each with its own error, and the way back to the lookup. */
function manualFields(add, held, errorFor) {
  const { form } = add;
  return (
    <>
      <Field label="Name" htmlFor="manual-name">
        <input
          id="manual-name"
          type="text"
          autoComplete="off"
          className={heldFieldClass(inputClass, held)}
          readOnly={held}
          placeholder="e.g. Bamburgh Castle"
          value={form.manualName}
          onChange={(e) => add.set('manualName', e.target.value)}
          data-testid="manual-name-input"
        />
        <FieldError message={errorFor('name')} testId="location-add-error" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Latitude" htmlFor="manual-lat">
          <input
            id="manual-lat"
            type="number"
            step="any"
            className={heldFieldClass(MONO_INPUT, held)}
            readOnly={held}
            placeholder="e.g. 55.6089"
            value={form.manualLat}
            onChange={(e) => add.set('manualLat', e.target.value)}
            data-testid="manual-lat-input"
          />
          <FieldError message={errorFor('lat')} testId="location-add-error" />
        </Field>
        <Field label="Longitude" htmlFor="manual-lon">
          <input
            id="manual-lon"
            type="number"
            step="any"
            className={heldFieldClass(MONO_INPUT, held)}
            readOnly={held}
            placeholder="e.g. -1.7099"
            value={form.manualLon}
            onChange={(e) => add.set('manualLon', e.target.value)}
            data-testid="manual-lon-input"
          />
          <FieldError message={errorFor('lon')} testId="location-add-error" />
        </Field>
      </div>
      <button
        type="button"
        className={`${textButtonClass} ${heldButtonClass} self-start underline`}
        onClick={add.backToLookup}
        aria-disabled={held || undefined}
        data-testid="back-to-geocode-btn"
      >
        Back to place lookup
      </button>
    </>
  );
}

/**
 * Switching between the place lookup and manual coordinates removes the button pressed, which drops focus to the page:
 * put it on the first field of what appeared, unless the reader has put it somewhere else.
 */
function useFocusOnSwitch(body, manualEntry) {
  const shown = useRef(manualEntry);
  useEffect(() => {
    if (shown.current === manualEntry) return;
    shown.current = manualEntry;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    body.current?.querySelector(manualEntry ? '#manual-name' : '#place-name')?.focus();
  }, [body, manualEntry]);
}

/** Overlooks water, Coastal tidal and Mist-prone. */
function AddToggles({ add, held }) {
  const { form } = add;
  return (
    <div className="flex flex-col" data-testid="manual-toggles-panel">
      <CheckRow
        label="Overlooks water"
        checked={form.overlooksWater}
        onChange={(checked) => add.set('overlooksWater', checked)}
        testId="overlooks-water-checkbox"
        held={held}
      />
      <CheckRow
        label="Coastal tidal"
        checked={form.coastalTidal}
        onChange={(checked) => add.set('coastalTidal', checked)}
        testId="coastal-tidal-checkbox"
        held={held}
      />
      <CheckRow
        label="Mist-prone"
        hint="Mist forms here: valley floor, riverside, lake shore"
        checked={form.mistProne}
        onChange={(checked) => add.set('mistProne', checked)}
        testId="mist-prone-checkbox"
        held={held}
      />
    </div>
  );
}

AddToggles.propTypes = { add: PropTypes.object.isRequired, held: PropTypes.bool.isRequired };

/**
 * The drive point, the walk from it and the other places to park, once there is a pin to be near (or a refused save,
 * or rows already typed, which must never be sent unseen).
 */
function AddParking({ add, pin, held }) {
  const { form } = add;
  const typed = form.parkingSpots.length > 0 || pastePending(form.paste);
  if (!pin && !form.drivePointRequired && !typed) return null;
  return (
    <div className={BLOCK}>
      <DrivePointField
        value={form.drivePoint}
        onChange={add.setDrivePoint}
        lat={pin?.lat ?? ''}
        lon={pin?.lon ?? ''}
        required={form.drivePointRequired}
        error={add.errorField === 'drivePoint' || add.errorField === 'paste' ? add.error : ''}
        paste={form.paste}
        onPaste={add.setPaste}
        pasteInvalid={add.errorField === 'paste'}
        testIdPrefix="location-add-drive-point"
        errorTestId="location-add-error"
        held={held}
      />
      <ParkingSpotsField
        drivePoint={form.drivePoint}
        walk={form.drivePointWalk}
        onWalk={add.setWalk}
        spots={form.parkingSpots}
        onSpots={add.setSpots}
        onMakeMain={add.makeMain}
        error={add.error}
        errorField={add.errorField}
        held={held}
        testIdPrefix="location-add-parking"
        errorTestId="location-add-error"
      />
    </div>
  );
}

AddParking.propTypes = { add: PropTypes.object.isRequired, pin: PropTypes.object, held: PropTypes.bool.isRequired };

/** Region and Sub-region (enabled regions only), and the message for a refusal that belongs to no field. */
function AddRegionFields({ add, regions, subRegions, held, unplaced }) {
  const { form } = add;
  return (
    <div className={`${BLOCK} border-b-0`}>
      <div className="grid grid-cols-2 gap-3 phone:grid-cols-1">
        <Field label="Region" htmlFor="add-region">
          <RegionSelect
            id="add-region"
            regions={regions.filter((r) => r.enabled)}
            value={form.regionId}
            onChange={add.changeRegion}
            testId="add-region"
            held={held}
          />
        </Field>
        <SubRegionSelect
          id="add-sub-region"
          subRegions={subRegions}
          regionId={form.regionId}
          value={form.subRegionId}
          onChange={(value) => add.set('subRegionId', value)}
          canBeEmpty
          testId="add-sub-region"
          held={held}
        />
      </div>
      <FieldError message={unplaced} testId="location-add-error" />
    </div>
  );
}

AddRegionFields.propTypes = {
  add: PropTypes.object.isRequired,
  regions: PropTypes.arrayOf(PropTypes.object).isRequired,
  subRegions: PropTypes.arrayOf(PropTypes.object).isRequired,
  held: PropTypes.bool.isRequired,
  unplaced: PropTypes.string.isRequired,
};

/**
 * The Add location form, in the panel (data-tabs-redesign-plan.md §6.5), with no confirm step. A place name and Look up
 * give a result box (coordinates and display name) and, in the background, the auto-detected Elevation, Bortle, sky
 * brightness and grid cell; "Enter coordinates instead" swaps to a name, latitude and longitude. Then Type, Light and
 * Tides worth shooting (as in Edit), the Overlooks water, Coastal tidal and Mist-prone checkboxes, and Region (enabled
 * regions only) with its Sub-region. Add location is disabled until there is a result or valid manual coordinates.
 * While this form's add is out it is held (fields read-only, everything else `aria-disabled`). An add left out by a
 * form since closed only holds the Add button.
 *
 * @param {object} props
 * @param {object} props.add the {@code useLocationAdd} result
 * @param {Array<object>} props.regions every region (only the enabled ones are offered)
 * @param {Array<object>} props.subRegions every SUB_REGION area
 * @param {() => void} props.onSubmit adds the location
 * @param {() => void} props.onCancel closes the form
 */
export default function LocationAddForm({ add, regions, subRegions, onSubmit, onCancel }) {
  const { form } = add;
  const held = add.saving;
  const busy = add.saving || add.pending === true;
  // A validation message sits under its field; only a refusal from the server (no field) sits under the form.
  const errorFor = (field) => (add.errorField === field ? add.error : '');
  const unplaced = add.errorField == null ? add.error : '';
  // The coordinates the drive point's lookup sorts by: the looked-up place, or the manual pair.
  const pin = form.manualEntry
    ? { lat: form.manualLat, lon: form.manualLon }
    : (form.geocodeResult ? { lat: form.geocodeResult.lat, lon: form.geocodeResult.lon } : null);

  // The message may be out of sight behind the pinned footer: bring it in, as the edit form does.
  const body = useShownError(add.error, add.errorField, 'location-add-error');
  useFocusOnSwitch(body, form.manualEntry);

  const footer = (
    <PanelFormFooter
      onCancel={onCancel}
      cancelDisabled={add.saving}
      cancelTestId="location-add-cancel"
      cancelClassName={`${textButtonClass} disabled:opacity-50`}
    >
      <button
        type="button"
        className={`btn-primary phone:min-h-11 ${heldButtonClass} aria-disabled:hover:bg-on`}
        onClick={onSubmit}
        disabled={!add.canSubmit && !held}
        aria-disabled={busy || undefined}
        data-testid="location-add-submit"
      >
        {busy ? 'Adding…' : 'Add location'}
      </button>
    </PanelFormFooter>
  );

  return (
    <PanelShell
      title="Add location"
      subtitle="Look up a place, then check the details."
      onClose={onCancel}
      testIdPrefix="location-panel"
      testId="location-add-panel"
      footer={footer}
    >
      <div ref={body} {...{ [PANEL_EDIT_FORM_ATTR]: '' }}>
        <div className={BLOCK}>
          {/* Functions, not components: nodes are reused, so Tab after a switch carries on here, not from the top. */}
          {form.manualEntry ? manualFields(add, held, errorFor) : lookupFields(add, held)}
        </div>

        <AddParking add={add} pin={pin} held={held} />

        <div className={BLOCK}>
          <LocationShootingFields
            values={form}
            held={held}
            onTypesChange={add.changeTypes}
            onLightChange={(next) => add.set('solarEventTypes', next)}
            onTidesChange={(next) => add.set('tideTypes', next)}
            tidesError={<FieldError message={errorFor('tides')} testId="location-add-error" />}
          />
          <AddToggles add={add} held={held} />
        </div>

        <div className={BLOCK}>
          <SeasonTicksField
            seasons={form.seasons}
            knownFor={form.knownFor}
            onSeasons={(next) => add.set('seasons', next)}
            onKnownFor={(next) => add.set('knownFor', next)}
            held={held}
            testIdPrefix="location-add"
          />
        </div>

        <AddRegionFields add={add} regions={regions} subRegions={subRegions} held={held} unplaced={unplaced} />
      </div>
    </PanelShell>
  );
}

LocationAddForm.propTypes = {
  add: PropTypes.object.isRequired,
  regions: PropTypes.arrayOf(PropTypes.object).isRequired,
  subRegions: PropTypes.arrayOf(PropTypes.object).isRequired,
  onSubmit: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
};
