import { describe, it, expect, beforeEach, vi } from 'vitest';

// Loaded afresh in each test so the module-level wire-kind, settled-phase and meridiem tables are evaluated during a test.
let KIND;
let SETTLED_PHASES;
let shortWindow;

beforeEach(async () => {
  vi.resetModules();
  ({ KIND, SETTLED_PHASES, shortWindow } = await import('../utils/askModel.js'));
});

describe('askModel — the wire kinds and the settled phases', () => {
  it('names the three wire kinds', () => {
    expect(KIND).toEqual({ READY: 'ready', OWN: 'own', CANT: 'cant' });
  });

  it('lists the phases with something on screen to keep, minimise or end', () => {
    expect(SETTLED_PHASES).toEqual(['answer', 'plan', 'cant', 'error']);
    expect(Object.isFrozen(SETTLED_PHASES)).toBe(true);
  });

  it('words a sunrise window AM and a sunset window PM', () => {
    expect(shortWindow({ date: '2026-08-06', targetType: 'SUNRISE' })).toBe('Thu AM');
    expect(shortWindow({ date: '2026-08-06', targetType: 'SUNSET' })).toBe('Thu PM');
  });
});
