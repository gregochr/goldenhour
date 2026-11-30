import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Pins the guide screenshot tool's browser (landing/README.md, "Retaking the guide's screenshots"). The map runs at a
 * fractional zoom, so Leaflet's tiles are scaled with anti-aliased edges and blended with `plus-lighter`; Playwright's
 * default headless shell composites in software and draws a bright 1px line on those edges. Full Chromium does not.
 */
const GUIDE_SHOTS = resolve(process.cwd(), 'scripts/guide-shots');
const read = (name) => readFileSync(resolve(GUIDE_SHOTS, name), 'utf8');

describe('guide screenshot tool', () => {
  it('launches full Chromium, so tile edges are not drawn as bright 1px seams', () => {
    const launchFn = read('session.mjs').match(/export async function launch\(\)\s*\{([\s\S]*?)\n\}/);
    expect(launchFn, 'session.mjs must export launch()').not.toBeNull();
    expect(
      launchFn[1],
      "launch() must pass channel: 'chromium': the default headless shell's software compositor plus Leaflet's "
        + 'plus-lighter tile blend draws bright 1px lines along basemap tile edges (the guide map seam)',
    ).toMatch(/channel:\s*'chromium'/);
  });

  it("defines the 'warn-places' shot", () => {
    expect(read('shots.mjs')).toMatch(/async 'warn-places'\(ctx\)/);
  });
});
