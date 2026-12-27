import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * The area kind words are a module-level table, so the module is loaded fresh for each test and each kind is
 * read against it.
 */
let mod;

beforeEach(async () => {
  // Fresh load: a module-level table is static, so only a load during the test exercises it.
  vi.resetModules();
  mod = await import('../utils/planSearch.js');
});

const kindLine = (kind) => {
  const area = { id: 1, name: 'Cheviot Hills', kind, aliases: [], locationIds: [1, 2] };
  const groups = mod.buildSearchGroups('cheviot', { areas: [area] });

  return groups.flatMap((group) => group.rows).find((row) => row.kind === 'area').sub;
};

describe('an area row says what kind of area it is', () => {
  it('calls a sub-region a sub-region and a named area a named area', () => {
    expect(kindLine('SUB_REGION')).toBe('Sub-region · 2 spots');
    expect(kindLine('NAMED')).toBe('Named area · 2 spots');
  });

  it('calls an area of a kind it does not know a named area', () => {
    expect(kindLine('SOMETHING_NEW')).toBe('Named area · 2 spots');
    expect(kindLine(undefined)).toBe('Named area · 2 spots');
  });
});
