import { describe, it, expect } from 'vitest';
import smoke from '../../playwright.smoke.config.js';
import a11y from '../../playwright.a11y.config.js';

/**
 * Fell F4a: the a11y config spreads the smoke config, so a top-level `use` of its own would REPLACE smoke's whole `use`
 * (baseURL, serviceWorkers, trace) and break every `page.goto('/')`. Both configs must carry the colour scheme pin
 * and the a11y config must keep everything smoke's `use` holds.
 */
describe('the Playwright configs pin the colour scheme without losing their use block', () => {
  it('pins dark on the smoke config', () => {
    expect(smoke.use.colorScheme).toBe('dark');
  });

  it('keeps baseURL, serviceWorkers and the pin on the a11y config', () => {
    expect(a11y.use.baseURL).toBeTruthy();
    expect(a11y.use.baseURL).toBe(smoke.use.baseURL);
    expect(a11y.use.serviceWorkers).toBe('block');
    expect(a11y.use.colorScheme).toBe('dark');
    expect(a11y.use).toEqual(smoke.use);
  });
});
