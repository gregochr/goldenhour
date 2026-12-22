import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * The Sky Eval page's tables (the tab keys, the run counts, the model colours and swatches, the chart and
 * grid geometry and ticks, the cell fills) and its time constants are built when the module loads, so the
 * module is loaded fresh for each test and the page's own helpers are read against them.
 */
let mod;

beforeEach(async () => {
  // Fresh load: module-level tables and constants are static, so only a load during the test exercises them.
  vi.resetModules();
  mod = await import('../utils/skyEval.js');
});

const DAY_MS = 86_400_000;

describe('skyEval tables', () => {
  it('lists the three tabs in display order and knows no other', () => {
    expect(mod.SKY_EVAL_TABS).toEqual(['models', 'fixtures', 'runs']);
    expect(mod.isKnownTab('fixtures')).toBe(true);
    expect(mod.isKnownTab('history')).toBe(false);
  });

  it('offers one, three or eight runs per fixture', () => {
    expect(mod.RUNS_OPTIONS).toEqual([1, 3, 8]);
  });

  it('gives each known model its own colour and swatch, and any other the neutral one', () => {
    expect(mod.modelColour('SONNET_55')).toBe('var(--color-model-sonnet-55)');
    expect(mod.modelColour('SONNET_56')).toBe('var(--color-model-sonnet-56)');
    expect(mod.modelColour('HAIKU')).toBe('var(--color-model-haiku)');
    expect(mod.modelColour('HAIKU_55')).toBe('var(--color-model-haiku-55)');
    expect(mod.modelColour('HAIKU_55_T')).toBe('var(--color-model-haiku-55-t)');
    expect(mod.modelColour('SONNET')).toBe('var(--color-model-sonnet)');
    expect(mod.modelColour('SONNET_ET')).toBe('var(--color-model-sonnet-et)');
    expect(mod.modelColour('OPUS')).toBe('var(--color-model-opus)');
    expect(mod.modelColour('OPUS_ET')).toBe('var(--color-model-opus-et)');
    expect(mod.modelColour('OTHER')).toBe('var(--color-model-other)');
    expect(mod.swatchClass('SONNET_55')).toBe('bg-model-sonnet-55');
    expect(mod.swatchClass('HAIKU_55_T')).toBe('bg-model-haiku-55-t');
    expect(mod.swatchClass('SONNET_56')).toBe('bg-model-sonnet-56');
    expect(mod.swatchClass('HAIKU')).toBe('bg-model-haiku');
    expect(mod.swatchClass('HAIKU_55')).toBe('bg-model-haiku-55');
    expect(mod.swatchClass('SONNET')).toBe('bg-model-sonnet');
    expect(mod.swatchClass('SONNET_ET')).toBe('bg-model-sonnet-et');
    expect(mod.swatchClass('OPUS')).toBe('bg-model-opus');
    expect(mod.swatchClass('OPUS_ET')).toBe('bg-model-opus-et');
    expect(mod.swatchClass('OTHER')).toBe('bg-model-other');
  });

  it('draws the accuracy chart in a 700 by 250 box, 70 to 100 on the y axis, with a tick every ten points', () => {
    expect(mod.CHART).toEqual({
      width: 700, height: 250, left: 40, right: 12, top: 30, bottom: 22, yMin: 70, yMax: 100, days: 125,
    });
    expect(mod.Y_TICKS).toEqual([70, 80, 90, 100]);
    expect(mod.chartX(0, 0, 10)).toBe(40);
    expect(mod.chartX(10, 0, 10)).toBe(688);
    expect(mod.chartY(100)).toBe(30);
    expect(mod.chartY(70)).toBe(228);
  });

  it('draws the Fixtures grid in 30 by 26 cells and fills each kind of cell in its own colour', () => {
    expect(mod.CELL).toEqual({
      width: 30, height: 26, gap: 2, radius: 4, border: 2,
    });
    expect(mod.CELL_FILL).toEqual({
      inband: 'var(--color-ok)', below: 'var(--color-tide)', above: 'var(--color-danger)',
      failed: 'var(--color-sky-cloud-dark)',
    });
    expect(mod.cellState({ n: 4, inBand: 4, below: 0, above: 0 }).fill).toBe('var(--color-ok)');
    expect(mod.cellState({ n: 4, inBand: 1, below: 2, above: 1 }).fill).toBe('var(--color-tide)');
    expect(mod.cellState({ n: 4, inBand: 1, below: 1, above: 2 }).fill).toBe('var(--color-danger)');
    expect(mod.cellState({ n: 4, inBand: 3, below: 0, above: 0 }).fill).toBe('var(--color-sky-cloud-dark)');
  });

  it('draws the rating-history chart in a 700 by 190 box with a tick for each of the five ratings', () => {
    expect(mod.HISTORY).toEqual({
      width: 700, height: 190, left: 34, right: 12, top: 22, bottom: 24, yMin: 0.3, yMax: 5.7,
    });
    expect(mod.HISTORY_TICKS).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('skyEval time arithmetic', () => {
  it('says how long ago a moment was in minutes, hours and days', () => {
    const now = new Date('2026-11-10T12:00:00Z');

    expect(mod.formatAgo('2026-11-10T11:10:00Z', now)).toBe('50m ago');
    expect(mod.formatAgo('2026-11-09T15:00:00Z', now)).toBe('21h ago');
    expect(mod.formatAgo('2026-11-02T12:00:00Z', now)).toBe('8d ago');
  });

  it('ends the accuracy chart\'s 125-day window at now', () => {
    const now = new Date('2026-11-10T12:00:00Z');
    const { startMs, endMs } = mod.chartWindow(now);

    expect(endMs).toBe(now.getTime());
    expect(endMs - startMs).toBe(125 * DAY_MS);
  });

  it('runs a fixture\'s history from two days before the first run to a day after the last', () => {
    const first = Date.parse('2026-10-01T00:00:00Z');
    const last = Date.parse('2026-11-10T00:00:00Z');
    const { startMs, endMs } = mod.historyWindow([first, last]);

    expect(endMs).toBe(last + DAY_MS);
    expect(startMs).toBe(first - 2 * DAY_MS);
  });

  it('reaches back thirty days from the last run when the first is more recent', () => {
    const last = Date.parse('2026-11-10T00:00:00Z');
    const { startMs } = mod.historyWindow([last - DAY_MS, last]);

    expect(startMs).toBe(last - 32 * DAY_MS);
  });
});
