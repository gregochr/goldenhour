import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';

/**
 * The aurora curtain stays inside the plate and under the words (Fell F4c review). Asserted on the REAL `index.css` injected
 * into jsdom's cascade (the technique of `liteAuroraStripCascade.test.jsx`): the Lite roots are `overflow: visible` (their
 * popover must escape), so the curtain's own box has to clip itself and shrink to a short root.
 */
let mockMobile = true;
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => mockMobile }));
import LiteAuroraBanner from '../components/LiteAuroraBanner.jsx';

const CSS = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
let style;
beforeEach(() => {
  mockMobile = true;
  style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
});
afterEach(() => style.remove());

const alertOf = {
  level: 'STRONG', active: true, triggerType: 'live', allOvercast: false, currentNightEndsAt: null,
};

describe.each([['the Lite strip', true], ['the Lite card', false]])('%s curtain', (_name, mobile) => {
  it('is the root\'s first child, decorative, and clipped to a box no taller than the root', () => {
    mockMobile = mobile;
    const { getByTestId } = render(<LiteAuroraBanner liteAlert={alertOf} />);
    const root = getByTestId('aurora-banner');
    const curtain = root.firstElementChild;
    expect(curtain).toHaveClass('wf-aurora-curtain');
    expect(curtain).toHaveAttribute('aria-hidden', 'true');
    const cs = getComputedStyle(curtain);
    expect(cs.position).toBe('absolute');
    expect(cs.maxHeight).toBe('100%');
    expect(cs.overflow).toBe('hidden');
    expect(cs.pointerEvents).toBe('none');
    // The root itself lets its popover out, so it is the curtain's own box, not the root's overflow, that holds it in.
    expect(getComputedStyle(root).overflow).toBe('visible');
    expect(getComputedStyle(root).zIndex).toBe('19');
  });

  it('leaves the door\'s popover positioning alone (the strip\'s door stays static, the popover absolute)', () => {
    mockMobile = mobile;
    const { getByTestId } = render(<LiteAuroraBanner liteAlert={alertOf} />);
    if (mobile) expect(getComputedStyle(getByTestId('aurora-banner-upsell-door')).position).toBe('static');
    fireEvent.click(getByTestId('aurora-banner-upsell-trigger'));
    expect(getComputedStyle(getByTestId('aurora-banner-upsell-popover')).position).toBe('absolute');
  });
});
