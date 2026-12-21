import { reported } from './propTypesReported.js';
import { describe, it, expect, vi, afterEach } from 'vitest';

describe('AppFooter prop contract', () => {
  afterEach(() => vi.restoreAllMocks());

  it('reports exactly the wrong and the missing props', async () => {
    // A fresh load: the propTypes table is built when the module is first evaluated (ignoreStatic skips it), so
    // only a module loaded inside the test can see a changed table.
    vi.resetModules();
    const { default: Footer } = await import('../components/app/AppFooter.jsx');
    expect(reported(Footer, { inert: 'yes', hidden: 1 }, 'Footer')).toEqual([
      'Warning: Failed prop type: Invalid prop `inert` of type `string` supplied to `Footer`, expected `boolean`.',
      'Warning: Failed prop type: Invalid prop `hidden` of type `number` supplied to `Footer`, expected `boolean`.',
    ]);
    expect(reported(Footer, {}, 'FooterEmpty')).toEqual([
      'Warning: Failed prop type: The prop `inert` is marked as required in `FooterEmpty`, but its value is `undefined`.',
      'Warning: Failed prop type: The prop `hidden` is marked as required in `FooterEmpty`, but its value is `undefined`.',
    ]);
  });
});
