import React from 'react';
import PropTypes from 'prop-types';
import { GROUPS, countsShape } from './manageTabs.js';
import handNavFocus from './handNavFocus.js';
import TabCount from './TabCount.jsx';

/**
 * The Operations navigation between the phone and 1280px: a bar of groups over the chosen group's tabs.
 *
 * @param {object} props
 * @param {string} props.activeGroup the group showing
 * @param {string} props.activeTab the tab showing
 * @param {object} props.counts the counts by tab value
 * @param {(groupValue: string) => void} props.onSelectGroup chooses a group, and its first tab
 * @param {(tabValue: string) => void} props.onSelectTab chooses a tab of the group showing
 */
export default function ManageTabBars({ activeGroup, activeTab, counts, onSelectGroup, onSelectTab }) {
  const currentGroup = GROUPS.find((g) => g.value === activeGroup);
  return (
    <>

      {/* Group tabs */}
      <div
        ref={handNavFocus(activeTab)}
        className="flex flex-wrap gap-x-6 gap-y-2 border-b border-line"
        data-testid="manage-group-bar"
      >
        {GROUPS.map((group) => (
          <button
            key={group.value}
            onClick={() => onSelectGroup(group.value)}
            className={`pb-2 text-sm font-semibold transition-colors border-b-2 ${
              activeGroup === group.value
                ? 'text-on border-on'
                : 'text-ink-2 hover:text-ink border-transparent'
            }`}
            data-testid={`manage-group-${group.value}`}
          >
            {group.label}
            {group.value === 'people' && (
              <TabCount tab="waitlist" counts={counts} testId="waitlist-group-badge" />
            )}
          </button>
        ))}
      </div>

      {/* Sub-tabs */}
      <div ref={handNavFocus(activeTab)} className="flex flex-wrap gap-x-5 gap-y-2" data-testid="manage-tab-bar">
        {currentGroup.tabs.map((tab) => (
          <button
            key={tab.value}
            onClick={() => onSelectTab(tab.value)}
            className={`pb-1.5 text-xs font-medium transition-colors border-b-2 ${
              activeTab === tab.value
                ? 'text-ink border-ink-2'
                : 'text-ink-3 hover:text-ink-2 border-transparent'
            }`}
            data-testid={`manage-tab-${tab.value}`}
          >
            {tab.label}
            <TabCount tab={tab.value} counts={counts} />
          </button>
        ))}
      </div>
    </>
  );
}

ManageTabBars.propTypes = {
  activeGroup: PropTypes.string.isRequired,
  activeTab: PropTypes.string.isRequired,
  counts: countsShape.isRequired,
  onSelectGroup: PropTypes.func.isRequired,
  onSelectTab: PropTypes.func.isRequired,
};
