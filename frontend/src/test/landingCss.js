// The marketing site's stylesheets as data, for the landing tests (Fell F6): landing/ walked from disk, each rule flattened to
// {selector, body, light}, where `light` marks a rule inside `@media (prefers-color-scheme:light)`. Pure parsing, no assertions.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const LANDING = resolve(__dirname, '../../../landing');

/** Every file under {@code dir}, recursively. */
export function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/**
 * Flattens a stylesheet into {selector, body, light} rules, descending into @media/@supports/@layer and skipping @font-face.
 * A rule under a `prefers-color-scheme: light` query has `light: true`.
 */
export function parseRules(css, light = false) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf('{', i);
    if (open < 0) break;
    const head = text.slice(i, open).trim();
    let depth = 1;
    let j = open + 1;
    while (j < text.length && depth > 0) {
      if (text[j] === '{') depth += 1;
      else if (text[j] === '}') depth -= 1;
      j += 1;
    }
    const body = text.slice(open + 1, j - 1);
    if (head.startsWith('@')) {
      if (/^@(media|supports|layer)/.test(head)) {
        rules.push(...parseRules(body, light || /prefers-color-scheme\s*:\s*light/.test(head)));
      }
    } else {
      rules.push({ selector: head.replace(/\s+/g, ' '), body, light });
    }
    i = j;
  }
  return rules;
}

/** Every stylesheet of the site: landing's .css files and the `<style>` blocks of its HTML, as {file, css}. */
export function landingSheets() {
  const files = walk(LANDING);
  const sheets = files.filter((f) => f.endsWith('.css')).map((f) => ({ file: f, css: readFileSync(f, 'utf8') }));
  files.filter((f) => f.endsWith('.html')).forEach((f) => {
    for (const m of readFileSync(f, 'utf8').matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) sheets.push({ file: f, css: m[1] });
  });
  return sheets;
}

/** The declarations of a rule body as a Map property -> value. */
export function declarations(body) {
  const out = new Map();
  for (const d of body.split(';')) {
    const at = d.indexOf(':');
    if (at > 0) out.set(d.slice(0, at).trim(), d.slice(at + 1).trim());
  }
  return out;
}

/** The text of a landing stylesheet, relative to landing/ (e.g. 'photocast.css'). */
export const readLanding = (rel) => readFileSync(join(LANDING, rel), 'utf8');

/**
 * The site's tokens under a theme, read from `photocast.css` itself: the `:root` block, and for light that block overlaid with
 * the `prefers-color-scheme: light` `:root` block. A Map of `--name` to value text.
 */
export function siteTokens(theme) {
  const rules = parseRules(readLanding('photocast.css')).filter((r) => r.selector === ':root');
  const out = new Map();
  rules.filter((r) => !r.light).forEach((r) => declarations(r.body).forEach((v, k) => out.set(k, v)));
  if (theme === 'light') rules.filter((r) => r.light).forEach((r) => declarations(r.body).forEach((v, k) => out.set(k, v)));
  return out;
}
