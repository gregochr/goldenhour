/**
 * A two-theme world for the repaint tests (Fell F4a).
 *
 * <p>Until F4b the real `paletteFor` and `rampFor` serve dark for both themes (the lock), so a real theme change cannot
 * change what a painter draws. These fakes give "light" its own, recognisable palette and ramp, so a test can mock
 * `useTheme` (it returns {@link themeState}'s theme), flip the theme, rerender, and see the painter pick the new
 * objects up through its dependencies. Wired in a test file as:
 *
 * <pre>
 * vi.mock('../hooks/useTheme.js', async () => (await import('./themeFakes.js')).fakeUseThemeModule());
 * vi.mock('../utils/palette.js', async (orig) => (await import('./themeFakes.js')).fakePaletteModule(await orig()));
 * vi.mock('../utils/scoreRamp.js', async (orig) => (await import('./themeFakes.js')).fakeRampModule(await orig()));
 * </pre>
 */

import { useSyncExternalStore } from 'react';

/** The theme the mocked `useTheme` reports. Set it with {@link setFakeTheme}, which re-renders every subscriber. */
export const themeState = { theme: 'dark' };
const listeners = new Set();

/**
 * Switches the fake theme and notifies every component using the mocked `useTheme`, the way the real store does.
 * Wrap the call in `act(...)`.
 * @param {'dark'|'light'} theme the new theme
 */
export function setFakeTheme(theme) {
  themeState.theme = theme;
  listeners.forEach((l) => l());
}

/** What the fake light ramp paints, as jsdom serialises it in an inline style. */
export const LIGHT_RGB = 'rgb(17, 34, 51)';

/** Swatch used by every fake light ramp. */
export const LIGHT_SWATCH = '#112233';
/** The fake light palette's topic colour (the spring tide swatch and Big seas). */
export const LIGHT_TOPIC = '#0a0b0c';
/** The fake light palette's ink bloom colour. */
export const LIGHT_INK_BLOOM = [4, 5, 6];

/** The fake light palette's recognisable values. */
export const LIGHT_VALUES = {
  mapRingStroke: 'rgba(9, 9, 9, 1)',
  viewlineLive: '#040506',
  viewlineThumb: '#010203',
  lightGolden: '#070809',
  lightRuleDim: 'linear-gradient(90deg,rgba(1,2,3,0.5),rgba(1,2,3,0.5))',
};

/** @returns {object} the module `useTheme.js` is replaced with */
export function fakeUseThemeModule() {
  const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };
  return { useTheme: () => useSyncExternalStore(subscribe, () => themeState.theme) };
}

/**
 * @param {object} actual the real `palette.js` module
 * @returns {object} the module with `paletteFor('light')` a distinct palette (and an ink bloom)
 */
export function fakePaletteModule(actual) {
  const dark = actual.PALETTE.dark;
  const light = Object.freeze({
    ...dark,
    ...LIGHT_VALUES,
    // The light theme's subtractive ink bloom, in recognisable values (F4b review P1).
    bloom: LIGHT_INK_BLOOM,
    bloomComposite: 'multiply',
    bloomA: 77,
    fieldAlpha: 201,
    fieldOpacity: 0.5,
    topicSwatch: { ...dark.topicSwatch, SPRING_TIDE: LIGHT_TOPIC, KING_TIDE: LIGHT_TOPIC },
    topicBigSeas: LIGHT_TOPIC,
    mapCoastStroke: (alpha) => `rgba(9,8,7,${alpha})`,
  });
  return { ...actual, paletteFor: (theme) => (theme === 'light' ? light : actual.PALETTE.dark), FAKE_LIGHT_PALETTE: light };
}

/**
 * @param {object} actual the real `scoreRamp.js` module
 * @returns {object} the module with `rampFor('light')` a distinct ramp
 */
export function fakeRampModule(actual) {
  const light = Object.freeze({
    hex: () => LIGHT_SWATCH,
    rgb: () => [17, 34, 51],
    gradientCss: 'linear-gradient(90deg, #112233 0%, #445566 100%)',
    min: 1,
    max: 5,
  });
  return { ...actual, rampFor: (theme) => (theme === 'light' ? light : actual.RAMPS.dark), FAKE_LIGHT_RAMP: light };
}
