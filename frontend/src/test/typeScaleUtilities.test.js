// @vitest-environment node
// The scale's Tailwind names (ui-controls-plan.md §11, §11.1): `text-meta` and `rounded-ctl` must compile to a read of
// the token, `text-*` must set a font size and NO line height (the sites it replaced inherited their leading), and the
// token itself must be the C7 value. Compiled with Tailwind's own compiler against the real index.css.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { compile } from 'tailwindcss';

const require = createRequire(import.meta.url);
const SRC = path.resolve(__dirname, '..');
const CSS = fs.readFileSync(path.join(SRC, 'index.css'), 'utf8');

async function build(candidates) {
  const compiler = await compile(CSS, {
    base: SRC,
    loadStylesheet: async (id, base) => {
      const resolved = id === 'tailwindcss'
        ? require.resolve('tailwindcss/index.css')
        : require.resolve(id, { paths: [base] });
      return { path: resolved, base: path.dirname(resolved), content: fs.readFileSync(resolved, 'utf8') };
    },
  });
  return compiler.build(candidates);
}

function rule(css, selector) {
  // A CSS selector writes `sm:text-ctl` as `.sm\:text-ctl`; a plain substring lookup needs no regex escaping.
  const head = `${selector.replaceAll(':', '\\:')} {`;
  const start = css.indexOf(head);
  if (start === -1) return null;
  const bodyStart = start + head.length;
  const end = css.indexOf('}', bodyStart);
  return css.slice(bodyStart, end).replace(/\s+/g, ' ').trim();
}

describe('the type and radius scale as Tailwind utilities', () => {
  const SIZES = { kicker: '10px', meta: '11px', row: '12.5px', ctl: '13px', read: '14px', title: '16px' };
  const RADII = { badge: '4px', ctl: '12px', card: '16px', panel: '18px' };

  it('compiles text-<name> to the size token alone, with no line-height, and keeps variant prefixes', async () => {
    const css = await build([...Object.keys(SIZES).map((n) => `text-${n}`), 'sm:text-ctl']);
    for (const name of Object.keys(SIZES)) {
      expect(rule(css, `.text-${name}`)).toBe(`font-size: var(--text-${name});`);
    }
    expect(rule(css, '.sm:text-ctl')).toBe('font-size: var(--text-ctl);');
    expect(css).not.toMatch(/--text-(kicker|meta|row|ctl|read|title)--line-height/);
  });

  it('compiles rounded-<name> to the radius token', async () => {
    const css = await build(Object.keys(RADII).map((n) => `rounded-${n}`));
    for (const name of Object.keys(RADII)) {
      expect(rule(css, `.rounded-${name}`)).toBe(`border-radius: var(--radius-${name});`);
    }
  });

  it('points each theme key at the :root token, and the token holds the C7 value', async () => {
    const css = await build([...Object.keys(SIZES).map((n) => `text-${n}`), ...Object.keys(RADII).map((n) => `rounded-${n}`)]);
    for (const [name, px] of Object.entries(SIZES)) {
      expect(css).toContain(`--text-${name}: var(--fs-${name});`);
      expect(CSS).toMatch(new RegExp(`--fs-${name}: ${px.replace('.', '\\.')};`));
    }
    for (const [name, px] of Object.entries(RADII)) {
      expect(css).toContain(`--radius-${name}: var(--r-${name});`);
      expect(CSS).toMatch(new RegExp(`--r-${name}: ${px};`));
    }
  });

  // U6: Tailwind's own names, remapped onto the scale so ~700 call sites needed no edit.
  it('remaps text-xs to 12.5px with a unitless 16/12.5 leading (16px on the element)', async () => {
    const css = await build(['text-xs']);
    expect(css).toContain('--text-xs: 12.5px;');
    expect(css).toContain('--text-xs--line-height: calc(16 / 12.5);');
    expect(rule(css, '.text-xs')).toBe(
      'font-size: var(--text-xs); line-height: var(--tw-leading, var(--text-xs--line-height));',
    );
  });

  it('remaps rounded-md/lg/xl/2xl onto the control and panel radii', async () => {
    const css = await build(['rounded-md', 'rounded-lg', 'rounded-xl', 'rounded-2xl', 'rounded-t-2xl']);
    expect(css).toContain('--radius-md: var(--r-ctl);');
    expect(css).toContain('--radius-lg: var(--r-ctl);');
    expect(css).toContain('--radius-xl: var(--r-panel);');
    expect(css).toContain('--radius-2xl: var(--r-panel);');
    expect(rule(css, '.rounded-lg')).toBe('border-radius: var(--radius-lg);');
    expect(rule(css, '.rounded-t-2xl')).toBe(
      'border-top-left-radius: var(--radius-2xl); border-top-right-radius: var(--radius-2xl);',
    );
  });

  it('leaves the names that already sit on the scale as Tailwind defines them', async () => {
    const css = await build(['text-sm', 'text-base', 'rounded', 'rounded-sm']);
    expect(css).toContain('--text-sm: 0.875rem;');
    expect(css).toContain('--text-base: 1rem;');
    expect(css).toContain('--radius-sm: 0.25rem;');
    expect(rule(css, '.rounded')).toBe('border-radius: 0.25rem;');
  });
});
