import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ruleBodies } from './cssTestKit.js';

const css = readFileSync(resolve(process.cwd(), 'src/map.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('the Lite aurora door over a night map', () => {
  it('has a surface of its own, never bare words on the dark base', () => {
    expect(ruleBodies(css, '.wf-night-chrome .wf-pro-upsell-trigger')[0]).toContain('background: var(--color-surface)');
  });
});
