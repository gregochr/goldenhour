import { describe, it, expect } from 'vitest';
import { declared, RULES } from './cssRuleKit.js';

/**
 * The wide masthead row's rules for the room it has (`index.css`, "fits its ROOM"), from 640px: a narrow window, or a
 * docked column on a desktop one. jsdom has no layout, so this pins the thresholds and the selectors;
 * `e2e/smoke/masthead-docked.spec.js` measures the boxes.
 */

const WIDE = '@media (min-width: 760px), (min-width: 640px) and (orientation: landscape)';
const DESKTOP = '@media (min-width: 1024px)';
const TABLET = '@media (min-width: 760px) and (max-width: 1023px), (min-width: 640px) and (max-width: 1023px) and (orientation: landscape)';
const AWAY = '@container wf-mastrow (width > 759px) and (max-width: 919px)';
const NARROW = '@container wf-mastrow (max-width: 619px)';
const tools = (px) => `@container wf-masttools (max-width: ${px}px)`;

const pillWords = {
  DEGRADED: ".wf-mast-pill:not([data-status='UP']):not([data-status='DOWN']) .wf-mast-pill-word",
  DOWN: ".wf-mast-pill[data-status='DOWN'] .wf-mast-pill-word",
  UP: ".wf-mast-pill[data-status='UP'] .wf-mast-pill-word",
};
const DRAWN = '.wf-mast-tools:has(.wf-mast-askwrap:not(:empty)) ';

/** The rules for `selector` under exactly these at-rule headers: the media query, and any container query inside it. */
const rulesAt = (selector, ...headers) => RULES.filter((r) => r.selector.split(',').map((s) => s.trim()).includes(selector)
  && r.media.length === headers.length && headers.every((h, i) => r.media[i] === h));

/**
 * The declared value of `prop` there, last wins; null when none declares it. Both headers are matched whole, so a value in
 * the desktop block cannot stand in for the tablet one, or the other way round.
 */
function declaredAt(selector, prop, ...headers) {
  const all = rulesAt(selector, ...headers);
  expect(all.length, `no rule found for "${selector}" in ${headers.join(' ')}`).toBeGreaterThan(0);
  let value = null;
  for (const { body } of all) {
    const found = body.split(';').map((d) => d.split(':')).find(([name]) => name.trim() === prop);
    if (found) value = found.slice(1).join(':').trim();
  }
  return value;
}

describe('the masthead tools cluster is its own size container from 640px', () => {
  it('names it, and never on a phone', () => {
    expect(declaredAt('.wf-mast-tools', 'container', WIDE)).toBe('wf-masttools / inline-size');
    expect(declared('.wf-mast-tools', 'container')).toBeNull();
  });

  it('keeps the pill a 24px target that the row never squeezes', () => {
    expect(declaredAt('.wf-mast-pill', 'flex', WIDE)).toBe('none');
    expect(declaredAt('.wf-mast-pill', 'min-width', WIDE)).toBe('24px');
    expect(declaredAt('.wf-mast-pill', 'min-height', WIDE)).toBe('24px');
  });

  it("keeps the pill's disc its status colour under forced colours, where backgrounds are dropped", () => {
    expect(declared('.wf-mast-pill-disc', 'forced-color-adjust', 'forced-colors: active')).toBe('none');
  });
});

describe.each([
  ['from 1024px', DESKTOP, [['DEGRADED', 549, 281], ['DOWN', 526, 258], ['UP', 505, 237]]],
  ['from 640px to 1023px', TABLET, [['DEGRADED', 356, 256], ['DOWN', 333, 233], ['UP', 312, 212]]],
])('the admin pill %s', (_band, media, thresholds) => {
  it.each(thresholds)('%s sheds its words (read, not drawn) at %ipx beside Ask and %ipx without it', (status, drawn, absent) => {
    const beside = `${DRAWN}${pillWords[status]}`;
    expect(declaredAt(beside, 'position', media, tools(drawn))).toBe('absolute');
    expect(declaredAt(beside, 'clip', media, tools(drawn))).toBe('rect(0, 0, 0, 0)');
    expect(declaredAt(beside, 'display', media, tools(drawn))).toBeNull();
    expect(declaredAt(pillWords[status], 'position', media, tools(absent))).toBe('absolute');
    expect(declaredAt(pillWords[status], 'clip', media, tools(absent))).toBe('rect(0, 0, 0, 0)');
  });
});

describe('Ask gives way to the pill', () => {
  const FOLD = '.wf-mast-tools:has(.wf-mast-pill) .wf-mast-askwrap';

  it('from 1024px folds by the room: everyone at 396px, and an admin (beside the pill) at 437px', () => {
    expect(declaredAt('.wf-mast-wide .wf-mast-askwrap', 'flex', DESKTOP, tools(396))).toBe('0 0 48px');
    expect(declaredAt(FOLD, 'flex', DESKTOP, tools(437))).toBe('0 0 48px');
    // Without these the 260px floor wins over the fold.
    expect(declaredAt('.wf-mast-wide .wf-mast-askwrap', 'min-width', DESKTOP, tools(396))).toBe('0');
    expect(declaredAt(FOLD, 'min-width', DESKTOP, tools(437))).toBe('0');
  });

  it('under 1024px narrows its 92px wrapper to 48px for an admin at 237px, and leaves the 92px rule in place', () => {
    expect(declaredAt(FOLD, 'flex', TABLET, tools(237))).toBe('0 0 48px');
    expect(declared('.wf-mast-wide .wf-mast-askwrap', 'flex', 'max-width: 1023px')).toBe('0 0 92px');
  });

  it('the fold rule comes after the 260px floor it overrides, so it wins the tie', () => {
    const index = (test) => RULES.findIndex(test);
    const floor = index((r) => r.selector === '.wf-mast-wide .wf-mast-askwrap' && /min-width:\s*260px/.test(r.body));
    const fold = index((r) => r.selector === '.wf-mast-wide .wf-mast-askwrap'
      && r.media.some((m) => m.includes('max-width: 396px')));
    expect(floor).toBeGreaterThanOrEqual(0);
    expect(fold).toBeGreaterThan(floor);
  });

  it("from 1024px drops Find's key cap under 260px", () => {
    expect(declaredAt('.wf-findfield kbd', 'display', DESKTOP, tools(259))).toBe('none');
  });
});

describe('the strip gives way in a narrow row', () => {
  const PLACE = '.wf-today .wf-today-place';

  it('an away place is capped at 160px with the event words read, not drawn, from 760px to 919px at every wide width', () => {
    expect(declaredAt(PLACE, 'max-width', WIDE, AWAY)).toBe('160px');
    expect(declaredAt('.wf-today:has(.wf-today-place) .wf-today-word', 'position', WIDE, AWAY)).toBe('absolute');
    expect(rulesAt(PLACE, DESKTOP, AWAY)).toHaveLength(0);
  });

  it('from 1024px the narrowest rows lose the strip margin, cap the place at 52px and let Find go to 64px', () => {
    expect(declaredAt('.wf-today', 'margin-left', DESKTOP, NARROW)).toBe('0');
    expect(declaredAt(PLACE, 'max-width', DESKTOP, NARROW)).toBe('52px');
    expect(declaredAt('.wf-findfield', 'min-width', DESKTOP, NARROW)).toBe('64px');
    expect(rulesAt(PLACE, DESKTOP, NARROW)).toHaveLength(1);
  });

  it('from 640px to 1023px only an away strip loses its margin and caps the place at 52px', () => {
    const strip = '.wf-today:has(.wf-today-place)';
    const place = `${strip} .wf-today-place`;
    expect(declaredAt(strip, 'margin-left', TABLET, NARROW)).toBe('0');
    expect(declaredAt(strip, 'gap', TABLET, NARROW)).toBe('10px');
    expect(declaredAt(place, 'max-width', TABLET, NARROW)).toBe('52px');
    expect(rulesAt('.wf-today', TABLET, NARROW)).toHaveLength(0);
  });
});
