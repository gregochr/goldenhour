import React from 'react';
import PropTypes from 'prop-types';
import { GROUPS, countsShape } from './manageTabs.js';
import handNavFocus from './handNavFocus.js';
import TabCount from './TabCount.jsx';

/**
 * The Operations navigation from 1280px: every group and tab in a left sidebar.
 *
 * @param {object} props
 * @param {string} props.activeTab the tab showing
 * @param {object} props.counts the counts by tab value
 * @param {(tabValue: string) => void} props.onSelectTab chooses a tab
 */
export default function ManageSidebar({ activeTab, counts, onSelectTab }) {
  return (
    <nav
      ref={handNavFocus(activeTab)}
      aria-label="Operations sections"
      className="w-44 shrink-0 flex flex-col gap-4"
      data-testid="manage-sidebar"
    >
      {GROUPS.map((group) => (
        <div
          key={group.value}
          role="group"
          aria-labelledby={`manage-sidebar-heading-${group.value}`}
          className="flex flex-col gap-1"
          data-testid={`manage-sidebar-group-${group.value}`}
        >
          <p
            id={`manage-sidebar-heading-${group.value}`}
            className="text-kicker font-semibold text-ink-3 px-2"
          >
            {group.label}
          </p>
          {group.tabs.map((tab) => (
            <button
              key={tab.value}
              onClick={() => onSelectTab(tab.value)}
              aria-current={activeTab === tab.value ? 'page' : undefined}
              className={`flex items-center text-left px-2 py-1 text-sm rounded transition-colors border-l-2 ${
                activeTab === tab.value
                  ? 'text-on border-on bg-on/10 font-medium'
                  : 'text-ink-2 hover:text-ink border-transparent'
              }`}
              data-testid={`manage-tab-${tab.value}`}
            >
              {tab.label}
              <TabCount tab={tab.value} counts={counts} />
            </button>
          ))}
        </div>
      ))}
    </nav>
  );
}

ManageSidebar.propTypes = {
  activeTab: PropTypes.string.isRequired,
  counts: countsShape.isRequired,
  onSelectTab: PropTypes.func.isRequired,
};
