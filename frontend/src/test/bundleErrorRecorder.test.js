// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { build } from 'vite';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBundleErrorRecorder } from '../../scripts/bundleErrorRecorder.mjs';

let dir;
let present;
let missing;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'bundle-error-'));
  present = join(dir, 'present.html');
  missing = join(dir, 'missing.html');
  writeFileSync(present, '<html></html>');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const precacheMessage = (path) => `precache: ${path} not found; cannot derive the entry closure`;

describe('bundleErrorRecorder', () => {
  it('rethrows the very error buildEnd recorded', () => {
    const { plugin, assertIndexHtml } = createBundleErrorRecorder();
    const error = new Error('link failed');
    plugin.buildEnd(error);
    expect(() => assertIndexHtml(missing)).toThrow(error);
  });

  it('rethrows the error renderError recorded', () => {
    const { plugin, assertIndexHtml } = createBundleErrorRecorder();
    const error = new Error('render failed');
    plugin.renderError(error);
    expect(() => assertIndexHtml(missing)).toThrow(error);
  });

  it('keeps the first error', () => {
    const { plugin, assertIndexHtml } = createBundleErrorRecorder();
    plugin.buildEnd(new Error('first'));
    plugin.renderError(new Error('second'));
    expect(() => assertIndexHtml(missing)).toThrow('first');
  });

  it('forgets the error when the next build starts', () => {
    const { plugin, assertIndexHtml } = createBundleErrorRecorder();
    plugin.buildEnd(new Error('old'));
    plugin.buildStart();
    expect(() => assertIndexHtml(present)).not.toThrow();
  });

  it('throws the precache message for a missing index.html when nothing was recorded', () => {
    const { plugin, assertIndexHtml } = createBundleErrorRecorder();
    plugin.buildEnd(); // a successful bundle calls it with no error
    expect(() => assertIndexHtml(missing)).toThrow(precacheMessage(missing));
  });

  it('passes a present index.html when nothing was recorded', () => {
    const { assertIndexHtml } = createBundleErrorRecorder();
    expect(() => assertIndexHtml(present)).not.toThrow();
  });

  it('reports a recorded error even when a stale index.html is on disk', () => {
    const { plugin, assertIndexHtml } = createBundleErrorRecorder();
    plugin.buildEnd(new Error('link failed'));
    expect(() => assertIndexHtml(present)).toThrow('link failed');
  });
});

describe('bundleErrorRecorder in a real Vite build', () => {
  // Runs the check from closeBundle, which is where vite-plugin-pwa runs the precache transform.
  const runBuild = (main, extraPlugins = []) => {
    writeFileSync(join(dir, 'index.html'), '<script type="module" src="/main.js"></script>');
    writeFileSync(join(dir, 'main.js'), main);
    writeFileSync(join(dir, 'dep.js'), 'export const present = 1;');
    const recorder = createBundleErrorRecorder();
    const guard = {
      name: 'guard',
      closeBundle: () => recorder.assertIndexHtml(join(dir, 'dist', 'index.html')),
    };
    return build({
      configFile: false,
      root: dir,
      logLevel: 'silent',
      plugins: [recorder.plugin, ...extraPlugins, guard],
    });
  };

  it('names the missing export instead of the precache message', async () => {
    const failure = await runBuild("import { nopeMissing } from './dep.js'; console.log(nopeMissing);")
      .then(() => null, (error) => error);
    expect(failure?.message).toContain('nopeMissing');
    expect(failure.message).not.toContain('precache:');
  });

  it('still fails a successful bundle that has no index.html', async () => {
    const removeHtml = {
      name: 'remove-html',
      writeBundle: () => rmSync(join(dir, 'dist', 'index.html')),
    };
    await expect(runBuild("import { present } from './dep.js'; console.log(present);", [removeHtml]))
      .rejects.toThrow('not found; cannot derive the entry closure');
  });
});
