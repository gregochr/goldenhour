import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import './manageViewMocks.js';
import { resetWorld, pane } from './manageViewStubs.jsx';
import ManagePane from '../components/manage/ManagePane.jsx';
import { GROUPS } from '../components/manage/manageTabs.js';

const draw = (activeTab) => render(
  <ManagePane
    activeTab={activeTab}
    onComplete={vi.fn()}
    onAttentionCountChange={vi.fn()}
    onWaitlistCountChange={vi.fn()}
    activeRunId={null}
    onActiveRunChange={vi.fn()}
    onActiveRunClear={vi.fn()}
    onLiveCountChange={vi.fn()}
  />,
);

describe('ManagePane', () => {
  beforeEach(() => resetWorld());
  afterEach(() => vi.unstubAllGlobals());

  it.each(GROUPS.flatMap((g) => g.tabs.map((t) => t.value)))('has a pane for %s', (tab) => {
    draw(tab);
    expect(screen.getByTestId('probe').dataset.tab).toBe(tab);
  });

  it.each(['nonsense', '', 'constructor', 'toString', '__proto__', 'hasOwnProperty'])(
    'draws an empty pane, without throwing, for %j',
    (tab) => {
      draw(tab);
      expect(pane().outerHTML).toBe('<div class="min-w-0 flex-1 animate-popup-refresh w-full"></div>');
    },
  );
});
