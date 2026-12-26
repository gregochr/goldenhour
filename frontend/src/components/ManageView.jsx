import React, { useState, useCallback, useRef } from 'react';
import PropTypes from 'prop-types';
import ManagePhoneMenu from './manage/ManagePhoneMenu.jsx';
import ManageSidebar from './manage/ManageSidebar.jsx';
import ManageTabBars from './manage/ManageTabBars.jsx';
import ManagePane from './manage/ManagePane.jsx';
import { useIsMobile } from '../hooks/useIsMobile.js';
import { useIsWide } from '../hooks/useIsWide.js';
import { useManageTab, useFollowManageHash, useHeldManageLinks } from '../hooks/useManageTab.js';
import { useManageCounts } from '../hooks/useManageCounts.js';

/**
 * Management screen shell — routes to the active tab component. Exactly one navigation is
 * rendered: a section menu on phones, a left sidebar from 1280px, and the two-level tab bar
 * (group + sub-tab) in between. The content slot keeps one position in the tree in all three
 * layouts, so crossing a breakpoint never remounts the sub-view.
 *
 * @param {object}   props
 * @param {function} props.onComplete - Called after any change so other views refresh.
 */
export default function ManageView({ onComplete }) {
  const {
    initialTab, activeGroup, activeTab, setActiveTab, handleGroupChange, handleSelectTab,
    setActiveGroup, setActiveTabState,
  } = useManageTab();
  const [activeRunId, setActiveRunId] = useState(null);
  const clearActiveRun = useCallback(() => setActiveRunId(null), []);
  const isMobile = useIsMobile();
  const isWide = useIsWide();
  const rootRef = useRef(null);
  const { counts, handleLiveCount, handleWaitlistCount, handleAttentionCount } = useManageCounts({
    activeTab, initialTab, rootRef,
  });
  // After the counts' effects, as the listener was added before the split.
  useFollowManageHash(setActiveGroup, setActiveTabState);
  useHeldManageLinks(rootRef);

  let navigation = (
    <ManageTabBars
      activeGroup={activeGroup}
      activeTab={activeTab}
      counts={counts}
      onSelectGroup={handleGroupChange}
      onSelectTab={setActiveTab}
    />
  );
  if (isMobile) {
    navigation = <ManagePhoneMenu activeTab={activeTab} counts={counts} onSelectTab={handleSelectTab} />;
  } else if (isWide) {
    navigation = <ManageSidebar activeTab={activeTab} counts={counts} onSelectTab={handleSelectTab} />;
  }

  return (
    <div ref={rootRef} className={isWide && !isMobile ? 'flex items-start gap-6' : 'flex flex-col gap-4'}>
      {navigation}
      <ManagePane
        activeTab={activeTab}
        onComplete={onComplete}
        onAttentionCountChange={handleAttentionCount}
        onWaitlistCountChange={handleWaitlistCount}
        activeRunId={activeRunId}
        onActiveRunChange={setActiveRunId}
        onActiveRunClear={clearActiveRun}
        onLiveCountChange={handleLiveCount}
      />
    </div>
  );
}

ManageView.propTypes = {
  onComplete: PropTypes.func.isRequired,
};
