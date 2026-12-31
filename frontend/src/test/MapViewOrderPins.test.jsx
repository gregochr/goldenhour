/**
 * An effect order inside `MapView` that no other suite notices (mapview-split-plan.md section 4, step M0). A split
 * that moves either effect's hook call past the other compiles, lints and passes every other test, so each is pinned
 * here through what the reader sees. The mark's own drop rule is pinned beside it.
 *
 * <p>What breaks if these fail: a night door opens the map on the wrong night; a place the Ask camera took the view from
 * stays marked "do not pan to it" after another is chosen.
 */
import {
  describe, it, expect, vi, beforeEach,
} from 'vitest';
import { screen, act } from '@testing-library/react';
import { mapViewState } from './mapViewMocks.jsx';
import { installGlanceHooks } from './mapViewGlanceHarness.jsx';
import { TODAY, TOMORROW } from './mapViewGlanceFixtures.js';
import { getAstroConditions } from '../api/astroApi.js';
import { night, readyNights } from './nightFixtures.js';

const screenValue = vi.hoisted(() => ({ current: null }));
vi.mock('../context/MapScreenContext.jsx', () => ({ useMapScreen: () => screenValue.current }));
/** The Ask camera's one callback this file plays: "the view has been taken". */
const askCamera = vi.hoisted(() => ({ onTakeView: null }));
vi.mock('../components/map/AskCameraController.jsx', () => ({
  default: ({ onTakeView }) => { askCamera.onTakeView = onTakeView; return null; },
}));

const { renderMap } = installGlanceHooks();

/**
 * A night the forecast has no date for (the night job writes only tonight and tomorrow): the served nights offer it,
 * and `App` refuses it as its date. The order only matters in that case; with a forecast date there is no fallback.
 */
const FAR_NIGHT = '2026-01-17';

beforeEach(() => {
  getAstroConditions.mockClear();
  screenValue.current = {
    open: true, publishRoute: vi.fn(), publishHeader: vi.fn(), publishEscape: vi.fn(), publishStep: vi.fn(),
  };
});

describe('a night door and the date change that arrives with it', () => {
  it('lands on the night the door names, not on the date the app fell back to', async () => {
    const nights = readyNights([night(FAR_NIGHT)]);
    const view = await renderMap({ date: TOMORROW, planHandoff: null, nights });

    // `App` answers a night door in one batch: it selects the door's date, refuses it (not a forecast date) and falls
    // back to today, and hands the map the door. So `date` changes in the very commit the door arrives in.
    await view.again({
      nights,
      date: TODAY,
      planHandoff: {
        source: 'plan', nonce: 2, date: FAR_NIGHT, eventType: 'ASTRO', night: { kind: 'astro', date: FAR_NIGHT },
      },
    });

    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/dark sky/i);
    expect(getAstroConditions).toHaveBeenLastCalledWith(FAR_NIGHT);
  });
});

describe('the "do not pan to it" mark', () => {
  it('is dropped once another place is selected', async () => {
    const door = {
      source: 'plan', nonce: 1, date: TODAY, eventType: 'SUNSET', region: null, minRating: null, limitMinutes: null,
      locationName: 'Wastwater',
    };
    const view = await renderMap({ planHandoff: door });
    act(() => askCamera.onTakeView());
    expect(mapViewState.viewTakenRef.current).toBe('Wastwater');

    await view.again({ planHandoff: { ...door, nonce: 2, locationName: 'Bamburgh' } });

    expect(screen.getByTestId('probe-callout-name')).toHaveTextContent('Bamburgh');
    expect(mapViewState.viewTakenRef.current).toBeNull();
  });
});
