import PropTypes from 'prop-types';
import PanelShell from '../data/PanelShell.jsx';
import { PANEL_EDIT_FORM_ATTR } from '../../hooks/usePanelEscape.js';
import PanelFormFooter from '../data/PanelFormFooter.jsx';
import useRegionForm from '../../hooks/useRegionForm.js';
import useShownError, { ERROR_SCROLL_MARGIN } from '../../hooks/useShownError.js';
import { inputClass, labelClass } from '../users/userFormClasses.js';
import { heldButtonClass, heldFieldClass } from '../locations/LocationFormParts.jsx';

const TITLES = { add: 'Add region', rename: 'Rename region', base: 'Edit base' };

/** The base town: a name and its coordinates. Enter in any of the three saves. */
function BaseTownFields({ baseName, setBaseName, baseLat, setBaseLat, baseLon, setBaseLon, onEnter, held }) {
  return (
    <fieldset className="flex flex-col gap-2" data-testid="region-base-fields">
      <legend className={labelClass}>Base town — the origin This week can plan from</legend>
      <p className="text-xs text-ink-3">
        The town a visitor would stay in, not the region&apos;s centre — a centroid is often offshore, and every
        drive time would then measure a journey nobody can make. Leave all three blank and the region cannot be
        an origin. Changing the coordinates discards this region&apos;s stored drive times; the nightly job
        recalculates them.
      </p>
      <input
        id="region-base-name"
        type="text"
        className={heldFieldClass(inputClass, held)}
          readOnly={held}
        placeholder="Base town, e.g. Keswick"
        aria-label="Base town name"
        value={baseName}
        onChange={(e) => setBaseName(e.target.value)}
        onKeyDown={onEnter}
        data-testid="region-base-name-input"
      />
      <div className="flex gap-2 max-[639px]:flex-col">
        <input
          id="region-base-lat"
          type="text"
          inputMode="decimal"
          className={heldFieldClass(inputClass, held)}
          readOnly={held}
          placeholder="Latitude, e.g. 54.6013"
          aria-label="Base latitude"
          value={baseLat}
          onChange={(e) => setBaseLat(e.target.value)}
          onKeyDown={onEnter}
          data-testid="region-base-lat-input"
        />
        <input
          id="region-base-lon"
          type="text"
          inputMode="decimal"
          className={heldFieldClass(inputClass, held)}
          readOnly={held}
          placeholder="Longitude, e.g. -3.1347"
          aria-label="Base longitude"
          value={baseLon}
          onChange={(e) => setBaseLon(e.target.value)}
          onKeyDown={onEnter}
          data-testid="region-base-lon-input"
        />
      </div>
    </fieldset>
  );
}

BaseTownFields.propTypes = {
  baseName: PropTypes.string.isRequired,
  setBaseName: PropTypes.func.isRequired,
  baseLat: PropTypes.string.isRequired,
  setBaseLat: PropTypes.func.isRequired,
  baseLon: PropTypes.string.isRequired,
  setBaseLon: PropTypes.func.isRequired,
  onEnter: PropTypes.func.isRequired,
  held: PropTypes.bool.isRequired,
};

/**
 * The panel body for Add region, Rename and Edit base (plan §5.4): one purpose each, a pinned Cancel / Save footer.
 * The fields and what each form sends are in {@code useRegionForm}.
 *
 * @param {object} props
 * @param {'add'|'rename'|'base'} props.mode which form
 * @param {object} [props.region] the region being edited (rename, base)
 * @param {() => void} props.onClose closes the whole panel
 * @param {() => void} props.onCancel back to the region (or closes Add region)
 * @param {(saved: object|null) => (Promise<void>|void)} props.onSaved told after a successful save, with the saved
 *   region the server returned (add) so the new one can be selected
 * @param {() => Promise<void>} props.onRefresh re-reads the region list
 */
export default function RegionForm({ mode, region = undefined, onClose, onCancel, onSaved, onRefresh }) {
  const {
    name, setName, baseName, setBaseName, baseLat, setBaseLat, baseLon, setBaseLon, saving, held, error, nameForm,
    saveDisabled, handleSave,
  } = useRegionForm({ mode, region, onSaved, onRefresh });

  const body = useShownError(error, null, 'region-form-error');
  const onEnter = (e) => { if (e.key === 'Enter') void handleSave(); };

  const footer = (
    <PanelFormFooter onCancel={onCancel} cancelDisabled={saving} cancelTestId="region-form-cancel">
      <button
        type="button"
        className={`btn-primary max-[639px]:min-h-11 ${heldButtonClass} aria-disabled:hover:bg-on`}
        onClick={handleSave}
        disabled={saveDisabled}
        aria-disabled={saving || undefined}
        data-testid="save-region-btn"
      >
        {saving ? 'Saving…' : 'Save'}
      </button>
    </PanelFormFooter>
  );

  return (
    <PanelShell
      title={TITLES[mode]}
      subtitle={mode === 'add' ? null : region.name}
      onClose={onClose}
      testIdPrefix="region-panel"
      testId={`region-form-${mode}`}
      footer={footer}
    >
      <div ref={body} className="flex flex-col gap-4 px-[18px] py-4 max-[639px]:px-4" {...{ [PANEL_EDIT_FORM_ATTR]: '' }}>
        {nameForm && (
          <div>
            <label htmlFor="region-name" className={labelClass}>Region name</label>
            <input
              id="region-name"
              type="text"
              autoComplete="off"
              className={heldFieldClass(inputClass, held)}
              readOnly={held}
              placeholder="e.g. Northumberland"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={onEnter}
              data-testid="region-name-input"
            />
          </div>
        )}

        {mode === 'base' && (
          <BaseTownFields
            baseName={baseName}
            setBaseName={setBaseName}
            baseLat={baseLat}
            setBaseLat={setBaseLat}
            baseLon={baseLon}
            setBaseLon={setBaseLon}
            onEnter={onEnter}
            held={held}
          />
        )}

        {error && (
          <p className={`text-xs text-danger ${ERROR_SCROLL_MARGIN}`} role="alert" data-testid="region-form-error">{error}</p>
        )}
      </div>
    </PanelShell>
  );
}

RegionForm.propTypes = {
  mode: PropTypes.oneOf(['add', 'rename', 'base']).isRequired,
  region: PropTypes.object,
  onClose: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
  onSaved: PropTypes.func.isRequired,
  onRefresh: PropTypes.func.isRequired,
};
