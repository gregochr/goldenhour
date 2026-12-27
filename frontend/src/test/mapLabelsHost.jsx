import React from 'react';
import MapLabels from '../components/map/MapLabels.jsx';
import { rampFor } from '../utils/scoreRamp.js';

/** The ramp's `hex`, as `MapCanvasLayers` passes it to the labels (the theme's; dark here). */
const DARK_HEX = rampFor('dark').hex;

/**
 * `MapLabels` as its host renders it (Fell F4a): the labels take the ramp's `hex` as a REQUIRED prop now, with no
 * default, so these tests mount it through this wrapper, whose `rampHex` the test's own props override.
 *
 * @param {object} props the props `MapLabels` takes
 * @returns {React.ReactElement} the labels with the dark ramp unless the test names its own
 */
export default function MapLabelsHost(props) {
  return <MapLabels rampHex={DARK_HEX} {...props} />;
}
