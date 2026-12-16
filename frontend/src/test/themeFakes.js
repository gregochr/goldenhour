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

/** The theme the mocked `useTheme` reports; a test sets it and rerenders. */
export const themeState = { theme: 'dark' };

/** Swatch used by every fake light ramp. */
export const LIGHT_SWATCH = '#112233';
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
  return { useTheme: () => themeState.theme };
}

/**
 * @param {object} actual the real `palette.js` module
 * @returns {object} the module with `paletteFor('light')` a distinct palette (and no bloom)
 */
export function fakePaletteModule(actual) {
  const light = Object.freeze({ ...actual.PALETTE.dark, ...LIGHT_VALUES, bloom: null });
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
