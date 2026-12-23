/**
 * Two effect orders inside `MapView` that no other suite notices (mapview-split-plan.md section 4, step M0). A split
 * that moves either effect's hook call past the other compiles, lints and passes every other test, so each is pinned
 * here through what the reader sees.
 *
 * <p>What breaks if these fail: a night door opens the map on the wrong night; a place opened on arrival is panned
 * back to after Ask's camera has already taken the view.
 */
import { useEffect } from 'react';
import {
  describe, it, expect, vi, beforeEach,
} from 'vitest';
import { screen } from '@testing-library/react';
import { mapViewState } from './mapViewMocks.jsx';
import { installGlanceHooks } from './mapViewGlanceHarness.jsx';
import { TODAY, TOMORROW } from './mapViewGlanceFixtures.js';
import { getAstroAvailableDates, getAstroConditions } from '../api/astroApi.js';

const screenValue = vi.hoisted(() => ({ current: null }));
vi.mock('../context/MapScreenContext.jsx', () => ({ useMapScreen: () => screenValue.current }));
/**
 * Ask's camera takes the view from its own effect, as the real one does when it fits an answer's picks. A child's
 * effects run before `MapView`'s in the same commit.
 */
const askCamera = vi.hoisted(() => ({ takeOnMount: false }));
vi.mock('../components/map/AskCameraController.jsx', () => ({
  default: function TakesTheViewOnMount({ onTakeView }) {
    useEffect(() => {
      if (askCamera.takeOnMount) onTakeView();
    }, []); // eslint-disable-line react-hooks/exhaustive-deps -- the mount fit, once
    return null;
  },
}));

const { renderMap } = installGlanceHooks();

/**
 * A night the forecast has no date for (the night job writes only tonight and tomorrow): the astro fetch offers it,
 * and `App` refuses it as its date. The order only matters in that case; with a forecast date there is no fallback.
 */
const FAR_NIGHT = '2026-01-17';

beforeEach(() => {
  askCamera.takeOnMount = false;
  getAstroAvailableDates.mockResolvedValue([]);
  getAstroConditions.mockClear();
  screenValue.current = {
    open: true, publishRoute: vi.fn(), publishHeader: vi.fn(), publishEscape: vi.fn(), publishStep: vi.fn(),
  };
});

describe('a night door and the date change that arrives with it', () => {
  it('lands on the night the door names, not on the date the app fell back to', async () => {
    getAstroAvailableDates.mockResolvedValue([FAR_NIGHT]);
    const view = await renderMap({ date: TOMORROW, planHandoff: null });

    // `App` answers a night door in one batch: it selects the door's date, refuses it (not a forecast date) and falls
    // back to today, and hands the map the door. So `date` changes in the very commit the door arrives in.
    await view.again({
      date: TODAY,
      planHandoff: {
        source: 'plan', nonce: 2, date: FAR_NIGHT, eventType: 'ASTRO', night: { kind: 'astro', date: FAR_NIGHT },
      },
    });

    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent(/astro/i);
    expect(getAstroConditions).toHaveBeenLastCalledWith(FAR_NIGHT);
  });
});

describe('the best bet on arrival after Ask\'s camera has taken the view', () => {
  it('leaves the arriving place marked as not to be panned to, in the commit that mounts the map', async () => {
    askCamera.takeOnMount = true;

    await renderMap({
      planHandoff: {
        source: 'plan', nonce: 1, date: TODAY, eventType: 'SUNSET', region: null, minRating: null, limitMinutes: null,
        locationName: null,
      },
    });

    expect(screen.getByTestId('probe-callout-name')).toHaveTextContent('Wastwater');
    expect(mapViewState.viewTakenRef.current).toBe('Wastwater');
  });
});

describe('the "do not pan to it" mark', () => {
  it('is dropped once another place is selected', async () => {
    askCamera.takeOnMount = true;
    const door = {
      source: 'plan', nonce: 1, date: TODAY, eventType: 'SUNSET', region: null, minRating: null, limitMinutes: null,
      locationName: null,
    };
    const view = await renderMap({ planHandoff: door });
    expect(mapViewState.viewTakenRef.current).toBe('Wastwater');

    await view.again({ planHandoff: { ...door, nonce: 2, locationName: 'Bamburgh' } });

    expect(screen.getByTestId('probe-callout-name')).toHaveTextContent('Bamburgh');
    expect(mapViewState.viewTakenRef.current).toBeNull();
  });
});
