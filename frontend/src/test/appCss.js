import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * The app's stylesheet text as one document, in the order the browser meets it: `index.css` (the entry's sheet), then
 * `map.css` and `planPage.css` (loaded with the lazy map and plan-page chunks, so after it). The `@reference` line that
 * lets Tailwind build `map.css` on its own is dropped: it is a build instruction, not a rule.
 *
 * A test that hands the text back to Tailwind's compiler, or that reads tokens and `@theme`, reads `index.css` alone.
 *
 * @returns {string} the sheets, comments included
 */
export function readAppCss() {
  const read = (name) => readFileSync(resolve(process.cwd(), 'src', name), 'utf8');
  return `${read('index.css')}\n${read('map.css').replace(/^@reference [^\n]*\n/m, '')}\n${read('planPage.css')}`;
}
