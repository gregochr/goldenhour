import { describe, it, expect } from 'vitest';
import { declared, bodies, RULES } from './cssRuleKit.js';

/**
 * The wide masthead row's rules for the room a docked column leaves (`index.css`, "fits its ROOM"). jsdom has no layout,
 * so this pins the thresholds and the selectors; `e2e/smoke/masthead-docked.spec.js` measures the boxes.
 */

const WIDE = 'min-width: 1024px';
const pillWords = {
  DEGRADED: ".wf-mast-pill:not([data-status='UP']):not([data-status='DOWN']) .wf-mast-pill-word",
  DOWN: ".wf-mast-pill[data-status='DOWN'] .wf-mast-pill-word",
  UP: ".wf-mast-pill[data-status='UP'] .wf-mast-pill-word",
};
const DRAWN = '.wf-mast-tools:has(.wf-mast-askwrap:not(:empty)) ';

/** The declared value of `prop` in the rule for `selector` inside the named container query. */
const inContainer = (selector, prop, query) => declared(selector, prop, `@container ${query}`);

describe('the masthead tools cluster is its own size container from 1024px', () => {
  it('names it, and only inside the desktop media query', () => {
    expect(declared('.wf-mast-tools', 'container', WIDE)).toBe('wf-masttools / inline-size');
    expect(declared('.wf-mast-tools', 'container')).toBeNull();
  });

  it('keeps the pill a 24px target that the row never squeezes', () => {
    expect(declared('.wf-mast-pill', 'flex', WIDE)).toBe('none');
    expect(declared('.wf-mast-pill', 'min-width', WIDE)).toBe('24px');
    expect(declared('.wf-mast-pill', 'min-height', WIDE)).toBe('24px');
  });

  it.each([
    ['DEGRADED', 549, 281],
    ['DOWN', 526, 258],
    ['UP', 505, 237],
  ])('the %s pill sheds its words (read, not drawn) at %ipx beside Ask and %ipx without it', (status, drawn, absent) => {
    const beside = `${DRAWN}${pillWords[status]}`;
    expect(inContainer(beside, 'position', `wf-masttools (max-width: ${drawn}px)`)).toBe('absolute');
    expect(inContainer(beside, 'clip', `wf-masttools (max-width: ${drawn}px)`)).toBe('rect(0, 0, 0, 0)');
    expect(inContainer(beside, 'display', `wf-masttools (max-width: ${drawn}px)`)).toBeNull();
    expect(inContainer(pillWords[status], 'position', `wf-masttools (max-width: ${absent}px)`)).toBe('absolute');
  });

  it('folds Ask by the room: everyone at 396px, and an admin (beside the pill) at 437px', () => {
    expect(inContainer('.wf-mast-wide .wf-mast-askwrap', 'flex', 'wf-masttools (max-width: 396px)')).toBe('0 0 48px');
    expect(inContainer('.wf-mast-tools:has(.wf-mast-pill) .wf-mast-askwrap', 'flex', 'wf-masttools (max-width: 437px)'))
      .toBe('0 0 48px');
  });

  it('the fold rule comes after the 260px floor it overrides, so it wins the tie', () => {
    const index = (test) => RULES.findIndex(test);
    const floor = index((r) => r.selector === '.wf-mast-wide .wf-mast-askwrap' && /min-width:\s*260px/.test(r.body));
    const fold = index((r) => r.selector === '.wf-mast-wide .wf-mast-askwrap'
      && r.media.some((m) => m.includes('max-width: 396px')));
    expect(floor).toBeGreaterThanOrEqual(0);
    expect(fold).toBeGreaterThan(floor);
  });

  it("keeps the pill's disc its status colour under forced colours, where backgrounds are dropped", () => {
    expect(declared('.wf-mast-pill-disc', 'forced-color-adjust', 'forced-colors: active')).toBe('none');
  });

  it("drops Find's key cap under 260px", () => {
    expect(inContainer('.wf-findfield kbd', 'display', 'wf-masttools (max-width: 259px)')).toBe('none');
  });
});

describe('the strip gives way in a docked row', () => {
  const AWAY = 'wf-mastrow (min-width: 760px) and (max-width: 919px)';
  const NARROW = 'wf-mastrow (max-width: 619px)';

  it('an away place is capped at 160px with the event words read, not drawn, from 760px to 919px', () => {
    expect(inContainer('.wf-today .wf-today-place', 'max-width', AWAY)).toBe('160px');
    expect(inContainer('.wf-today:has(.wf-today-place) .wf-today-word', 'position', AWAY)).toBe('absolute');
  });

  it('the narrowest rows lose the strip margin, cap the place at 52px and let Find go to 64px', () => {
    expect(inContainer('.wf-today', 'margin-left', NARROW)).toBe('0');
    expect(inContainer('.wf-today .wf-today-place', 'max-width', NARROW)).toBe('52px');
    expect(inContainer('.wf-findfield', 'min-width', NARROW)).toBe('64px');
    expect(bodies('.wf-today .wf-today-place', NARROW)).toHaveLength(1);
  });
});
