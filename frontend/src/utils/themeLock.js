/**
 * Fell F4a only: the one theme everything is served in until F4b ships the light theme.
 *
 * <p>The appearance store resolves every preference to this theme, and `paletteFor` and `rampFor` serve its set for
 * either theme, so a reader whose system is light sees no change from F4a (F4 review amendment 1). F4b deletes this
 * module and the three reads of it (`appearance.js`, `palette.js`, `scoreRamp.js`). It is a module of its own so a test
 * can swap it for `null` and see the real behaviour with the lock gone.
 */
export const THEME_LOCK = 'dark';
