import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { VERDICT_WORD_TONE, verdictWordTone } from '../utils/heatCardView.js';
import { regexEscape } from './regexEscape.js';

/**
 * ONE colour per served tier on every surface (Fell F3b, planner decision): the card word, the window pill, the panels,
 * the jump list, the peek sheets, the map pick rank and Ask's score words all read the same token for the same tier.
 * jsdom cannot resolve `var()`, so this reads the declaration text.
 */
const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

const TIERS = ['WORTH_IT', 'MAYBE', 'STAND_DOWN'];
/** Each surface's selector for a tier's word, with the attribute it keys on. */
const SURFACES = {
  card: (tier) => `.wf-hc-vd[data-tone="${verdictWordTone(tier)}"]`,
  pill: (tier) => `.wf-win-verdict[data-tier="${tier}"] .wf-win-verdict-word`,
  panelVerdict: (tier) => `.wf-win-panel-verdict[data-tier="${tier}"]`,
  panelWord: (tier) => `.wf-win-panel-word[data-tier="${tier}"]`,
  jump: (tier) => `.wf-jump-word[data-tier="${tier}"]`,
  peek: (tier) => `.wf-map-peek-v-verdict[data-tier="${tier}"]`,
  peekWindow: (tier) => `.wf-map-peek-wr-verdict[data-tier="${tier}"]`,
  pickRank: (tier) => `.wf-maplab-pick-r[data-tier='${tier}']`,
  ask: (tier) => `.wf-ask-sc[data-tier="${tier}"]`,
};

const colourOf = (selector) => {
  const m = new RegExp(`${regexEscape(selector)}\\s*\\{\\s*color:\\s*var\\(--color-([\\w-]+)\\)`).exec(css);
  return m ? m[1] : null;
};

describe('the same served tier gives the same tone on every surface', () => {
  it.each(TIERS)('%s', (tier) => {
    const expected = verdictWordTone(tier);
    for (const [name, selector] of Object.entries(SURFACES)) {
      expect(colourOf(selector(tier)), `${name} ${tier}`).toBe(expected);
    }
  });

  it('the table is verdict-5 / verdict-4 / ink-3 for the three judgements', () => {
    expect(TIERS.map((t) => VERDICT_WORD_TONE[t])).toEqual(['verdict-5', 'verdict-4', 'ink-3']);
  });

  it('every tone the card can return has a rule on the card word', () => {
    for (const tone of new Set(Object.values(VERDICT_WORD_TONE))) {
      expect(css, tone).toContain(`.wf-hc-vd[data-tone="${tone}"] { color: var(--color-${tone}); }`);
    }
  });
});
