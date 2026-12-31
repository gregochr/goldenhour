import { describe, it, expect } from 'vitest';
import { declarations, parseRules, readLanding, siteTokens } from './landingCss.js';
import { AURORA_RAMP_STOPS, STOPS_DARK, STOPS_LIGHT } from '../utils/palette.js';
import { hexToken } from './themeCss.js';
import {
  FLOOR_WORDS, SCORE_WORDS, STANDOUT_WORD, TIDE_WORDS, VERDICT_WORDS, worthItCount,
} from '../utils/verdictWords.js';
import { tideCostSentence, wordUntilLine } from '../utils/verdictSentences.js';

/**
 * The guide's colour keys follow the app, in both themes (Fell F6, docs/engineering/fell-restyle-plan.md amendment 2): `.ramp` draws
 * `palette.js`'s dark stops, and its light stops under `prefers-color-scheme: light`; `.ramp-night` draws the aurora ramp (one
 * ramp, in both themes, as in the app); `.sw-tide` and the example verdict chips read the app's per-theme tokens. So the guide
 * cannot drift from the app. Reads `landing/guide/guide.css` and `landing/photocast.css` from disk.
 */
const rules = parseRules(readLanding('guide/guide.css'));
const hex2 = (n) => n.toString(16).padStart(2, '0');
const toHex = ([r, g, b]) => `#${hex2(r)}${hex2(g)}${hex2(b)}`.toUpperCase();

/** The rule for a selector in the base sheet or the light query (a later rule of the same selector wins). */
function rule(selector, light) {
  const hits = rules.filter((r) => r.selector === selector && r.light === light);
  if (!hits.length) throw new Error(`no ${light ? 'light ' : ''}rule for ${selector}`);
  return declarations(hits[hits.length - 1].body);
}

/** The colour stops of a `linear-gradient(90deg, ...)` as [{hex, pct|null}]. */
function stops(gradient) {
  const inner = /^linear-gradient\(90deg,(.*)\)$/.exec(gradient.replace(/\s+/g, ''))?.[1];
  if (!inner) throw new Error(`not a 90deg gradient: ${gradient}`);
  return [...inner.matchAll(/(#[0-9A-Fa-f]{6})([\d.]+%)?/g)].map((m) => ({ hex: m[1].toUpperCase(), pct: m[2] ? Number.parseFloat(m[2]) : null }));
}

/** The ramp's stops as the guide must draw them: the app's hex, at (score - 1) / 4 of the width. */
const expectedStops = (list) => list.map(({ score, hex }) => ({ hex, pct: ((score - 1) / 4) * 100 }));

describe('.ramp (the score key)', () => {
  it('draws the app\'s dark stops, at the app\'s positions, by default', () => {
    const got = stops(rule('.ramp', false).get('background'));
    expect(got.map((s) => s.hex)).toEqual(STOPS_DARK.map((s) => s.hex));
    got.forEach((s, i) => expect(s.pct ?? 0, s.hex).toBeCloseTo(expectedStops(STOPS_DARK)[i].pct, 5));
  });

  it('draws the app\'s light stops, at the app\'s positions, under prefers-color-scheme: light', () => {
    const got = stops(rule('.ramp', true).get('background'));
    expect(got.map((s) => s.hex)).toEqual(STOPS_LIGHT.map((s) => s.hex));
    got.forEach((s, i) => expect(s.pct ?? 0, s.hex).toBeCloseTo(expectedStops(STOPS_LIGHT)[i].pct, 5));
  });

  it('keeps a hairline on the pale light ramp so its first stop reads on the page', () => {
    expect(rule('.ramp', true).get('box-shadow')).toContain('inset');
  });
});

describe('.ramp-night (the aurora key)', () => {
  const night = stops(rule('.ramp.ramp-night', false).get('background'));

  it('draws the app\'s five aurora stops, evenly spaced, in both themes (the app has one aurora ramp)', () => {
    expect(night.map((s) => s.hex)).toEqual(AURORA_RAMP_STOPS.map(([, rgb]) => toHex(rgb)));
    night.forEach((s, i) => {
      if (s.pct !== null) expect(s.pct).toBeCloseTo((i / (night.length - 1)) * 100, 5);
    });
  });

  it('is not repainted in light (only given a hairline for its pale end)', () => {
    const light = rule('.ramp.ramp-night', true);
    expect(light.has('background')).toBe(false);
    expect(light.get('box-shadow')).toContain('inset');
  });
});

/**
 * Every site token that has an app twin, as site name -> app name. The site draws the app's colours, so each must equal the app's
 * value under the same theme. Site-only tokens, with no twin on purpose: `panel` (the story band, table heads and notes, a step
 * the app has no token for), `line-2` (the stronger hairline and hover fill), `hatch` (the stand-down hatch is canvas in the app)
 * and the two washes (the app draws its verdict washes inline).
 */
const TWINS = {
  bg: 'bg', surface: 'surface', chip: 'chip', ink: 'ink', 'ink-2': 'ink-2', 'ink-3': 'ink-3', line: 'line', edge: 'edge', on: 'on',
  'on-ink': 'on-ink', 'on-hover': 'on-hover', focus: 'focus', danger: 'danger', yours: 'yours', tide: 'tide',
  'verdict-4': 'verdict-4', 'verdict-5': 'verdict-5',
};

describe('the site tokens that mirror the app', () => {
  it.each(['dark', 'light'])('every site token with an app twin equals the app\'s value (%s)', (theme) => {
    const t = siteTokens(theme);
    Object.entries(TWINS).forEach(([site, app]) => {
      expect(t.get(`--${site}`)?.toUpperCase(), `--${site} vs --color-${app}`).toBe(hexToken(app, theme));
    });
  });

  it('declares only the site-only tokens that are documented, and every other colour token has an app twin', () => {
    const SITE_ONLY = ['panel', 'line-2', 'hatch', 'wash-4', 'wash-5', 'shadow', 'scrim', 'r', 'r-lg', 'body', 'color-scheme'];
    const names = [...siteTokens('dark').keys()].map((k) => k.replace(/^--/, ''));
    const stray = names.filter((n) => !(n in TWINS) && !SITE_ONLY.includes(n));
    expect(stray).toEqual([]);
  });

  it('draws the tide swatch from the --tide token', () => {
    expect(rule('.sw-tide', false).get('background')).toBe('var(--tide)');
  });

  it('the light tide swatch is #0B6F93', () => {
    expect(siteTokens('light').get('--tide').toUpperCase()).toBe('#0B6F93');
  });

  it('does not stop `.ui` wrapping on a phone (a nowrap chip overflowed the guide at 390)', () => {
    const phone = parseRules(readLanding('guide/guide.css')).filter((r) => r.selector === '.ui' && !r.light);
    expect(phone.length).toBeGreaterThan(1);
    expect(declarations(phone[phone.length - 1].body).get('white-space')).toBe('normal');
    expect(readLanding('guide/guide.css')).toMatch(/@media\s*\(max-width:639px\)\{\.ui\{white-space:normal\}\}/);
  });
  it('edges the light Worth it chip in its own colour, its wash being too faint to make a chip', () => {
    expect(rule('.v.go', true).get('box-shadow')).toBe('inset 0 0 0 1px var(--verdict-5)');
  });

  it('draws the three example chips as the app does: Worth it verdict-5 on its own wash, Maybe verdict-4 on its own, Poor ink-3 on the hatch', () => {
    expect(rule('.v.go', false).get('color')).toBe('var(--verdict-5)');
    expect(rule('.v.go', false).get('background')).toBe('var(--wash-5)');
    expect(rule('.v.maybe', false).get('color')).toBe('var(--verdict-4)');
    expect(rule('.v.maybe', false).get('background')).toBe('var(--wash-4)');
    expect(rule('.v.poor', false).get('color')).toBe('var(--ink-3)');
    expect(rule('.v.poor', false).get('background')).toContain('var(--hatch)');
    const t = siteTokens('dark');
    expect(t.get('--wash-5')).toContain('var(--verdict-5)');
    expect(t.get('--wash-4')).toContain('var(--verdict-4)');
  });
});

const { WORTH_IT, MAYBE, STAND_DOWN } = VERDICT_WORDS;
const chip = (tone, word) => `<span class="v ${tone}">${word}</span>`;
const CHIPS = [chip('go', WORTH_IT), chip('maybe', MAYBE), chip('poor', STAND_DOWN)];
const ui = (text) => `<span class="ui">${text}</span>`;
const NOTHING_BETTER = `nothing better than ${STAND_DOWN}`;
const poor = STAND_DOWN.toLowerCase();
const LEGEND_ENDS = `<span class="ui">${STAND_DOWN}</span> to <span class="ui">${WORTH_IT}</span>`;

/** Every place a guide page types a verdict word, visible text and image alt text alike. */
const GUIDE_PHRASES = {
  'finding-places': [
    `tomorrow's sunrise, ${WORTH_IT}, and tomorrow's sunset, ${MAYBE}`,
    `Hardraw Force, ${WORTH_IT}, and Ingleborough, ${STANDOUT_WORD}`,
  ],
  'getting-started': [
    ...CHIPS,
    `limit "${WORTH_IT}" to locations`,
    `Tap a ${WORTH_IT} or ${MAYBE} card`,
    `${ui(STAND_DOWN)} means the light is unlikely to reward a trip`,
    `${ui(STANDOUT_WORD)} is kept for the rare occasions`,
  ],
  map: [
    `sunrise or sunset is ${poor} and a nearby one is better`,
    `Best bet, ${WORTH_IT} for the Northumberland Coast`,
    `showing ${WORTH_IT} for the Yorkshire Dales`,
    `running from ${STAND_DOWN} to ${WORTH_IT}.`,
    `${LEGEND_ENDS} on the legend bar`,
    `never marked ${poor} for it`,
    `${WORTH_IT} marked ${STANDOUT_WORD} with medium confidence`,
    `shows the colour scale from ${LEGEND_ENDS}`,
    `a ${WORTH_IT} rating beside the sunrise and its time`,
    `Carrying ${WORTH_IT} · within 1h 30`,
    `${ui(WORTH_IT)}, ${ui(MAYBE)} or ${ui(STAND_DOWN)}, marked ${ui(STANDOUT_WORD)} where it applies`,
    ui(tideCostSentence(MAYBE, WORTH_IT)),
    `${ui(FLOOR_WORDS.ANY)}, ${ui(FLOOR_WORDS.MAYBE_UP)} (the usual setting) or ${ui(FLOOR_WORDS.WORTH_IT)}`,
  ],
  'ask-photocast': [
    `Bamburgh Castle is also rated ${WORTH_IT}`,
    `your Mary's is rated ${MAYBE}`,
    `Why is Steel Rigg ${WORTH_IT.toLowerCase()} at sunrise?`,
  ],
  'your-places': [
    ui(`Crimdon Beach Fri sunrise, ${WORTH_IT}`),
    `nothing better than ${STAND_DOWN},`,
    `A bookmarked ${MAYBE} place never beats an unbookmarked ${WORTH_IT} one`,
    `Bamburgh Castle is also rated ${WORTH_IT}.`,
    `your Mary's is rated ${MAYBE}`,
  ],
  'further-ahead': [`best Crimdon Beach · tide on the light →`],
  planning: [
    `today's sunrise and sunset cards, both ${WORTH_IT}, the sunset ringed in amber as Best this week`,
    `only the ones marked ${WORTH_IT} or ${MAYBE}`,
    `A hot topic on a ${WORTH_IT} sunrise`,
    `${ui(FLOOR_WORDS.ANY)}, ${ui(FLOOR_WORDS.MAYBE_UP)} or ${ui(FLOOR_WORDS.WORTH_IT)}. This works on Lite and Pro.`,
    `or ${ui(STANDOUT_WORD)} gained or lost`,
  ],
  'reading-the-forecast': [
    ...CHIPS,
    `<b>${STAND_DOWN} is about photography, not the weather.</b>`,
    `A ${STAND_DOWN} sunrise is often a perfectly clear one`,
    `which kind of ${STAND_DOWN} it is`,
    `When a ${STAND_DOWN} card's places are clear and dry`,
    `never appears on a ${MAYBE} or ${WORTH_IT} card`,
    `${ui(STANDOUT_WORD)} marks the very best of the ${WORTH_IT} ratings`,
    `<span>${STAND_DOWN}</span><span>${MAYBE}</span><span>${WORTH_IT}</span>`,
    `<dt>Colours, ${STAND_DOWN} to ${WORTH_IT}</dt>`,
    `running from ${STAND_DOWN} to ${WORTH_IT}`,
    ui(`${WORTH_IT} · ${worthItCount(23, 38, true)}`),
    ui(`${MAYBE} · ${worthItCount(8, 38, false)}`),
    ui(worthItCount(23, 38, true, 'Northumberland')),
    ui(wordUntilLine(WORTH_IT, 'last night')),
    `for ${STANDOUT_WORD}, the whole label in gold`,
  ],
  'this-week': [
    `The first, a ${STAND_DOWN} sunrise`,
    `${WORTH_IT}, ${MAYBE} or ${STAND_DOWN}, or a short note`,
    `A ${STAND_DOWN} sunrise can be a clear one, so when a ${STAND_DOWN} card's places`,
    `never appears on a ${MAYBE} or ${WORTH_IT} card`,
    'Best: Fri sunrise · Crimdon Beach ›',
    `Wed 25 · ${NOTHING_BETTER} ›`,
    `how many places are worth it in the region that looks best, such as ${ui(worthItCount(23, 38, true, 'Northumberland'))}`,
    `(or ${ui(`${STANDOUT_WORD}: Bamburgh`)})`,
  ],
};

describe('the guide\'s verdict words (verdict-words-plan.md R14)', () => {
  const rows = Object.entries(GUIDE_PHRASES).flatMap(([page, phrases]) => phrases.map((phrase) => [page, phrase]));

  it.each(rows)('%s words it as the app does: %s', (page, phrase) => {
    // Source lines wrap, so a phrase is matched across the break.
    expect(readLanding(`guide/${page}.html`).replace(/\s+/g, ' ')).toContain(phrase);
  });
});

describe('the public pages\' night words (night-words-plan.md N9, N10)', () => {
  const ui = (word) => `<span class="ui">${word}</span>`;
  const { WORTH_IT, MAYBE, STAND_DOWN } = VERDICT_WORDS;
  const promise = 'An aurora rating weighs how strong the display may be with the cloud, the moon and how dark the place is. '
    + 'It\'s not a promise that you\'ll see it.';
  const because = 'because a clear, moonless night suits many places at once';

  it.each([
    ['guide/night-sky.html', `rated in the same words as a sunrise or sunset, ${ui(WORTH_IT)}, ${ui(MAYBE)} or ${ui(STAND_DOWN)}`],
    ['guide/night-sky.html', `On an aurora night the very best are marked ${ui(STANDOUT_WORD)}.`],
    ['guide/night-sky.html', `A dark-sky night stops at ${ui(WORTH_IT)}, with no ${ui(STANDOUT_WORD)}, ${because}.`],
    ['guide/night-sky.html', `<span>${STAND_DOWN}</span><span>${MAYBE}</span><span>${WORTH_IT}</span>`],
    ['guide/night-sky.html', promise],
    ['guide/reading-the-forecast.html', `A dark-sky night stops at ${ui(WORTH_IT)}, with no ${ui(STANDOUT_WORD)}, ${because}.`],
    ['guide/reading-the-forecast.html', promise],
    ['faq.html', `A dark-sky night stops at ${WORTH_IT}, ${because}.`],
    ['faq.html', promise],
    ['guide/map.html', 'Aurora and dark-sky nights use the same three words.'],
  ])('%s says "%s"', (page, phrase) => {
    expect(readLanding(page).replace(/\s+/g, ' ')).toContain(phrase);
  });

  it.each(['faq.html', 'guide/night-sky.html', 'guide/map.html', 'guide/reading-the-forecast.html'])(
    '%s no longer says a night is told in stars', (page) => {
      // Alt text describes the pictures as they are, so it keeps their stars until they are retaken.
      const prose = readLanding(page).replace(/\salt="[^"]*"/g, '').replace(/\s+/g, ' ');
      expect(prose).not.toMatch(/stars[^.]{0,60}\b(aurora|dark-sky|astro)\b|go by the stars|rated in stars|on a night, or/i);
    });

  it('the night-sky page prints no star figure at all', () => {
    expect(readLanding('guide/night-sky.html').replace(/\salt="[^"]*"/g, '')).not.toContain('★');
  });
});

describe('the guide\'s sky and tide words (verdict-words-plan.md R4, R5, R14)', () => {
  const { STRONG, MODERATE, WEAK } = SCORE_WORDS;
  const { GOOD, OFF } = TIDE_WORDS;

  it.each([
    ['guide/reading-the-forecast.html', `Each reads <b>${STRONG}</b>, <b>${MODERATE}</b> or <b>${WEAK}</b>.`],
    ['guide/reading-the-forecast.html', `one can be ${STRONG} while the other is ${WEAK}`],
    ['guide/reading-the-forecast.html', `A morning with a ${WEAK} Red Sky`],
    ['guide/reading-the-forecast.html', `which reads <b>${GOOD}</b> or <b>${OFF}</b>`],
    ['guide/map.html', `each as ${STRONG}, ${MODERATE} or ${WEAK}, whether the tide is ${GOOD} or ${OFF}`],
    ['guide/index.html', `marked ${GOOD} or ${OFF}`],
    ['faq.html', `each as ${STRONG}, ${MODERATE} or ${WEAK}`],
    ['faq.html', `the tide as ${GOOD} or ${OFF}`],
  ])('%s says "%s"', (page, phrase) => {
    expect(readLanding(page)).toContain(phrase);
  });
});
