import { describe, it, expect } from 'vitest';
import { bodies, declared } from './cssRuleKit.js';

/**
 * The Ask dock on the side-column scale (docs/engineering/map-place-panel-plan.md P3, K6; section 6 #28 to #30),
 * asserted against the REAL `index.css` with the shared rule reader. The suite runs with `css: false`, so only a
 * cascade test can see that the dock's sizes are written as intended; whether Chrome honours them is a measurement.
 */
const FINE = '(pointer: fine) and (not (any-pointer: coarse))';
const DOCK = '.wf-ask-dock[data-band]';

describe('the dock\'s scale properties', () => {
  const FINE_VALUES = {
    '--side-k': '10px',
    '--side-k-w': '600',
    '--side-k-ls': '0.1em',
    '--side-val': '11px',
    '--side-row': '13px',
    '--side-row-h': '36px',
    '--side-prose': '14px',
    '--side-prose-lh': '1.5',
    '--side-ctl-h': '34px',
    '--side-radius': 'var(--r-ctl)',
  };

  it.each(Object.entries(FINE_VALUES))('%s is %s for a mouse-only laptop', (prop, value) => {
    expect(declared(DOCK, prop, FINE)).toBe(value);
  });

  it('is set nowhere else, so a coarse pointer, the tablet and the phone sheet keep today\'s sizes', () => {
    for (const prop of Object.keys(FINE_VALUES)) {
      expect(bodies(DOCK).join(';'), prop).not.toContain(prop);
    }
  });

  it('the media block sets only properties (the Ask guard forbids sizes in a media block naming the thread or safety rules)', () => {
    const [block] = bodies(DOCK, FINE);
    const decls = block.split(';').map((d) => d.trim()).filter(Boolean);
    expect(decls.length).toBe(Object.keys(FINE_VALUES).length);
    expect(decls.every((d) => d.startsWith('--side-'))).toBe(true);
  });
});

describe('the rules read the scale with today\'s value as the fallback', () => {
  const READS = [
    ['.wf-ask-k', 'font-size', 'var(--side-k, 9px)'],
    ['.wf-ask-k', 'letter-spacing', 'var(--side-k-ls, .12em)'],
    ['.wf-ask-dock-t', 'font-size', 'var(--side-k, 10px)'],
    ['.wf-ask-dock-t', 'letter-spacing', 'var(--side-k-ls, .12em)'],
    ['.wf-ask-evc-k', 'font-size', 'var(--side-k, 10px)'],
    ['.wf-ask-cant-k', 'font-size', 'var(--side-k, 10px)'],
    ['.wf-ask-dock-ctx', 'font-size', 'var(--side-val, 10px)'],
    ['.wf-ask-cx', 'font-size', 'var(--side-val, 10.5px)'],
    ['.wf-ask-sug', 'font-size', 'var(--side-row, 14px)'],
    ['.wf-ask-sug', 'min-height', 'var(--side-row-h, 44px)'],
    ['.wf-ask-nm', 'font-size', 'var(--side-row, 15px)'],
    ['.wf-ask-why', 'font-size', 'var(--side-prose, 13px)'],
    ['.wf-ask-why', 'line-height', 'var(--side-prose-lh, 1.45)'],
    ['.wf-ask-evc-why', 'font-size', 'var(--side-prose, 13px)'],
    ['.wf-ask-why2', 'font-size', 'var(--side-prose, 13px)'],
    ['.wf-ask-cant-t', 'font-size', 'var(--side-prose, 14px)'],
    ['.wf-ask-in-field', 'height', 'var(--side-ctl-h, 44px)'],
    ['.wf-ask-in-field', 'border-radius', 'var(--side-radius, var(--r-panel))'],
    ['.wf-ask-in-go', 'width', 'var(--side-ctl-h, 44px)'],
    ['.wf-ask-in-go', 'height', 'var(--side-ctl-h, 44px)'],
    ['.wf-ask-in-go', 'border-radius', 'var(--side-radius, var(--r-panel))'],
    ['.wf-ask-in-go', 'font-size', 'var(--side-row, 16px)'],
    ['.wf-ask-clear', 'min-height', 'var(--side-ctl-h, 44px)'],
    ['.wf-ask-act', 'min-height', 'var(--side-ctl-h, 34px)'],
  ];

  it.each(READS)('%s %s is %s', (selector, prop, value) => {
    expect(declared(selector, prop)).toBe(value);
  });

  it('leaves the base question field at 16px and the bone edge for the phone sheet and the map peek', () => {
    expect(declared('.wf-ask-in-field', 'font-size')).toBe('16px');
    expect(declared('.wf-ask-in-field', 'border')).toBe('1px solid rgba(242, 231, 211, .4)');
  });
});

describe('the field borders (K6)', () => {
  const GOLD = 'rgba(201, 162, 75, .6)';

  it('the masthead field is gold at .6 (3.42:1 on the surface, 3.71:1 on the page)', () => {
    expect(declared('.wf-askf', 'border')).toBe(`1px solid ${GOLD}`);
  });

  it('the dock input alone is gold at .6, and a locked field keeps its quiet edge', () => {
    expect(declared('.wf-ask-dock[data-band] .wf-ask-in-field:not([aria-disabled="true"])', 'border-color')).toBe(GOLD);
    expect(declared('.wf-ask-in-field[aria-disabled="true"]', 'border-color')).toBe('var(--color-plex-border-light)');
  });
});
