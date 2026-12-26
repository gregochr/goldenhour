import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { registerBackLayer, __resetForTests } from '../utils/dialogHistory.js';
import { isGraduated } from '../utils/comingUpFeed.js';
import { createFakeBrowser, tick } from './fakeBrowserHistory.js';

// Behaviour the mutation run found unpinned in the second shard.

const SUNRISE = '#map/2026-11-24/sunrise';
const SUNSET = '#map/2026-11-24/sunset';

describe('the address a layer leaves behind', () => {
  let browser;

  beforeEach(() => {
    browser = createFakeBrowser();
    __resetForTests({ history: browser.history, win: browser.win });
  });

  afterEach(() => {
    __resetForTests();
  });

  const address = () => browser.win.location.hash;
  const write = (hash) => browser.history.replaceState(browser.history.state, '', hash);

  async function open(url) {
    const layer = registerBackLayer({ onBack: vi.fn(), url });
    await tick();
    return layer;
  }

  it('is cleared once: the same address written again later is left alone', async () => {
    browser.setActivation(false);
    const layer = await open(SUNRISE);
    expect(address()).toBe(SUNRISE);
    layer.release();
    await tick();
    expect(address()).toBe('');

    write(SUNRISE);
    registerBackLayer({ onBack: vi.fn() }).release();
    await tick();
    expect(address()).toBe(SUNRISE);
  });

  it('is still the engine\'s to clear after the layer moved it', async () => {
    const layer = await open(SUNRISE);
    layer.update({ url: SUNSET });
    expect(address()).toBe(SUNSET);

    layer.release();
    registerBackLayer({ onBack: vi.fn() });
    await tick();
    expect(address()).toBe('');
  });

  it('is not rewritten by an update that names the same address again', async () => {
    const layer = await open(SUNRISE);
    write(SUNSET);
    layer.update({ url: SUNRISE });
    expect(address()).toBe(SUNSET);
  });
});

describe('a Coming up entry that is not there', () => {
  it('is never graduated, with or without lane ids', () => {
    expect(isGraduated(null, new Set(['a']))).toBe(false);
    expect(isGraduated({ id: 'a', type: 'supermoon' }, null)).toBe(false);
  });
});

describe('tables built when the module loads', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('names a day by its short weekday and by the words for the days around today', async () => {
    const { dayName } = await import('../utils/dayNames.js');
    const today = '2026-12-25';
    expect(dayName('2026-12-24', today)).toEqual({
      word: 'Yesterday', date: 'Thu 24', weekday: 'Thu', dayOfMonth: '24', label: 'Yesterday', spoken: 'Yesterday, Thu 24',
    });
    expect(dayName(today, today).word).toBe('Today');
    expect(dayName('2026-12-26', today).word).toBe('Tomorrow');
    expect(dayName('not-a-date', today)).toEqual({
      word: null, date: '', weekday: '', dayOfMonth: '', label: '', spoken: '',
    });
  });

  it('never hides a tide, equinox, solstice or cloud season behind its lane', async () => {
    const { NEVER_GRADUATES, isGraduated: graduated } = await import('../utils/comingUpFeed.js');
    expect([...NEVER_GRADUATES]).toEqual(['spring-tide', 'king-tide', 'equinox', 'solstice', 'nlc-season']);
    expect(graduated({ id: 'e', type: 'equinox' }, new Set(['e']))).toBe(false);
  });
});
