/** The `App` harness of the suites that open the real settings dialog, over `appApiMocks.js` and `appSettingsMocks.jsx`. */
import React from 'react';
import { vi, beforeEach, afterEach } from 'vitest';
import { render } from '@testing-library/react';
import App from '../App.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import { ukDateStrOffset } from '../utils/mapDates.js';
import {
  DERWENTWATER, holdIdle, noHomeSettings, oneWindowContext, releaseIdle, seedAuth, solarRows, stubAppData,
} from './appFixtures.js';

/** Signs a Pro reader in and renders `App` over the one-window shell context. */
export function renderSettingsApp() {
  seedAuth('PRO_USER');
  vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue(oneWindowContext());
  render(<App />);
}

/**
 * Registers the suite's `beforeEach` and `afterEach`. Call it once, at the top level of the file.
 *
 * @param {Function} [beforeRelease] a suite's own cleanup, run after the mocks are restored and before the idle hold ends
 */
export function installSettingsAppHarness(beforeRelease = () => {}) {
  beforeEach(() => {
    localStorage.clear();
    window.location.hash = '';
    // TOMORROW, by `App`'s own helper, so no assertion depends on the time of day the suite runs.
    stubAppData({
      forecasts: solarRows(DERWENTWATER, [ukDateStrOffset(1)]),
      locations: DERWENTWATER,
      settings: noHomeSettings('PRO_USER'),
    });
    holdIdle();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    beforeRelease();
    releaseIdle();
  });
}
