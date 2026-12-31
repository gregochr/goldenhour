/**
 * A door that names no place (a sunrise or sunset card, a topic lane, This week's line naming only an area) opens the map
 * with nothing selected, on every width (owner, 2026-12-31). A door that names a place opens it.
 *
 * What breaks if these fail: the map opens a place nobody asked for, over the map the reader wanted to see; a place kept
 * from an earlier door covers a new window's places; a named place no longer opens; or the first Escape is spent on a
 * card instead of closing the view.
 */
import {
  describe, it, expect, vi, beforeEach,
} from 'vitest';
import { screen, act } from '@testing-library/react';
import { mapViewState } from './mapViewMocks.jsx';
import { installGlanceHooks } from './mapViewGlanceHarness.jsx';
import { TODAY } from './mapViewGlanceFixtures.js';

const screenValue = vi.hoisted(() => ({ current: null }));
vi.mock('../context/MapScreenContext.jsx', () => ({ useMapScreen: () => screenValue.current }));

const { renderMap } = installGlanceHooks();

/** A sunset card's door: the window and nothing else, plus the pins it fits. */
const CARD_DOOR = {
  source: 'plan', nonce: 1, date: TODAY, eventType: 'SUNSET', region: null, minRating: null, limitMinutes: null,
  locationName: null, frame: 'home-and-place', focusPoints: [[55.61, -1.71], [54.44, -3.3]],
};
const LANE_DOOR = { ...CARD_DOOR, focusPoints: undefined, topicType: 'INVERSION' };
const selected = () => screen.queryByTestId('probe-callout-name')?.textContent ?? null;
/** The Escape ladder the view publishes (one press, one layer): true when it closed a layer. */
const pressEscape = async () => {
  let closed;
  await act(async () => { closed = screenValue.current.publishEscape.mock.calls.at(-1)[0](); });
  return closed;
};

beforeEach(() => {
  screenValue.current = {
    open: true, publishRoute: vi.fn(), publishHeader: vi.fn(), publishEscape: vi.fn(), publishStep: vi.fn(),
  };
});

describe.each([
  ['a desktop', false],
  ['a phone', true],
])('a door that names no place, on %s', (_name, isMobile) => {
  beforeEach(() => { mapViewState.isMobile = isMobile; });

  it.each([['a card', CARD_DOOR], ['a topic lane', LANE_DOOR]])(
    'selects nothing for %s, and publishes no place in the address', async (_how, door) => {
      await renderMap({ planHandoff: door });

      expect(selected()).toBeNull();
      expect(screenValue.current.publishRoute).toHaveBeenLastCalledWith({
        date: TODAY, eventType: 'SUNSET', locationId: null,
      });
    },
  );

  it('lets the first Escape through to the view', async () => {
    await renderMap({ planHandoff: CARD_DOOR });

    expect(await pressEscape()).toBe(false);
  });

  it('opens a place the door names, and its first Escape closes that place', async () => {
    await renderMap({ planHandoff: { ...CARD_DOOR, focusPoints: undefined, locationName: 'Wastwater' } });

    expect(selected()).toBe('Wastwater');
    expect(await pressEscape()).toBe(true);
    expect(selected()).toBeNull();
  });

  it('drops the place an earlier door selected', async () => {
    const view = await renderMap({ planHandoff: { ...CARD_DOOR, focusPoints: undefined, locationName: 'Bamburgh' } });
    expect(selected()).toBe('Bamburgh');

    await view.again({ planHandoff: { ...CARD_DOOR, nonce: 2 } });

    expect(selected()).toBeNull();
  });
});
