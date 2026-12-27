import PropTypes from 'prop-types';
import StaleNote from '../shared/StaleNote.jsx';
import PanelShell from '../data/PanelShell.jsx';
import PanelSection from '../data/PanelSection.jsx';
import KvList from '../data/KvList.jsx';
import LocationFailureBox from './LocationFailureBox.jsx';
import LocationNoteSection from './LocationNoteSection.jsx';
import LocationTidesSection from './LocationTidesSection.jsx';
import { textButtonClass } from '../users/userFormClasses.js';
import { driveFlagText } from '../../utils/unroutableLocations.js';
import {
  NO_VALUE, bortleBlurb, coordinatesText, isSeascape, lightWords, locationMeta, tideWords, typeWords,
} from '../../utils/locationAdmin.js';

/** Yes or No for a flag, an em dash for one the server did not send. */
function yesNo(flag) {
  if (flag == null) return null;
  return flag ? 'Yes' : 'No';
}

/** A figure with its unit, or null (which the list reads as an em dash). */
function withUnit(value, unit) {
  return value == null ? null : `${value} ${unit}`;
}

/**
 * The Place section's rows. Drive to sits before Elevation; the floor and tide point are added only when held. Drive
 * to's Edit is drawn only when {@code onEdit} is given.
 */
function placeItems(location, onEdit) {
  const place = [
    { label: 'Region', value: location.region?.name },
    { label: 'Sub-region', value: location.subRegionName },
    { label: 'Coordinates', value: coordinatesText(location.lat, location.lon), mono: true, testId: 'location-coordinates' },
    { label: 'Elevation', value: withUnit(location.elevationMetres, 'm'), mono: true },
    {
      label: 'Grid cell',
      value: location.gridLat != null && location.gridLng != null ? `${location.gridLat}, ${location.gridLng}` : null,
      mono: true,
    },
  ];
  if (location.drivePointName) {
    // Drive times are measured to this place, not to the pin (reach-scoped-card-plan R1c). Edit opens the form, whose
    // Drive point field is the lookup.
    place.splice(3, 0, {
      label: 'Drive to',
      testId: 'location-drive-to',
      value: (
        <span className="flex flex-wrap items-center gap-2">
          <span data-testid="location-drive-to-name">{location.drivePointName}</span>
          {onEdit && (
            <button
              type="button"
              className={`${textButtonClass} py-0 text-xs`}
              onClick={onEdit}
              data-testid="location-drive-to-edit"
            >
              Edit
            </button>
          )}
        </span>
      ),
    });
  }
  if (location.valleyFloorMetres != null) {
    place.push({
      label: 'Valley floor',
      value: `${location.valleyFloorMetres} m at ${coordinatesText(location.valleyFloorLat, location.valleyFloorLng) ?? NO_VALUE}`,
      mono: true,
      testId: 'location-valley-floor',
    });
  }
  if (location.tideLat != null && location.tideLng != null) {
    place.push({
      label: 'Tide point',
      value: coordinatesText(location.tideLat, location.tideLng),
      mono: true,
      testId: 'location-tide-point',
    });
  }
  return place;
}

/** Turning a location on or off, which happens here and nowhere else. One button serves both, so focus stays. */
function LocationActions({ location, toggling, toggleError, onToggle }) {
  return (
    <PanelSection label="Location actions" testId="location-actions">
      <div className="flex items-center justify-between gap-4 py-2">
        <div className="min-w-0">
          <p className="text-ctl text-ink">{location.enabled ? 'Turn off' : 'Turn on'}</p>
          {location.enabled && (
            <p className="text-xs text-ink-2">Left out of forecast runs until you turn it back on.</p>
          )}
        </div>
        <button
          type="button"
          className="btn-secondary shrink-0 text-xs max-[639px]:min-h-11 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
          onClick={() => { if (!toggling) onToggle(location); }}
          aria-disabled={toggling || undefined}
          data-testid={`toggle-enabled-${location.id}`}
        >
          {location.enabled ? 'Turn off' : 'Turn on'}
        </button>
      </div>
      {toggleError && (
        <p role="alert" className="mt-1 text-xs text-danger" data-testid="location-toggle-error">{toggleError}</p>
      )}
    </PanelSection>
  );
}

LocationActions.propTypes = {
  location: PropTypes.object.isRequired,
  toggling: PropTypes.bool,
  toggleError: PropTypes.string,
  onToggle: PropTypes.func.isRequired,
};

/**
 * The location view panel (data-tabs-redesign-plan.md §6.2), sections in order: the failure box (when the failure
 * tracking has touched the place), Shooting (with Edit), Place, Getting there (the access note), Sky, Tides
 * (seascapes only) and Location actions. While the note's form is open, neither Edit that would replace the panel with
 * the location form is drawn.
 * Turning on and off happens here and nowhere else; a refused change has already reverted in the parent, and the
 * server's sentence shows under the action.
 *
 * @param {object} props
 * @param {object} props.location the location as the list holds it (with any optimistic on/off applied)
 * @param {object} [props.failureLocation] the stored location (no optimistic flip) the failure box describes, so a
 *   Turn on in flight never makes it read as an enabled place with failures; defaults to {@code location}
 * @param {() => void} props.onClose closes the panel
 * @param {() => void} props.onEdit opens the edit form
 * @param {(location: object) => void} props.onToggle turns the location on or off
 * @param {boolean} props.toggling a toggle is in flight
 * @param {string} props.toggleError the server's sentence for the last refused toggle of this location
 * @param {boolean} props.resetting a failure reset for this location is in flight
 * @param {string|null} props.resetError the server's sentence for the last refused reset
 * @param {(fallback: string) => void} props.onReset resets the failure count (or turns an auto-disabled place back on)
 * @param {object|null} [props.unroutable] admin-only: the served "no route" row for this place, or null
 * @param {boolean} [props.noteEditing] the access note's form is open
 * @param {() => void} [props.onNoteEditStart] opens it
 * @param {() => void} [props.onNoteEditEnd] closes it
 */
export default function LocationPanel({
  location, failureLocation = undefined, onClose, onEdit, onToggle, toggling, toggleError, resetting, resetError,
  onReset, unroutable = null, noteEditing = false, onNoteEditStart = () => {}, onNoteEditEnd = () => {},
}) {
  const seascape = isSeascape(location);
  const bortle = location.bortleClass;
  return (
    <PanelShell
      title={location.name}
      subtitle={locationMeta(location)}
      onClose={onClose}
      testIdPrefix="location-panel"
      testId="location-view-panel"
    >
      <StaleNote placeKey={`location:${location.id}`} />
      <LocationFailureBox location={failureLocation ?? location} pending={resetting} error={resetError} onReset={onReset} />

      {unroutable && (
        <PanelSection label="Drive point" testId="location-drive-flag">
          <p className="text-ctl text-ink" data-testid="location-drive-flag-text">
            {driveFlagText(unroutable)}
          </p>
          <p className="mt-1 text-xs text-ink-2">
            Drive times from homes and region bases are measured to the coordinates below, and some of them could
            not be routed there.
          </p>
        </PanelSection>
      )}

      <PanelSection
        label="Shooting"
        testId="location-shooting"
        action={noteEditing ? null : (
          <button type="button" className={`${textButtonClass} py-0 text-xs`} onClick={onEdit} data-testid={`edit-location-${location.id}`}>
            Edit
          </button>
        )}
      >
        <KvList
          items={[
            { label: 'Type', value: typeWords(location.locationType) },
            { label: 'Light', value: lightWords(location.solarEventType) },
            { label: 'Tides', value: tideWords(location.tideType) },
            { label: 'Mist-prone', value: location.mistProne === true ? 'Yes' : 'No', testId: 'location-mist-prone' },
          ]}
        />
      </PanelSection>

      <PanelSection label="Place" testId="location-place">
        <KvList items={placeItems(location, noteEditing ? null : onEdit)} />
      </PanelSection>

      <LocationNoteSection
        location={location}
        editing={noteEditing}
        onEditStart={onNoteEditStart}
        onEditEnd={onNoteEditEnd}
      />

      <PanelSection label="Sky" testId="location-sky">
        <KvList
          items={[
            {
              label: 'Bortle',
              testId: 'location-bortle',
              value: bortle == null ? null : (
                <>
                  <span className="tabular-nums text-row">{bortle}</span>
                  <span className="ml-2 text-ink-2">{bortleBlurb(bortle)}</span>
                </>
              ),
            },
            { label: 'Sky brightness', value: withUnit(location.skyBrightnessSqm, 'SQM'), mono: true },
            { label: 'Overlooks water', value: yesNo(location.overlooksWater) },
            { label: 'Coastal tidal', value: yesNo(location.coastalTidal) },
          ]}
        />
      </PanelSection>

      {seascape && <LocationTidesSection key={location.id} location={location} />}

      <LocationActions location={location} toggling={toggling} toggleError={toggleError} onToggle={onToggle} />
    </PanelShell>
  );
}

LocationPanel.propTypes = {
  location: PropTypes.object.isRequired,
  failureLocation: PropTypes.object,
  onClose: PropTypes.func.isRequired,
  onEdit: PropTypes.func.isRequired,
  onToggle: PropTypes.func.isRequired,
  toggling: PropTypes.bool,
  toggleError: PropTypes.string,
  resetting: PropTypes.bool,
  resetError: PropTypes.string,
  onReset: PropTypes.func.isRequired,
  unroutable: PropTypes.object,
  noteEditing: PropTypes.bool,
  onNoteEditStart: PropTypes.func,
  onNoteEditEnd: PropTypes.func,
};
