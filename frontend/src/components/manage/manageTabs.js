import PropTypes from 'prop-types';

/** The Operations tabs, grouped, in the order every layout shows them. */
export const GROUPS = [
  {
    value: 'runs',
    label: 'Runs',
    tabs: [
      { value: 'runs', label: 'Runs' },
      { value: 'models', label: 'Model Config' },
      { value: 'scheduler', label: 'Scheduler' },
      { value: 'traveldays', label: 'Travel Days' },
    ],
  },
  {
    value: 'places',
    label: 'Places',
    tabs: [
      { value: 'locations', label: 'Locations' },
      { value: 'regions', label: 'Regions' },
      { value: 'areas', label: 'Areas' },
      { value: 'tides', label: 'Tides' },
    ],
  },
  {
    value: 'people',
    label: 'People',
    tabs: [
      { value: 'users', label: 'Users' },
      { value: 'waitlist', label: 'Waitlist' },
    ],
  },
  {
    value: 'testing',
    label: 'Testing',
    tabs: [
      { value: 'skyeval', label: 'Sky Eval' },
      { value: 'hottopics', label: 'Hot Topics' },
      { value: 'warnings', label: 'Warnings' },
      { value: 'rewind', label: 'Rewind' },
    ],
  },
];

/** The group a tab belongs to, or undefined for a value that is not a tab. */
export function groupOfTab(tabValue) {
  return GROUPS.find((g) => g.tabs.some((t) => t.value === tabValue));
}

/** Whether a tab has a count to show: a number above zero. */
export function hasCount(counts, tabValue) {
  return counts[tabValue] > 0;
}

/** The counts the navigation shows, by tab value; null is a count not read yet. */
export const countsShape = PropTypes.shape({
  waitlist: PropTypes.number,
  locations: PropTypes.number,
  runs: PropTypes.number,
});
