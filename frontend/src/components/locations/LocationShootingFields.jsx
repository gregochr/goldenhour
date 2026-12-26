import PropTypes from 'prop-types';
import { Field, ToggleGroup } from './LocationFormParts.jsx';
import { LOCATION_TYPES, TIDE_TYPES } from '../../utils/locationEdit.js';
import { LIGHT_TOKENS } from '../../utils/locationAdmin.js';

const LIGHT_OPTIONS = LIGHT_TOKENS.map((t) => ({ value: t.value, label: t.word }));
const TIDE_OPTIONS = TIDE_TYPES.map((t) => ({ value: t.value, label: t.fullLabel }));

/**
 * What a location is shot for, the same in Add and Edit: Type, Light and Tides worth shooting, each a multi-select
 * whose last choice is sticky. Tides are off until the types include SEASCAPE. Each form draws its own error lines.
 *
 * @param {object} props
 * @param {{locationTypes: string[], solarEventTypes: string[], tideTypes: string[]}} props.values the form's values
 * @param {boolean} props.held a save is out: every option is `aria-disabled` and its press ignored
 * @param {(next: string[]) => void} props.onTypesChange
 * @param {(next: string[]) => void} props.onLightChange
 * @param {(next: string[]) => void} props.onTidesChange
 * @param {import('react').ReactNode} [props.typesError] the Type error line, if the form has one
 * @param {import('react').ReactNode} props.tidesError the Tides error line
 */
export default function LocationShootingFields({
  values, held, onTypesChange, onLightChange, onTidesChange, typesError = null, tidesError,
}) {
  return (
    <>
      <Field label="Type">
        <ToggleGroup
          label="Type"
          options={LOCATION_TYPES}
          selected={values.locationTypes}
          onChange={onTypesChange}
          testIdPrefix="type-chip"
          held={held}
        />
        {typesError}
      </Field>
      <Field label="Light">
        <ToggleGroup
          label="Light"
          options={LIGHT_OPTIONS}
          selected={values.solarEventTypes}
          onChange={onLightChange}
          variant="tint"
          testIdPrefix="solar-chip"
          held={held}
        />
      </Field>
      <Field label="Tides worth shooting" hint="Seascapes need at least one.">
        <ToggleGroup
          label="Tides worth shooting"
          options={TIDE_OPTIONS}
          selected={values.tideTypes}
          onChange={onTidesChange}
          variant="tint"
          disabled={!values.locationTypes.includes('SEASCAPE')}
          testIdPrefix="tide-chip"
          held={held}
        />
        {tidesError}
      </Field>
    </>
  );
}

LocationShootingFields.propTypes = {
  values: PropTypes.shape({
    locationTypes: PropTypes.arrayOf(PropTypes.string).isRequired,
    solarEventTypes: PropTypes.arrayOf(PropTypes.string).isRequired,
    tideTypes: PropTypes.arrayOf(PropTypes.string).isRequired,
  }).isRequired,
  held: PropTypes.bool.isRequired,
  onTypesChange: PropTypes.func.isRequired,
  onLightChange: PropTypes.func.isRequired,
  onTidesChange: PropTypes.func.isRequired,
  typesError: PropTypes.node,
  tidesError: PropTypes.node.isRequired,
};
