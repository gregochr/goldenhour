import React from 'react';
import PropTypes from 'prop-types';
import { countsShape, hasCount } from './manageTabs.js';

const WAITLIST_BADGE_CLASSES =
  'ml-1.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 text-kicker font-semibold rounded-full bg-on/20 text-on';

/** The Locations sub-tab's count of places that need attention: plain amber text after the label, not a pill. */
const ATTENTION_BADGE_CLASSES =
  'ml-1.5 text-meta font-semibold text-caution';

/** The live count beside Runs: tide text after the label, not a pill (the same shape as the Locations count). */
const LIVE_COUNT_CLASSES = 'ml-1.5 text-meta font-semibold text-tide';

const BADGES = {
  waitlist: { className: WAITLIST_BADGE_CLASSES, testId: 'waitlist-count-badge' },
  locations: { className: ATTENTION_BADGE_CLASSES, testId: 'locations-attention-badge' },
  runs: { className: LIVE_COUNT_CLASSES, testId: 'runs-live-count', spoken: ' running' },
};

/**
 * The count after a tab's name in the sidebar and the tab bars, or nothing when there is none to show.
 *
 * @param {object} props
 * @param {string} props.tab the tab whose count it is
 * @param {object} props.counts the counts by tab value
 * @param {string} [props.testId] a test id in place of the tab's own, for the People group's copy of the waitlist count
 */
export default function TabCount({ tab, counts, testId = undefined }) {
  if (!hasCount(counts, tab)) return null;
  const badge = BADGES[tab];
  return (
    <span className={badge.className} data-testid={testId ?? badge.testId}>
      {counts[tab]}
      {badge.spoken && <span className="sr-only">{badge.spoken}</span>}
    </span>
  );
}

TabCount.propTypes = {
  tab: PropTypes.string.isRequired,
  counts: countsShape.isRequired,
  testId: PropTypes.string,
};
