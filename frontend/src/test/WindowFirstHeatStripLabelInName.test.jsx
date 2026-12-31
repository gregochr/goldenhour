/**
 * The Plan heat card's control is a stretched button holding only its spoken name
 * (`docs/engineering/a11y-heat-card-plan.md`, WCAG 2.5.3 Label in Name).
 *
 * <p>The card used to be a `<button>` whose visible spans were all `aria-hidden`; axe's
 * `label-content-name-mismatch` counts such children as visible text, glues them together and wants the
 * run inside the name, which no sentence a person would want read aloud does. The card is now a `div`
 * holding one transparent `.wf-hc-hit` button whose ONLY content is the name sentence. This file pins the
 * parts of that split a screenshot cannot: axe's own rule, the conformance the rule stands for (axe finds
 * the rule INAPPLICABLE once the control has no visible text of its own, so the words are checked here
 * directly), the single owner of the name's id, and the keyboard and pointer routes into the control.
 *
 * <p>jsdom applies no stylesheet, so the `sr-only` text counts as visible to axe here and the rule runs
 * (and passes) rather than being inapplicable; the assertion is on VIOLATIONS either way.
 */
import React from 'react';
import {
  describe, it, expect, beforeEach, afterEach, vi,
} from 'vitest';
import {
  act, cleanup, render, screen, fireEvent, within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import WindowFirstHeatStrip from '../components/WindowFirstHeatStrip.jsx';
import { REST_LINES } from '../utils/restLine.js';
import { labelInNameResult } from './labelInNameCheck.js';
import { readAppCss } from './appCss.js';
import { spokenPlaceLine } from './spokenPlaceLine.js';

vi.mock('../utils/heatField.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    load: vi.fn(() => Promise.resolve({ type: 'FeatureCollection', features: [] })),
    land: vi.fn(() => ({ type: 'FeatureCollection', features: [] })),
    drawGeo: vi.fn(() => null),
  };
});
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: vi.fn(() => false) }));

const TODAY = '2026-10-05';
const TOMORROW = '2026-10-06';
const SUNSET = `${TODAY}:SUNSET`;

const card = (date, targetType, over = {}) => ({
  key: `${date}:${targetType}`,
  date,
  targetType,
  dow: 'Mon',
  sunrise: targetType === 'SUNRISE',
  label: `Tonight ${targetType === 'SUNRISE' ? 'Sunrise' : 'Sunset'}`,
  time: '17:41',
  verdict: 'WORTH_IT',
  verdictLabel: 'Worth it',
  bestRating: 4,
  pickKind: null,
  away: false,
  confidence: 'high',
  pool: [],
  reachMeasured: true,
  bestReach: null,
  badges: [],
  ...over,
});

const spot = {
  id: 1, name: 'Whitby', lat: 54.49, lng: -0.61, regionName: 'North York Moors & Coast',
  rid: 'North York Moors & Coast', skySubject: true, bortleClass: 3, scores: [4],
};
const SKY_POOL = Array.from({ length: 10 }, (_, i) => ({
  key: String(i + 1), locationId: i + 1, locationName: `Place ${i + 1}`, regionName: 'North York Moors & Coast',
  rating: 2, sky: 'CLEAR', driveMinutes: 30, solarEventTime: `${TODAY}T17:41:00`,
}));
const BEST_SPOT = {
  key: '1', locationId: 1, locationName: 'Whitby', regionName: 'North York Moors & Coast', rating: 4, driveMinutes: 30,
  solarEventTime: `${TODAY}T17:41:00`,
};
const UNRATED_SPOT = { ...BEST_SPOT, rating: null };
const SPOTS = [spot];
const pointsFor = (cards) => new Map(cards.filter((c) => !c.away).map((c) => [c.key, [{
  id: 1, name: 'Whitby', lat: 54.49, lng: -0.61, rid: 'North York Moors & Coast', r: [4],
}]]));

let originalGetContext;
let originalScroll;
beforeEach(() => {
  originalGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = () => ({});
  originalScroll = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  HTMLCanvasElement.prototype.getContext = originalGetContext;
  if (originalScroll) Element.prototype.scrollIntoView = originalScroll;
  else delete Element.prototype.scrollIntoView;
  vi.clearAllMocks();
});

async function renderStrip(cards, props = {}) {
  let view;
  await act(async () => {
    view = render(
      <WindowFirstHeatStrip
        cards={cards}
        pointSets={pointsFor(cards)}
        spots={SPOTS}
        todayStr={TODAY}
        onOpenWindow={() => {}}
        {...props}
      />,
    );
  });
  return view;
}

/** A card's served count of the places worth it, and the region it covers. */
const COUNTS = Object.freeze({ worthItCount: 23, placeCount: 38, countRegion: 'North York Moors & Coast' });

/** The variants the plan names: a rated card, both picks, an unscored card and an Ask-highlighted one. */
const VARIANTS = [
  ['a rated card', [card(TODAY, 'SUNSET')], {}],
  ['a sunrise card', [card(TOMORROW, 'SUNRISE', { time: '07:12' })], {}],
  ['a best pick', [card(TODAY, 'SUNSET', { pickKind: 'best' })], {}],
  ['an also-good pick', [card(TODAY, 'SUNSET', { pickKind: 'also' })], {}],
  ['an unscored card', [card(TODAY, 'SUNSET', { bestRating: null })], {}],
  ['an Ask-highlighted card', [card(TODAY, 'SUNSET', { pickKind: 'best' })], { highlightKeys: new Map([[SUNSET, 2]]) }],
  // The wording variants: each prints a DIFFERENT visible word than the rated card's ("unsettled", "Too few", "Poor").
  ['a blanked stand-down (visible "unsettled")', [card(TODAY, 'SUNSET', {
    verdict: 'STAND_DOWN', verdictLabel: 'Poor', blankedReason: 'STOOD_DOWN', verdictMean: null,
  })], {}],
  ['an UNRATED word (visible "Too few")', [card(TODAY, 'SUNSET', {
    verdict: 'UNRATED', verdictLabel: 'Too few rated', verdictMean: 3.6,
  })], {}],
  ['a STAND_DOWN word (visible "Poor")', [card(TODAY, 'SUNSET', {
    verdict: 'STAND_DOWN', verdictLabel: 'Poor', verdictMean: 2.0,
  })], {}],
  ['an Ask-ranked card (visible rank circle)', [card(TODAY, 'SUNSET')], { highlightKeys: new Map([[SUNSET, 3]]) }],
  // The sky words (sky-symbols-plan.md, SK2): the row's word and share, and the friendly line, are visible text.
  ['a Poor card over clear places (sky row and clear line)', [card(TODAY, 'SUNSET', {
    verdict: 'STAND_DOWN', verdictLabel: 'Poor', verdictMean: 2.0, pool: SKY_POOL,
  })], {}],
  ['a Maybe card over high cloud (sky row only)', [card(TODAY, 'SUNSET', {
    verdict: 'MAYBE', verdictLabel: 'Maybe', pool: SKY_POOL.map((s) => ({ ...s, sky: 'HIGH_CLOUD' })),
  })], {}],
  // The place line (strip-back-plan.md SB1): the best place's name, and the nearest-region lines with their colon and comma.
  ['a card naming its best place and the star mean', [card(TODAY, 'SUNSET', {
    verdictMean: 3.5, pool: [BEST_SPOT], bestReach: BEST_SPOT,
  })], {}],
  ['a card naming a Standout place', [card(TODAY, 'SUNSET', {
    verdictMean: 4.5, pool: [{ ...BEST_SPOT, rating: 5 }], bestReach: { ...BEST_SPOT, rating: 5 },
  })], {}],
  ['a card whose places are beyond the tier (Nearest: …, beyond 45 min)', [card(TODAY, 'SUNSET', {
    verdictMean: 3.5, reachLimitMinutes: 45, hotRegionName: 'Northumberland', pool: [UNRATED_SPOT],
  })], {}],
  ['a card whose places have no route (Nearest: …, no route from home)', [card(TODAY, 'SUNSET', {
    verdictMean: 3.5, reachLimitMinutes: 45, hotRegionName: 'Northumberland', pool: [UNRATED_SPOT], reachUnroutableRemoved: 2,
  })], {}],
  // The undecided note and its Best line (changeable-plan.md): the note's word and "wait and see" are visible text.
  // STAND_DOWN/Poor as the other blanked-note variants: jsdom applies no stylesheet, so an AWAITING card's hidden
  // "Not scored" word would count as visible here though the name (rightly) drops it beside a note.
  ['an undecided card (visible "undecided")', [card(TODAY, 'SUNSET', {
    verdict: 'STAND_DOWN', verdictLabel: 'Poor', blankedReason: 'CHANGEABLE', verdictMean: null, bestRating: null,
  })], {}],
  ['an undecided card with an empty pool (Best "wait and see")', [card(TODAY, 'SUNSET', {
    verdict: 'STAND_DOWN', verdictLabel: 'Poor', blankedReason: 'CHANGEABLE', verdictMean: null, pool: [],
    reachMeasured: false, bestRating: null,
  })], {}],
  // The rest line (rest-line-plan.md): a mixed-case line in the Best row of a stood-down card with an empty pool.
  ['a stood-down card with a rest line in its Best row', [card(TODAY, 'SUNSET', {
    verdict: 'STAND_DOWN', verdictLabel: 'Poor', blankedReason: 'STOOD_DOWN', blankedSky: 'RAIN', verdictMean: null,
    pool: [], bestRating: null,
  })], {}],
  ['a counted Worth it card', [card(TODAY, 'SUNSET', { ...COUNTS, verdictMean: 4 })], {}],
  ['a counted Maybe card', [card(TODAY, 'SUNSET', {
    ...COUNTS, verdict: 'MAYBE', verdictLabel: 'Maybe', verdictMean: 3,
  })], {}],
];

describe('WCAG 2.5.3, by axe\'s own rule (label-content-name-mismatch)', () => {
  it.each(VARIANTS)('reports no violation on %s', async (_name, cards, props) => {
    await renderStrip(cards, props);
    // The CARD, not the button: a regression that puts the visible spans back inside one control makes the
    // card's own button the offender, and the card is the element that contains whichever it is.
    const result = await labelInNameResult(screen.getByTestId('wf-heat-card'));
    expect(result.violations).toBe(0);
  });
});

describe('WCAG 2.5.3, by the words (the rule is inapplicable in a browser, so this keeps what it stands for)', () => {
  const nameOf = (button) => document.getElementById(button.getAttribute('aria-labelledby')).textContent.toLowerCase();

  it.each(VARIANTS)('names the visible time, verdict, sun word and pick word of %s', async (_name, cards, props) => {
    await renderStrip(cards, props);
    const control = screen.getByTestId('wf-heat-card-button');
    const name = nameOf(control);
    // The colon in "Nearest: X, beyond 45 min" is punctuation, not speech: the name says "nearest X, beyond 45 min".
    // The place line's one phrase is heard differently from how it is printed (see `spokenPlaceLine`).
    const words = (el) => spokenPlaceLine(el.textContent.trim()).toLowerCase().replace(/[.]$/, '').replace(/★/g, '').replace(/\s+/g, ' ').trim();
    const visible = ['wf-heat-time', 'wf-heat-verdict', 'wf-heat-sun', 'wf-heat-legend', 'wf-heat-blanked', 'wf-heat-ask-rank',
      'wf-heat-sky-word', 'wf-heat-sky-share', 'wf-heat-clear-line', 'wf-heat-count', 'wf-heat-best']
      .map((id) => [id, screen.queryByTestId(id)])
      .filter(([, el]) => el)
      // The count's full form is the one the name says; its other spans are the same figures, shortened by width.
      .map(([id, el]) => [id, id === 'wf-heat-count' ? el.querySelector('.wf-hc-count-full') : el])
      // Trailing punctuation is not spoken (the friendly line's full stop).
      .map(([id, el]) => (id === 'wf-heat-best' ? words(el).replace(/:/g, '') : words(el)));
    // A counted card draws its count, so a renamed id fails here rather than dropping out of the list above.
    expect(screen.queryByTestId('wf-heat-count') != null).toBe(cards.some((c) => c.worthItCount != null));
    const spoken = name;
    // The time, the verdict word and the sun word are on EVERY card; the pick word only on a pick.
    expect(visible.length).toBeGreaterThanOrEqual(3);
    visible.forEach((text) => expect(spoken, `"${text}"`).toContain(text));
    // And the same through the accessibility tree, not only the IDREF's text: for EVERY visible entry.
    visible.forEach((text) => {
      expect(control).toHaveAccessibleName(new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
    });
  });
});

describe('the wording variants really draw the words they are meant to check', () => {
  it.each([
    ['a blanked stand-down', VARIANTS[6], 'wf-heat-blanked'],
    ['an Ask-ranked card', VARIANTS[9], 'wf-heat-ask-rank'],
  ])('%s draws its own visible element (or the guard above proves nothing)', async (_n, [, cards, props], testId) => {
    await renderStrip(cards, props);
    expect(screen.getByTestId(testId).textContent.trim()).not.toBe('');
  });

  it.each([
    ['beyond the tier', 'a card whose places are beyond the tier', 'Nearest: Northumberland, beyond 45 min'],
    ['no route', 'a card whose places have no route', 'Nearest: Northumberland, no route from home'],
    ['the best place', 'a card naming its best place', 'Best: Whitby 4★'],
  ])('the %s variant draws its own place line, so the guard checks the colon and the comma', async (_n, label, text) => {
    const [, cards, props] = VARIANTS.find(([name]) => name.startsWith(label));
    await renderStrip(cards, props);
    expect(screen.getByTestId('wf-heat-best')).toHaveTextContent(text);
  });

  it('the rest-line variant draws a rest line from the wet sunset list in its Best row', async () => {
    const [, cards, props] = VARIANTS.find(([name]) => name.startsWith('a stood-down card with a rest line'));
    await renderStrip(cards, props);
    const text = screen.getByTestId('wf-heat-best').textContent.trim();
    expect(REST_LINES.WET.SUNSET).toContain(text);
    expect(screen.getByTestId('wf-heat-best')).toHaveAttribute('title', 'Ruled out by the weather');
  });

  it('the UNRATED variant prints the short form and the STAND_DOWN variant the word', async () => {
    await renderStrip(VARIANTS[7][1], VARIANTS[7][2]);
    expect(screen.getByTestId('wf-heat-verdict')).toHaveTextContent(/^Too few/);
    cleanup();
    await renderStrip(VARIANTS[8][1], VARIANTS[8][2]);
    expect(screen.getByTestId('wf-heat-verdict')).toHaveTextContent(/^Poor/);
  });
});

describe('the name has one owner', () => {
  it('puts the sentence only in the button: exactly one element carries its id, and the card has no other text', async () => {
    await renderStrip([card(TODAY, 'SUNSET', { pickKind: 'best' }), card(TOMORROW, 'SUNRISE')]);
    const cards = screen.getAllByTestId('wf-heat-card');
    expect(cards).toHaveLength(2);
    cards.forEach((el) => {
      const button = within(el).getByTestId('wf-heat-card-button');
      const id = button.getAttribute('aria-labelledby');
      expect(document.querySelectorAll(`[id="${id}"]`)).toHaveLength(1);
      expect(button.contains(document.getElementById(id)), 'the sentence is inside the button').toBe(true);
      // Nothing is read outside the button and the `aria-hidden` spans: take both away and no text is left.
      const rest = el.cloneNode(true);
      rest.querySelectorAll('[data-testid="wf-heat-card-button"], [aria-hidden="true"]').forEach((n) => n.remove());
      expect(rest.textContent.trim()).toBe('');
      // The button's own content is the sentence and nothing else.
      expect(button.textContent).toBe(document.getElementById(id).textContent);
      expect(button.children).toHaveLength(1);
      // `type="button"`: a bare button submits a form it is ever placed in.
      expect(button).toHaveAttribute('type', 'button');
    });
  });

  it('keeps an away cell exactly as it was: its sentence in the body, no button, no control mark', async () => {
    await renderStrip([card(TODAY, 'SUNSET', { away: true })]);
    const away = screen.getByTestId('wf-heat-card');
    expect(away).toHaveAttribute('data-away', 'true');
    expect(away).not.toHaveAttribute('data-control');
    expect(within(away).queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryByTestId('wf-heat-card-button')).toBeNull();
    expect(away.querySelectorAll('.sr-only[id^="wf-heat-name-"]')).toHaveLength(1);
  });
});

describe('the routes into the control', () => {
  it('one Tab stop per control card, never the away cell, and Enter and Space each open the window once', async () => {
    const onOpenWindow = vi.fn();
    const cards = [card(TODAY, 'SUNSET'), card(TOMORROW, 'SUNRISE'), card(TOMORROW, 'SUNSET', { away: true })];
    await renderStrip(cards, { onOpenWindow });
    const user = userEvent.setup();

    // One stop per control card: tabbable things inside a card are its one button and nothing else, and the
    // away cell holds none. (The strip's own lens bar and tiles are tab stops too, so this counts by card.)
    const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]';
    const tabbable = (el) => [el, ...el.querySelectorAll(FOCUSABLE)]
      .filter((n) => n.matches(FOCUSABLE) && n.getAttribute('tabindex') !== '-1');
    const rendered = screen.getAllByTestId('wf-heat-card');
    expect(rendered).toHaveLength(3);
    rendered.forEach((el) => {
      if (el.hasAttribute('data-away')) expect(tabbable(el)).toHaveLength(0);
      else expect(tabbable(el)).toEqual([within(el).getByTestId('wf-heat-card-button')]);
    });
    const buttons = screen.getAllByTestId('wf-heat-card-button');
    expect(buttons).toHaveLength(2);
    // And Tab really does walk onto them, in order, with the card `div`s skipped.
    const stops = [];
    const visited = [];
    for (let i = 0; i < 80 && stops.length < 2; i += 1) {
      await user.tab();
      visited.push(document.activeElement);
      if (buttons.includes(document.activeElement)) stops.push(document.activeElement);
    }
    expect(stops).toEqual(buttons);
    // Every stop on the way, not only the ones that are buttons: the card `div` is never one of them.
    expect(visited.filter((el) => el.getAttribute('data-testid') === 'wf-heat-card')).toEqual([]);
    const first = buttons[0];
    first.focus();
    await user.keyboard('{Enter}');
    expect(onOpenWindow).toHaveBeenCalledTimes(1);
    await user.keyboard(' ');
    expect(onOpenWindow).toHaveBeenCalledTimes(2);
  });

  it('a pointer click on the card focuses its button before opening the window, so focus has an address to return to', async () => {
    const onOpenWindow = vi.fn(() => { expect(document.activeElement).toBe(screen.getByTestId('wf-heat-card-button')); });
    await renderStrip([card(TODAY, 'SUNSET')], { onOpenWindow });
    const user = userEvent.setup();

    expect(document.body).toHaveFocus();
    await user.click(screen.getByTestId('wf-heat-time'));

    expect(onOpenWindow).toHaveBeenCalledTimes(1);
    expect(onOpenWindow).toHaveBeenCalledWith(SUNSET);
    expect(screen.getByTestId('wf-heat-card-button')).toHaveFocus();
  });

  it('a click on the card itself opens it once', async () => {
    const onOpenWindow = vi.fn();
    await renderStrip([card(TODAY, 'SUNSET')], { onOpenWindow });
    fireEvent.click(screen.getByTestId('wf-heat-card'));
    expect(onOpenWindow).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('wf-heat-card-button')).toHaveFocus();
  });
});

describe('the hit button\'s stylesheet (jsdom applies none, so it is read as text, like askPlanCss.test.js)', () => {
  const css = readAppCss().replace(/\/\*[\s\S]*?\*\//g, '');
  const body = (selector) => {
    const at = css.indexOf(`\n${selector} {`);
    expect(at, `${selector} must have a rule`).toBeGreaterThanOrEqual(0);
    return css.slice(at, css.indexOf('}', at));
  };

  it('stretches over the card, transparent, and never takes a pointer (the card keeps its tooltips, legend and cursor)', () => {
    const rule = body('.wf-hc-hit');
    expect(rule).toMatch(/position:\s*absolute/);
    expect(rule).toMatch(/inset:\s*0\b/);
    expect(rule).toMatch(/pointer-events:\s*none/);
    expect(rule).toMatch(/background:\s*transparent/);
    expect(rule).toMatch(/cursor:\s*inherit/);
  });

  it('draws the focus ring itself, in gold at 2px', () => {
    const rule = body('.wf-hc-hit:focus-visible');
    expect(rule).toMatch(/outline:\s*2px solid var\(--color-focus\)/);
  });

  it('on a coarse pointer the button takes the touch and every other child of the card passes it through', () => {
    // Explore-by-touch resolves what is under a fingertip by layout hit testing, which must land on the NAMED button.
    const at = css.indexOf('@media (pointer: coarse) {');
    expect(at, 'the touch rule must exist').toBeGreaterThanOrEqual(0);
    const block = css.slice(at, css.indexOf('\n}', at));
    expect(block).toMatch(/\.wf-hc-hit\s*\{\s*pointer-events:\s*auto/);
    expect(block).toMatch(/div\.wf-hc:where\(\[data-control\]\) > :not\(\.wf-hc-hit\)\s*\{\s*pointer-events:\s*none/);
  });

  it('sets pointer-events back on nothing inside the card (a descendant that did would stay touchable)', () => {
    const rules = [...css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)]
      .filter(([, sel, decl]) => /pointer-events:\s*auto/.test(decl) && /\.wf-(hc|tlab|hm)\b/.test(sel));
    // The one exception is the hit button itself (twice: the touch arm, and no other).
    rules.forEach(([, sel]) => expect(sel).toContain('.wf-hc-hit'));
  });

  it('leaves no `button.wf-hc` selector behind: the control card is a `div`', () => {
    expect(css).not.toMatch(/button\.wf-hc/);
  });
});
