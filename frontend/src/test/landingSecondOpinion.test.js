import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Pins "A second opinion on low cloud" (how-its-built.html#second-opinion) to the committed result of Part A,
 * scripts/low-cloud-blend/data-cone/result.md (docs/engineering/website-evidence.md).
 */
const ROOT = resolve(__dirname, '../../..');
const read = (f) => readFileSync(resolve(ROOT, f), 'utf8');

const result = read('scripts/low-cloud-blend/data-cone/result.md');
const built = new DOMParser().parseFromString(read('landing/how-its-built.html'), 'text/html');
const block = built.getElementById('second-opinion');
const text = () => block.textContent.replace(/\s+/g, ' ');

// The first "Days …, stations …" line and the first "newly let through" row are the deciding run's.
const [, days, stations] = /^Days (\d+), stations (\d+),/m.exec(result);
const [, flips, blendRight, metRight] = /^\| newly let through \| (\d+) \| (\d+) \| (\d+) \|$/m.exec(result).map(Number);
const [, stoodDown, stoodDownRight] = /^\| newly stood down \| (\d+) \| (\d+) \| \d+ \|$/m.exec(result).map(Number);

describe('how-its-built.html#second-opinion', () => {
  it('sits in "Where it\'s still improving", between the list and the closing paragraph', () => {
    expect(block.previousElementSibling.tagName).toBe('UL');
    expect(block.previousElementSibling.previousElementSibling.previousElementSibling.id).toBe('improving');
    expect(block.nextElementSibling.textContent).toMatch(/^PhotoCast cannot remove the uncertainty/);
  });

  it('quotes the days and airports of the recorded result', () => {
    expect(text()).toContain(`forecasts from ${days} days last autumn and winter`);
    expect(text()).toContain(`what ${stations} airports recorded at sunrise and sunset`);
  });

  it('quotes the second opinions, and how many the four forecasts got right', () => {
    expect(text()).toContain(`On ${flips} occasions, the single forecast would have ruled out`);
    expect(text()).toContain(`The four were right on ${blendRight} of them.`);
  });

  it('says "about one in three" were wrong only while the recorded share is about a third', () => {
    expect(text()).toContain('about one in three of those second opinions was wrong.');
    expect(blendRight + metRight).toBe(flips);
    expect(Math.abs(metRight / flips - 1 / 3)).toBeLessThan(0.05);
  });

  it('quotes the ruling out that was left out, right less often than the second opinions', () => {
    expect(text()).toContain(
      `They were right a little less often, on ${stoodDownRight} of ${stoodDown} occasions.`,
    );
    expect(stoodDownRight / stoodDown).toBeLessThan(blendRight / flips);
  });

  it('says the rule holds only where all four forecasts are available', () => {
    expect(text()).toContain('where all four are available, PhotoCast only rules out a sunrise or sunset');
  });

  it('makes no accuracy claim and quotes no percentage', () => {
    expect(text()).not.toMatch(/%|per ?cent|accura|reliab|proven/i);
  });
});
