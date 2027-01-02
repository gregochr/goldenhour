import PropTypes from 'prop-types';

/** One group of the table; {@code tabs} maps each tab's value to its label, in the order shown. */
const group = (value, label, tabs) => ({
  value, label, tabs: Object.entries(tabs).map(([tab, name]) => ({ value: tab, label: name })),
});

/** The Operations tabs, grouped, in the order every layout shows them. */
export const GROUPS = [
  group('runs', 'Runs', { runs: 'Runs', models: 'Model Config', scheduler: 'Scheduler', traveldays: 'Travel Days' }),
  group('places', 'Places', { locations: 'Locations', regions: 'Regions', areas: 'Areas', seasons: 'Seasons', tides: 'Tides' }),
  group('people', 'People', { users: 'Users', waitlist: 'Waitlist' }),
  group('testing', 'Testing', { skyeval: 'Sky Eval', hottopics: 'Hot Topics', warnings: 'Warnings', rewind: 'Rewind' }),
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
