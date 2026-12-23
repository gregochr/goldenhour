import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { RULES, declared } from './cssRuleKit.js';

/**
 * The banners box follows the docked column, read as stylesheet text (jsdom has no layout). The box is outside the
 * shell's row, so its rules repeat the dock widths and the shell's cap; these pins hold the copies equal.
 */
const shellSource = readFileSync(resolve(process.cwd(), 'src/components/WindowFirstShell.jsx'), 'utf8');
const wrap = /const WRAP_MAX_WIDTH = '(\d+px)';/.exec(shellSource)[1];
const DESKTOP = '(min-width: 1024px)';
const REDUCED = 'prefers-reduced-motion: reduce';
const DOCKS = ['.wf-ask-dock', '.wf-guide-dock'];
const banners = (dock) => `.app-safe:has(${dock}) .wf-banners`;

describe('the banners box beside a docked column', () => {
  it('has no rule below the docks\' 1024px floor', () => {
    const rules = RULES.filter((r) => r.selector.includes('.wf-banners') && r.selector.includes(':has(.wf-'));
    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) expect(rule.media[0]).toBe(`@media ${DESKTOP}`);
  });

  // The unqualified rule is the wide width: the chunk-failure aside is a `.wf-ask-dock` with no `data-band`.
  it.each(DOCKS.flatMap((dock) => [dock, `${dock}[data-band="desktop"]`]))(
    'takes D from %s\'s own width',
    (dock) => {
      expect(declared(dock, '--wf-dock-w')).toMatch(/^\d+px$/);
      expect(declared(banners(dock), '--wf-banner-dock', DESKTOP)).toBe(declared(dock, '--wf-dock-w'));
    },
  );

  it.each(DOCKS)('adds D to both the cap and the right padding beside %s', (dock) => {
    expect(declared(banners(dock), 'max-width', DESKTOP)).toBe(`calc(${wrap} + 2rem + var(--wf-banner-dock))`);
    expect(declared(banners(dock), 'padding-right', DESKTOP)).toBe('calc(1rem + var(--wf-banner-dock))');
  });

  it.each([['.wf-ask-dock', 'wf-banners-ask-in'], ['.wf-guide-dock', 'wf-banners-guide-in']])(
    'animates beside %s with the dock\'s duration and easing, from the undocked values',
    (dock, name) => {
      const timing = declared(dock, 'animation').replace(/^\S+ /, '');
      // Read outside the reduced-motion override, which is asserted on its own below.
      const moving = RULES.filter((r) => r.selector === banners(dock) && r.media.length === 1);
      expect(moving.some((r) => r.body.includes(`animation: ${name} ${timing};`))).toBe(true);
      // The keyframes' only step is `from`, so the box ends on the docked rule's own values.
      expect(declared('from', 'max-width', `@keyframes ${name}`)).toBe(`calc(${wrap} + 2rem)`);
      expect(declared('from', 'padding-right', `@keyframes ${name}`)).toBe('1rem');
    },
  );

  it.each(DOCKS)('does not animate beside %s for a reader who asked for less motion', (dock) => {
    expect(declared(banners(dock), 'animation', REDUCED)).toBe('none');
  });
});
