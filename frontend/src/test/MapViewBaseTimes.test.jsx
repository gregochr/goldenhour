/**
 * The Map's window time (ux-findings-plan.md F1): the base's in the header and menu with no place selected, the selected
 * place's own with one, and the base's again once it closes.
 *
 * <p>What breaks if these fail: the card and the map header print different minutes for one window; home's minute prints
 * while an away light loads; closing a place leaves its time on the header.
 */
import { describe, it, expect } from 'vitest';
import { act, screen, fireEvent } from '@testing-library/react';
import './mapViewMocks.jsx';
import { installGlanceHooks } from './mapViewGlanceHarness.jsx';
import { TODAY } from './mapViewGlanceFixtures.js';

const { renderMap } = installGlanceHooks();

const BASE = { light: { days: [{ date: TODAY, sunrise: '08:28', sunset: '16:14' }] }, pending: false };
const pillTime = () => screen.getByTestId('wf-win-pill').querySelector('.wf-win-time')?.textContent ?? null;
const door = {
  source: 'plan', eventType: 'SUNSET', date: TODAY, region: null, minRating: null, limitMinutes: null,
  locationName: 'Tynemouth', nonce: 1,
};

describe('the Map\'s window time', () => {
  it('prints the base\'s time, not the served 16:12, with no place selected', async () => {
    await renderMap({ baseLight: BASE });
    expect(pillTime()).toBe('16:14');
    expect(screen.getByTestId('wf-win-pill')).toHaveAccessibleName(expect.stringContaining('16:14'));
  });

  it('keeps the served time with no base (no postcode, or the light failed)', async () => {
    await renderMap({ baseLight: { light: undefined, pending: false } });
    expect(pillTime()).toBe('16:12');
  });

  it('prints no time while the base light loads, on the control and in its name', async () => {
    await renderMap({ baseLight: { light: undefined, pending: true } });
    expect(pillTime()).toBeNull();
    expect(screen.getByTestId('wf-win-pill')).not.toHaveAccessibleName(expect.stringMatching(/16:1|undefined/));
  });

  it('prints the selected place\'s own time, and the base\'s again when it closes', async () => {
    const view = await renderMap({ baseLight: BASE, planHandoff: door });
    // The fixtures' own forecast row sets at 16:12: the place's minute, not the base's.
    expect(pillTime()).toBe('16:12');
    await act(async () => { fireEvent.keyDown(screen.getByTestId('wf-map-pane'), { key: 'Escape' }); });
    expect(pillTime()).toBe('16:14');
    await view.again({ planHandoff: null });
    expect(pillTime()).toBe('16:14');
  });
});
