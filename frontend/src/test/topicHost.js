/**
 * The topic builders, wrapped the way their hosts call them (Fell F4a).
 *
 * <p>`topicsOnRow`, `fourDayGrid`, `buildFourDayTiles` and `topicStyle` take the theme's palette (the topic colours are
 * not a module default any more, so a caller that did not thread the theme fails loudly). These tests are about topics,
 * not the theme, so they call these wrappers, which add the DARK palette and let the caller's own win.
 */
import { paletteFor } from '../utils/palette.js';
import * as mapTopics from '../utils/mapTopics.js';
import * as fourDay from '../utils/fourDayTiles.js';
import * as style from '../utils/topicPalette.js';

/** The dark palette every wrapper adds. */
export const DARK_PALETTE = paletteFor('dark');

export const topicsOnRow = (args) => mapTopics.topicsOnRow({ palette: DARK_PALETTE, ...args });
export const fourDayGrid = (args) => mapTopics.fourDayGrid({ palette: DARK_PALETTE, ...args });
export const buildFourDayTiles = (args) => fourDay.buildFourDayTiles({ palette: DARK_PALETTE, ...args });
export const topicStyle = (type, label, palette = DARK_PALETTE) => style.topicStyle(type, label, palette);
