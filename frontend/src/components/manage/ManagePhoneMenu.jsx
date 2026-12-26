import React from 'react';
import PropTypes from 'prop-types';
import { GROUPS, countsShape, hasCount } from './manageTabs.js';
import handNavFocus from './handNavFocus.js';

/** A tab's name with its count in brackets, for the phone menu's options. */
function tabLabelWithCount(tab, counts) {
  return hasCount(counts, tab.value) ? `${tab.label} (${counts[tab.value]})` : tab.label;
}

/**
 * The Operations navigation on a phone: one section menu, with each group as an {@code optgroup}.
 *
 * @param {object} props
 * @param {string} props.activeTab the tab showing
 * @param {object} props.counts the counts by tab value
 * @param {(tabValue: string) => void} props.onSelectTab chooses a tab
 */
export default function ManagePhoneMenu({ activeTab, counts, onSelectTab }) {
  return (
    <div ref={handNavFocus(activeTab)}>
      <label htmlFor="manage-section-select" className="sr-only">Section</label>
      <select
        id="manage-section-select"
        className="field max-[639px]:min-h-11"
        value={activeTab}
        onChange={(e) => onSelectTab(e.target.value)}
        data-testid="manage-section-select"
      >
        {GROUPS.map((group) => (
          <optgroup key={group.value} label={group.label}>
            {group.tabs.map((tab) => (
              <option key={tab.value} value={tab.value}>
                {tabLabelWithCount(tab, counts)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}

ManagePhoneMenu.propTypes = {
  activeTab: PropTypes.string.isRequired,
  counts: countsShape.isRequired,
  onSelectTab: PropTypes.func.isRequired,
};
