import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * The level table and the impact matrix are module constants, so each test loads the module fresh: a table is only
 * proved by a run that reads it after loading.
 */

let mod;

beforeEach(async () => {
  vi.resetModules();
  mod = await import('../utils/warnings.js');
});

describe('the official level table', () => {
  it('carries each level\'s word, rank, colour, ink and classes exactly as the style guide pairs them', () => {
    expect(mod.WARNING_LEVELS).toEqual({
      RED: { word: 'Red', rank: 3, hex: '#ca0a37', ink: '#ffffff', classes: 'bg-[#ca0a37] text-white' },
      AMBER: { word: 'Amber', rank: 2, hex: '#ff9900', ink: '#000000', classes: 'bg-[#ff9900] text-black' },
      YELLOW: { word: 'Yellow', rank: 1, hex: '#ffe923', ink: '#000000', classes: 'bg-[#ffe923] text-black' },
    });
  });

  it('colours a known level officially and an unknown one neutrally', () => {
    expect(mod.levelClasses('red')).toBe('bg-[#ca0a37] text-white');
    expect(mod.levelClasses('AMBER')).toBe('bg-[#ff9900] text-black');
    expect(mod.levelClasses('Yellow')).toBe('bg-[#ffe923] text-black');
    expect(mod.levelClasses('PURPLE')).toBe(mod.UNKNOWN_LEVEL_CLASSES);
    expect(mod.levelClasses(null)).toBe(mod.UNKNOWN_LEVEL_CLASSES);
  });

  it('prints the word of each known level', () => {
    expect(['RED', 'AMBER', 'YELLOW'].map(mod.levelWord)).toEqual(['Red', 'Amber', 'Yellow']);
  });
});

describe('the impact matrix', () => {
  it('reads from likelihood 4 at the top to 1 at the bottom, impact 1 on the left to 4 on the right', () => {
    expect(mod.MATRIX_GRID).toEqual([
      ['green', 'yellow', 'amber', 'red'],
      ['green', 'yellow', 'amber', 'amber'],
      ['green', 'green', 'yellow', 'amber'],
      ['green', 'green', 'yellow', 'yellow'],
    ]);
  });

  it('names the cell at every likelihood and impact', () => {
    expect([4, 3, 2, 1].map((l) => [1, 2, 3, 4].map((i) => mod.matrixCell(l, i)))).toEqual(mod.MATRIX_GRID);
  });

  it('paints green, then the three official level colours', () => {
    expect(mod.MATRIX_COLOURS).toEqual({
      green: '#c4e90c', yellow: '#ffe923', amber: '#ff9900', red: '#ca0a37',
    });
  });
});
