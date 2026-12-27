import { describe, it, expect } from 'vitest';
import { sourceFiles } from './srcFiles.js';

/**
 * A Tailwind arbitrary value (`bg-[rgba(1,2,3,0.5)]`) ends at the first space, so a space inside the brackets makes
 * the class generate nothing and the style silently vanishes. Spaces are written `_`. This scans every JS/JSX source
 * file for a utility whose `[...]` holds whitespace and fails with file:line.
 */
const ARBITRARY_WITH_SPACE = /(?<![\w\]])[a-z][\w:!/.-]*-\[[^\]'"`\n]*\s[^\]'"`\n]*\]/g;

export function findSpacedArbitraryValues(text) {
  const hits = [];
  text.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(ARBITRARY_WITH_SPACE)) hits.push({ line: i + 1, text: m[0] });
  });
  return hits;
}

describe('Tailwind arbitrary values', () => {
  it('the scanner sees a spaced value and ignores an underscored one', () => {
    expect(findSpacedArbitraryValues('x "bg-[rgba(1, 2, 3,0.5)]"')).toHaveLength(1);
    expect(findSpacedArbitraryValues('x "bg-[rgba(1,2,3,0.5)] shadow-[inset_0_0_1px_red]"')).toHaveLength(0);
  });

  it('no class string in src holds whitespace inside [...]', () => {
    const bad = [];
    for (const { file, text } of sourceFiles(['.js', '.jsx'])) {
      for (const hit of findSpacedArbitraryValues(text)) bad.push(`${file}:${hit.line}  ${hit.text}`);
    }
    expect(bad).toEqual([]);
  });
});
