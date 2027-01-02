import React from 'react';
import PropTypes from 'prop-types';
import { useWarnings } from '../context/WarningsContext.jsx';
import { ServedWarningFooter, WarningChips } from './WarningChip.jsx';

/**
 * The source line a window's warnings owe, or the stale admission alone. Nothing while the feature is off.
 *
 * @param {object} props
 * @param {object[]} props.warnings the window's warnings, from {@code warningsForWindow}
 * @param {string} [props.attribution] the line to print instead of the response's (the map's place panel)
 */
export function WarningCredit({ warnings, attribution = undefined }) {
  const served = useWarnings();
  if (!served.enabled) return null;
  return <ServedWarningFooter showAttribution={warnings.length > 0} attribution={attribution} />;
}

WarningCredit.propTypes = {
  warnings: PropTypes.arrayOf(PropTypes.object).isRequired,
  attribution: PropTypes.string,
};

/**
 * A window's warning chips with the source line under them: what the map callout shows. Prints nothing while the
 * feature is off, and nothing for a window with no warning unless the feed is stale (then only the stale line).
 *
 * @param {object} props
 * @param {object[]} props.warnings the window's warnings, from {@code warningsForWindow}
 * @param {string} [props.testId] the group's test id
 * @param {string} [props.className] extra classes for the wrapper
 * @param {string} [props.attribution] the credit line, where it is not the response's
 * @param {boolean} [props.credit] false where the caller draws {@link WarningCredit} further down itself
 */
export default function WarningStrip({
  warnings, testId = 'warning-chips', className = '', credit = true, attribution = undefined,
}) {
  const served = useWarnings();
  if (!served.enabled) return null;
  if (warnings.length === 0 && !(credit && served.stale)) return null;
  return (
    <div data-testid="warning-strip" className={`flex flex-col gap-1 ${className}`}>
      <WarningChips warnings={warnings} href={served.metOfficeUrl} testId={testId} />
      {credit && <WarningCredit warnings={warnings} attribution={attribution} />}
    </div>
  );
}

WarningStrip.propTypes = {
  warnings: PropTypes.arrayOf(PropTypes.object).isRequired,
  testId: PropTypes.string,
  className: PropTypes.string,
  credit: PropTypes.bool,
  attribution: PropTypes.string,
};
