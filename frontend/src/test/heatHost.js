/**
 * The heat field's draw functions, wrapped the way a real host calls them (Fell F4a).
 *
 * <p>The kernel and its painters no longer carry a default ramp, bloom colour or palette (a host that forgot the
 * theme must fail loudly, not paint dark), so every host passes `palette`, `ramp` and, with a bloom, `bloomRGB`. The
 * heat tests exercise geometry, hatches and field maths, not the theme, so they call these wrappers, which add the DARK
 * theme's values to the options and let the caller's own options win. The tests about the theme plumbing itself
 * (`heatFieldThemeHosts.test.js`) call the real functions.
 */
import { paletteFor } from '../utils/palette.js';
import { rampFor } from '../utils/scoreRamp.js';
import * as kernel from '../utils/heatFieldKernel.js';
import * as draw from '../utils/heatFieldDraw.js';
import * as masks from '../utils/heatFieldMasks.js';
import * as contours from '../utils/heatFieldContours.js';
import { drawGeo as realDrawGeo } from '../utils/heatField.js';

/** The dark palette every wrapper adds. */
export const DARK_PALETTE = paletteFor('dark');
/** The dark ramp every wrapper adds. */
export const DARK_RAMP = rampFor('dark');

/**
 * @param {object} [opts] the caller's options
 * @returns {object} the caller's options over the dark host defaults
 */
export function darkHost(opts) {
  return {
    palette: DARK_PALETTE, ramp: DARK_RAMP.rgb, bloomRGB: DARK_PALETTE.bloom, ...(opts || {}),
  };
}

export const field = (pts, w, h, opts) => kernel.field(pts, w, h, darkHost(opts));
export const paint = (ctx, w, h, pts, opts) => kernel.paint(ctx, w, h, pts, darkHost(opts));
export const drawGeo = (cv, w, h, spots, ...rest) => realDrawGeo(cv, w, h, spots, rest[0], darkHost(rest[1]));
export const drawTiles = (cv, map, spots, win, opts) => draw.drawTiles(cv, map, spots, win, darkHost(opts));
export const drawGeoOn = (host, opts) => draw.drawGeoOn(host, darkHost(opts));
export const paintVeil = (ctx, w, h, plan, opts) => contours.paintVeil(ctx, w, h, plan, darkHost(opts));
export const paintOutline = (ctx, plan, opts) => contours.paintOutline(ctx, plan, darkHost(opts));
export const hatchPlate = (ctx, w, h, clip, opts) => masks.hatchPlate(ctx, w, h, clip, darkHost(opts));
export const paintUnknownLayer = (target, unrated, rated, opts) => masks.paintUnknownLayer(
  target, unrated, rated, darkHost(opts),
);
export const paintStandDownLayer = (target, stood, rated, opts) => masks.paintStandDownLayer(
  target, stood, rated, darkHost(opts),
);
export const paintUnknown = (ctx, w, h, ...rest) => paintUnknownLayer({ ctx, w, h }, ...rest);
export const paintStandDown = (ctx, w, h, ...rest) => paintStandDownLayer({ ctx, w, h }, ...rest);
