import React from 'react';
import PropTypes from 'prop-types';
import { MapScreenContext } from '../context/MapScreenContext.jsx';
import useAskChoiceSuperseded from '../hooks/useAskChoiceSuperseded.js';

/**
 * What the shell does for a `MapView` rendered alone: the real hook, over the handoff's nonce and the latest Ask
 * choice nonce, handed down on the map view's context.
 *
 * @param {object} props
 * @param {?{nonce: number}} props.planHandoff the map handoff, or null
 * @param {number} props.latest the latest Ask choice nonce issued
 * @param {React.ReactNode} props.children the `MapView`
 */
export default function AskOrderHost({ planHandoff, latest, children }) {
  const { overtakenNonce, overtake } = useAskChoiceSuperseded(planHandoff?.nonce ?? null, latest);
  const value = { open: true, askOvertaken: overtakenNonce, overtakeAsk: overtake };
  return <MapScreenContext.Provider value={value}>{children}</MapScreenContext.Provider>;
}

AskOrderHost.propTypes = {
  planHandoff: PropTypes.shape({ nonce: PropTypes.number }),
  latest: PropTypes.number.isRequired,
  children: PropTypes.node,
};
