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

  it('runs the a11y scans on dark and on light, at desktop and phone width, the light ones overriding only the scheme', () => {
    const byName = Object.fromEntries(a11y.projects.map((p) => [p.name, p.use]));
    expect(Object.keys(byName).sort()).toEqual(['a11y-desktop', 'a11y-desktop-light', 'a11y-phone', 'a11y-phone-light']);
    expect(byName['a11y-desktop'].colorScheme).toBeUndefined();
    expect(byName['a11y-phone'].colorScheme).toBeUndefined();
    expect(byName['a11y-desktop-light'].colorScheme).toBe('light');
    expect(byName['a11y-phone-light'].colorScheme).toBe('light');
    expect(byName['a11y-desktop-light'].viewport).toEqual(byName['a11y-desktop'].viewport);
    expect(byName['a11y-phone-light'].isMobile).toBe(byName['a11y-phone'].isMobile);
  });
});
