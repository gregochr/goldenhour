/** Back on a phone with the map's Regions or Filters sheet open closes the sheet, not the map view beneath it. */
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import React from 'react';
import { render } from '@testing-library/react';
import { viewport, appProps } from './filtersPopoverHarness.jsx';
import { installBackBrowser, uninstallBackBrowser } from './backTestKit.js';
import { __inspectForTests } from '../utils/dialogHistory.js';
import FiltersPopover from '../components/map/FiltersPopover.jsx';
import RegionsJump from '../components/map/RegionsJump.jsx';

const sheets = [
  ['Filters', (props) => <FiltersPopover {...appProps(props)} />],
  ['Regions', (props) => <RegionsJump rows={[]} onSelectRegion={vi.fn()} {...props} />],
];

let browser;

beforeEach(() => {
  viewport.isMobile = true;
  browser = installBackBrowser();
});

afterEach(uninstallBackBrowser);

describe.each(sheets)('the phone\'s %s sheet', (_name, sheet) => {
  it('closes on Back', async () => {
    const onOpenChange = vi.fn();
    render(sheet({ open: true, onOpenChange }));
    await browser.settle();

    await browser.back();

    expect(onOpenChange.mock.calls).toEqual([[false]]);
  });

  it('takes no history entry while shut', async () => {
    render(sheet({ open: false, onOpenChange: vi.fn() }));
    await browser.settle();

    expect(__inspectForTests().layers).toBe(0);
  });

  it('takes no history entry on a desktop, where it is a popover', async () => {
    viewport.isMobile = false;
    render(sheet({ open: true, onOpenChange: vi.fn() }));
    await browser.settle();

    expect(__inspectForTests().layers).toBe(0);
  });
});
