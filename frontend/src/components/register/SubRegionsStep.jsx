import React from 'react';
import PropTypes from 'prop-types';
import SubRegionStepCard from '../subregions/SubRegionStepCard.jsx';
import { SUB_REGIONS_KICKER } from '../../utils/registerSteps.js';
import { subRegionChoice } from './registerPropTypes.js';

/**
 * The sub-region picker as a registration step. The page draws it only once {@code useRegisterSubRegions}
 * holds the server's answer.
 */
export default function SubRegionsStep({ choice, onBack }) {
  const {
    state, selected, choose, save, error, busy,
  } = choice;

  return (
    <SubRegionStepCard
      state={state}
      selected={selected}
      onChange={choose}
      kicker={SUB_REGIONS_KICKER}
      sub={`Pick up to ${state.limit} areas. You'll see forecast ratings for every location inside them.`}
      onContinue={save}
      onBack={onBack}
      error={error}
      busy={busy}
      testIdPrefix="sub-regions-step"
    />
  );
}

SubRegionsStep.propTypes = {
  choice: subRegionChoice.isRequired,
  onBack: PropTypes.func.isRequired,
};
