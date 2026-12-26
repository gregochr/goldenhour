import { seen } from './appWiringMocks.jsx';
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import App from '../App.jsx';
import { getTodaysLight } from '../api/lightApi.js';

/**
 * `App` > `AppScreen` > the briefing provider: the home light and whether it is still outstanding (ux-findings-plan.md
 * F1). Without the second, a card prints one minute and then another when the light arrives.
 */

vi.mock('../components/WindowFirstShell.jsx', () => ({ default: () => null }));

describe('App — the home light', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/');
    localStorage.clear();
    localStorage.setItem('goldenhour_token', 'access');
    localStorage.setItem('goldenhour_refresh', 'refresh');
    localStorage.setItem('goldenhour_role', 'PRO_USER');
    seen.provider = null;
  });
  afterEach(cleanup);

  it('tells the provider the light is outstanding, then hands it the answer', async () => {
    let answer;
    getTodaysLight.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    await act(async () => { render(<App />); });
    expect(seen.provider.homeLightPending).toBe(true);
    expect(seen.provider.homeLight).toBeUndefined();

    const light = { label: 'Home', sunrise: '07:54', sunset: '15:52', civilDawn: '07:11', civilDusk: '16:34' };
    await act(async () => { answer(light); });
    expect(seen.provider.homeLightPending).toBe(false);
    expect(seen.provider.homeLight).toBe(light);
  });
});
