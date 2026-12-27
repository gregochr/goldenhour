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
import { mapViewState } from './mapViewMocks.jsx';
import { TODAY, locations, heatProp } from './mapViewGlanceFixtures.js';
import { buildScoreIndex, buildSlotIndex } from '../utils/locationSheet.js';

const { renderMap } = installGlanceHooks();

const BASE = { light: { days: [{ date: TODAY, sunrise: '08:28', sunset: '16:14' }] }, pending: false };
/** The fixtures' places, Tynemouth (the one selected below) and the next one each given its own sunset minute. */
const ownMinutes = () => locations().map((loc) => {
  const own = loc.name === 'Tynemouth' ? '16:05' : '16:07';
  return { ...loc, forecastsByDate: new Map([[TODAY, { sunset: { rating: 4, solarEventTime: `${TODAY}T${own}:00` } }]]) };
});
const otherName = () => locations().find((loc) => loc.name !== 'Tynemouth').name;
const tipLine = (name) => {
  const { eventLabel } = mapViewState.labelProps;
  return typeof eventLabel === 'function' ? eventLabel({ name }) : eventLabel;
};
const pillTime = () => screen.getByTestId('wf-win-pill').querySelector('.wf-win-time:not([aria-hidden])')?.textContent ?? null;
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
    const view = await renderMap({ baseLight: BASE, planHandoff: door, locations: ownMinutes() });
    // Tynemouth's own forecast row sets at 16:05: not the base's 16:14, not the served 16:12.
    expect(pillTime()).toBe('16:05');
    await act(async () => { fireEvent.keyDown(screen.getByTestId('wf-map-pane'), { key: 'Escape' }); });
    expect(pillTime()).toBe('16:14');
    await view.again({ planHandoff: null });
    expect(pillTime()).toBe('16:14');
  });

  it('gives a hovered place that is not the selected one its own time, never the selected one\'s', async () => {
    await renderMap({ baseLight: BASE, planHandoff: door, locations: ownMinutes() });

    expect(tipLine('Tynemouth')).toMatch(/16:05$/);
    expect(tipLine(otherName())).toMatch(/16:07$/);
    expect(tipLine('Nowhere')).not.toMatch(/\d\d:\d\d/);
  });

  it('keeps the base\'s time in the tooltip with no place selected', async () => {
    await renderMap({ baseLight: BASE, locations: ownMinutes() });

    expect(tipLine(otherName())).toMatch(/16:14$/);
  });

  it('holds the time\'s space on the control while the light loads', async () => {
    await renderMap({ baseLight: { light: undefined, pending: true } });

    expect(screen.getByTestId('wf-clock-held')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByTestId('wf-win-pill')).not.toHaveAccessibleName(expect.stringContaining('00:00'));
  });
});

/**
 * A place with no forecast row of its own takes its minute from the briefing's slot, or failing that from its score.
 */
const NAMED = () => [locations().find((loc) => loc.name === 'Tynemouth'), locations().find((loc) => loc.name !== 'Tynemouth')];
const MINUTE = ['16:03', '16:09'];
const bare = () => locations().map((loc) => ({ ...loc, forecastsByDate: new Map() }));
const fromSlots = () => ({
  slotIndex: buildSlotIndex([{
    date: TODAY,
    eventSummaries: [{
      targetType: 'SUNSET',
      regions: [{
        regionName: 'North East',
        slots: NAMED().map((loc, i) => ({ locationName: loc.name, solarEventTime: `${TODAY}T${MINUTE[i]}:00` })),
      }],
    }],
  }]),
});
const fromScores = () => ({
  scoreIndex: buildScoreIndex(NAMED().map((loc, i) => ({
    locationName: loc.name, date: TODAY, targetType: 'SUNSET', goldenHourEnd: `${TODAY}T${MINUTE[i]}:00Z`,
  }))),
});

describe('the Map\'s window time for a place with no forecast row', () => {
  it.each([['briefing slot', fromSlots], ['score', fromScores]])(
    'prints the selected place\'s minute from its %s, and a hovered one\'s own', async (_from, index) => {
      await renderMap({ baseLight: BASE, planHandoff: door, locations: bare(), ...index() });

      expect(pillTime()).toBe(MINUTE[0]);
      expect(tipLine(NAMED()[1].name)).toMatch(new RegExp(`${MINUTE[1]}$`));
    },
  );
});

describe('the Map\'s time on a window that has passed', () => {
  it('is the earliest among the places in scope, ahead of the time the past window was served with', async () => {
    const heat = { ...heatProp(), windows: [] };
    const risingAt = (loc, time) => ({
      ...loc, forecastsByDate: new Map([[TODAY, { sunrise: { rating: 3, solarEventTime: `${TODAY}T${time}:00` } }]]),
    });
    // A place outside the scope rises first, so it is the one the past window was served with.
    const far = { ...risingAt(locations()[0], '08:17'), id: 999, name: 'Far Away', regionName: 'Elsewhere' };

    await renderMap({
      heat,
      locations: [...locations().map((loc) => risingAt(loc, '08:24')), far],
      autoEventType: 'SUNRISE',
      pastSolarWindows: [{ date: TODAY, targetType: 'SUNRISE', earliestEventTime: `${TODAY}T08:17:00` }],
    });

    expect(pillTime()).toBe('08:24');
  });
});
