// @vitest-environment node
// The built manifest the home-screen app needs (docs/engineering/foldable-layout-plan.md §7.2).
import { describe, it, expect } from 'vitest';
import { manifestViolations } from '../../scripts/manifestCheck.mjs';

const HTML = '<head><link rel="manifest" href="/manifest.webmanifest"></head>';
const GOOD = {
  name: 'Example', start_url: '/', scope: '/', display: 'standalone', icons: [{ src: 'icon.png' }, { src: '/big.png' }],
};
const built = (manifest, missing = []) => (path) => {
  if (missing.includes(path)) return null;
  return path === 'manifest.webmanifest' ? JSON.stringify(manifest) : 'bytes';
};

describe('manifestViolations', () => {
  it('passes a linked, standalone manifest whose icons were built', () => {
    expect(manifestViolations(HTML, built(GOOD))).toEqual([]);
  });

  it('says so when the page links none, or the linked file is missing', () => {
    expect(manifestViolations('<link rel="icon" href="/x.svg">', built(GOOD))).toEqual(['index.html links no web-app manifest']);
    expect(manifestViolations(HTML, built(GOOD, ['manifest.webmanifest'])))
      .toEqual(['the linked manifest /manifest.webmanifest was not built']);
  });

  it('names each fault: the display, a missing key and a missing icon', () => {
    const faults = manifestViolations(HTML, built({ ...GOOD, display: 'browser', scope: '' }, ['big.png']));
    expect(faults).toEqual([
      'the manifest\'s display is browser, not standalone',
      'the manifest has no scope',
      'the manifest\'s icon /big.png was not built',
    ]);
  });

  it('refuses a manifest with no icon at all', () => {
    expect(manifestViolations(HTML, built({ ...GOOD, icons: undefined }))).toEqual(['the manifest names no icon']);
  });
});
