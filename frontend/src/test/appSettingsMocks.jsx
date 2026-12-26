/**
 * What the suites that open the real settings dialog through `App` mock on top of `appApiMocks.js`: the account and
 * sub-region APIs the dialog reads, and the Map pane cut down to the one control those suites drive. The pane carries the
 * accessible name its real counterpart has, so a test reads as the reader's route; its test-ids say it is a stand-in.
 */
import React from 'react';
import { vi } from 'vitest';

vi.mock('../api/accountApi.js', () => ({ deleteAccount: vi.fn() }));
vi.mock('../api/subRegionApi.js', () => ({
  getSubRegions: vi.fn().mockResolvedValue({
    enforced: false, limit: 3, picks: [], options: [], suggested: [], status: 'FIRST_CHOICE',
  }),
  saveSubRegions: vi.fn(),
}));
vi.mock('../components/WindowFirstMapPane.jsx', () => ({
  default: ({ onOpenSettings, handoff }) => (
    <div data-testid="map-pane-stub">
      {/* What `App` handed the pane as its door, so a test reads the payload straight off it. */}
      <output data-testid="stub-handoff">{handoff ? JSON.stringify(handoff) : ''}</output>
      <button type="button" data-testid="stub-home-control" onClick={() => onOpenSettings?.()}>
        Set your home postcode in Settings
      </button>
    </div>
  ),
}));
