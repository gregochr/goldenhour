import { readAppCss } from './appCss.js';
import { expect } from 'vitest';

/** Escapes every regular-expression metacharacter (and the hyphen) in `text`. */
function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
}

/**
 * A reader for the app's sheets (`index.css` and `map.css`) that keeps each rule's at-rule headers, so a cascade test can ask for a declaration inside
 * (or outside) a media query: `declared(selector, prop, media)`. Shared by the cascade tests that need the at-rule context.
 */

/**
 * Every rule of the app's sheets (comments stripped), with the at-rule headers it sits inside.
 *
 * @returns {Array<{selector: string, body: string, media: string[]}>}
 */
function allRules() {
  const source = readAppCss().replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  const stack = [];
  let head = '';
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '{') {
      stack.push({ header: head.trim(), start: i + 1 });
      head = '';
    } else if (ch === '}') {
      const open = stack.pop();
      if (open && !open.header.startsWith('@')) {
        rules.push({
          selector: open.header.replace(/\s+/g, ' '),
          body: source.slice(open.start, i),
          media: stack.map((s) => s.header).filter((h) => h.startsWith('@')),
        });
      }
      head = '';
    } else if (ch === ';' && stack.length === 0) {
      head = '';
    } else {
      head += ch;
    }
  }
  expect(rules.length).toBeGreaterThan(100);
  return rules;
}

export const RULES = allRules();

/** The bodies of every rule whose selector list contains `selector` exactly, outside any at-rule unless `media` is given. */
export function bodies(selector, media = null) {
  return RULES
    .filter((r) => r.selector.split(',').map((s) => s.trim()).includes(selector))
    .filter((r) => (media == null ? r.media.length === 0 : r.media.some((m) => m.includes(media))))
    .map((r) => r.body);
}

/** The declared value of `prop` across the matching rules, last wins; null when none declares it. */
export function declared(selector, prop, media = null) {
  const all = bodies(selector, media);
  expect(all.length, `no rule found for "${selector}"${media ? ` in ${media}` : ''}`).toBeGreaterThan(0);
  let value = null;
  for (const body of all) {
    const m = new RegExp(`(?:^|;)\\s*${escapeRegExp(prop)}\\s*:\\s*([^;]+)`, 'm').exec(body);
    if (m) value = m[1].trim().replace(/\s+/g, ' ');
  }
  return value;
}

