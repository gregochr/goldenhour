import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { readAppCss } from './appCss.js';

/**
 * The stylesheet half of U4 (docs/engineering/ui-controls-plan.md section 7), read from the real `index.css` because
 * jsdom measures no layout: the shared action button and the callers that moved onto it.
 */
const read = (rel) => readFileSync(resolve(process.cwd(), rel), 'utf8');
const CSS = readAppCss().replace(/\/\*[\s\S]*?\*\//g, '');

/** The body of the first rule whose selector is exactly `selector`. */
function body(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(CSS);
  return m ? m[1] : null;
}

describe('.wf-btn, the one action button', () => {
  it('is --h-ctl tall, --r-ctl round and --fs-ctl in type', () => {
    const rule = body('.wf-btn');
    expect(rule).toContain('min-height: var(--h-ctl)');
    expect(rule).toContain('border-radius: var(--r-ctl)');
    expect(rule).toContain('font-size: var(--fs-ctl)');
  });

  it('has a gold primary, a bordered secondary and a text-only quiet variant', () => {
    expect(body('.wf-btn--primary')).toContain('background: var(--color-on)');
    expect(body('.wf-btn--secondary')).toContain('border-color: var(--color-edge)');
    expect(body('.wf-btn--quiet')).not.toMatch(/border-color|background:/);
  });

  it('draws no pill: an action is never --r-pill or 999px', () => {
    expect(body('.wf-btn')).not.toMatch(/999px|--r-pill/);
  });
});

describe('the action pills that became buttons', () => {
  it('have no bespoke class left in the stylesheet', () => {
    expect(CSS).not.toContain('.wf-subregion-btn');
    expect(CSS).not.toContain('.wf-callout-actions button');
    expect(CSS).not.toMatch(/\.wf-reg-action\b(?!-)/);
  });

  it('are drawn once, by MapPlaceActions, for the map card and the place panel (Fell F5g)', () => {
    const actions = read('src/components/map/MapPlaceActions.jsx');
    expect(actions.match(/className="wf-btn wf-btn--secondary"/g)).toHaveLength(1);
    expect(actions.match(/className="wf-btn wf-btn--go wf-place-go"/g)).toHaveLength(1);
    for (const file of ['src/components/map/SheetBody.jsx', 'src/components/map/PlacePanelContent.jsx']) {
      expect(read(file)).toContain('<MapPlaceActions');
    }
    for (const file of [
      'MapCallout', 'SheetBody', 'SheetGrabber', 'MapPlacePanel', 'PlacePanelContent', 'PlacePanelBar',
    ]) {
      expect(read(`src/components/map/${file}.jsx`)).not.toMatch(/className="wf-btn /);
    }
  });
});

describe('the Tailwind button classes', () => {
  it('read the control tokens', () => {
    const sheet = readAppCss();
    for (const cls of ['.btn', '.btn-primary', '.btn-secondary', '.btn-danger']) {
      const rule = new RegExp(`${cls.replace('.', '\\.')} \\{\\s*@apply ([^;]*);`).exec(sheet);
      expect(rule, cls).not.toBeNull();
      expect(rule[1]).toContain('min-h-(--h-ctl)');
      expect(rule[1]).toContain('rounded-(--r-ctl)');
      expect(rule[1]).toContain('text-(length:--fs-ctl)');
    }
  });
});
