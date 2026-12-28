import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ProPill from '../components/shared/ProPill.jsx';
import AskField from '../components/ask/AskField.jsx';
import MastheadToday from '../components/MastheadToday.jsx';
import HeatQuietFold from '../components/heatstrip/HeatQuietFold.jsx';
import { SET_POSTCODE_DESKTOP, SET_POSTCODE_SHORT } from '../utils/postcodeNudge.js';
import { declared, bodies } from './cssRuleKit.js';

/**
 * Fell F5i, the edge states sweep (docs/engineering/fell-restyle-plan.md "F5i"; drawings §C, §D, §K). jsdom applies no
 * stylesheet, so the look is pinned by reading `index.css` (cssRuleKit); the browser half is `edge-states.spec.js`.
 */
afterEach(cleanup);

describe('the Pro pill (§D)', () => {
  it('ProPill is the one pill class, sentence case', () => {
    render(<ProPill className="ml-2" />);
    const pill = screen.getByTestId('pro-pill');
    expect(pill).toHaveClass('wf-lens-pro', 'ml-2');
    expect(pill.textContent).toBe('Pro');
  });

  it('is FILLED (a tinted background, no border) and never upper-cased', () => {
    expect(declared('.wf-lens-pro', 'background')).toContain('var(--color-sun)');
    expect(declared('.wf-lens-pro', 'border')).toBe('0');
    expect(declared('.wf-lens-pro', 'border-radius')).toBe('var(--r-pill)');
    expect(bodies('.wf-lens-pro').join('')).not.toMatch(/text-transform|letter-spacing/);
  });
});

describe('the phone upsell sheet (§D, owner bug 2026-12-16)', () => {
  const PHONE = 'max-width: 639px';
  const LITE_STRIP = '.wf-aurora-strip--lite .wf-pro-upsell';
  const ASK_BAR = '.wf-ask-upsell-pop[data-placement="bar"]';

  it.each([LITE_STRIP, ASK_BAR])('%s is a fixed card above the Ask bar on a phone, never under the masthead', (sel) => {
    expect(declared(sel, 'position', PHONE)).toBe('fixed');
    expect(declared(sel, 'top', PHONE)).toBe('auto');
    expect(declared(sel, 'bottom', PHONE)).toContain('48px');
    // The card cannot grow up into the masthead and the banner above it.
    expect(declared(sel, 'max-height', PHONE)).toContain('190px');
    expect(declared(sel, 'overflow-y', PHONE)).toBe('auto');
  });

  it('the Ask upsell sheet dismiss is a 44px full-width button on a phone', () => {
    const sel = '.wf-ask-upsell-pop[data-placement="bar"] .wf-ask-upsell-dismiss';
    expect(declared(sel, 'min-height', PHONE)).toBe('44px');
    expect(declared(sel, 'align-self', PHONE)).toBe('stretch');
  });

  it('the open aurora sheet lifts its strip above the lens bar (z 20) and the masthead, below Modal (50)', () => {
    const sel = '.wf-aurora-strip--lite:has(.wf-pro-upsell-trigger[aria-expanded="true"])';
    expect(declared(sel, 'z-index', PHONE)).toBe('45');
  });

  it('the folded Lite Ask hides its pill so it cannot overrun Find', () => {
    expect(declared('.wf-mast-askwrap .wf-askf > .wf-lens-pro', 'display', '@container wf-mast (max-width: 259px)')).toBe('none');
  });

  it('the dismiss is a 44px full-width button on the sheet', () => {
    expect(declared('.wf-aurora-strip--lite .wf-pro-upsell-dismiss', 'min-height', PHONE)).toBe('44px');
    expect(declared('.wf-aurora-strip--lite .wf-pro-upsell-dismiss', 'align-self', PHONE)).toBe('stretch');
  });

  it('the Lite strip wraps so the alert words are never squeezed out by the door', () => {
    expect(declared('.wf-aurora-strip--lite', 'flex-wrap')).toBe('wrap');
    expect(declared('.wf-aurora-strip--lite .wf-pro-upsell-door', 'flex')).toBe('0 0 100%');
    expect(declared('.wf-aurora-strip--lite .wf-aurora-strip-l1', 'white-space')).toBe('normal');
  });
});

describe('the passed sunrise and the quiet fold (§C)', () => {
  const day = { date: '2026-12-18', name: { word: null, date: 'Fri 18' }, today: false };

  it('the fold is filled, with no dashed border, and its topic count is a chip', () => {
    expect(declared('.wf-quiet-fold', 'background')).toBe('var(--color-surface)');
    expect(declared('.wf-quiet-fold', 'border')).toBe('0');
    expect(declared('.wf-quiet-topics', 'border-radius')).toBe('var(--r-pill)');
    expect(declared('.wf-quiet-topics', 'background')).toBe('var(--color-chip)');
  });

  it('the fold names the day, "nothing better than Poor" and the count in one accessible name', () => {
    render(<HeatQuietFold day={day} controls="b" open={false} topics={2} onToggle={vi.fn()} />);
    expect(screen.getByTestId('wf-quiet-fold')).toHaveAccessibleName(/^Fri 18,\s*nothing better than Poor,\s*2 topics$/);
    expect(screen.getByTestId('wf-quiet-topics')).toHaveClass('wf-quiet-topics');
  });
});

describe('the masthead at tablet width (§K)', () => {
  const onSetPostcode = vi.fn();
  afterEach(() => onSetPostcode.mockClear());

  it('Ask folds to a visible "Ask" word, not an empty box', () => {
    render(<AskField onOpen={vi.fn()} prompt="Ask PhotoCast…" />);
    const short = screen.getByText('Ask', { selector: '.wf-askf-short' });
    expect(short).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByTestId('ask-field')).toHaveAccessibleName('Ask PhotoCast…');
    expect(declared('.wf-askf-short', 'display')).toBe('none');
    expect(declared('.wf-mast-askwrap .wf-askf-short', 'display', '@container wf-mast (max-width: 259px)')).toBe('inline');
  });

  it('under 1024px the Ask wrapper is the 92px folded room', () => {
    expect(declared('.wf-mast-wide .wf-mast-askwrap', 'flex', 'max-width: 1023px')).toBe('0 0 92px');
  });

  it('the no-postcode nudge keeps the full sentence as its name and sheds its tail in a narrow row', () => {
    render(
      <MastheadToday
        phone={false}
        origin={null}
        light={null}
        homePlace={null}
        popoverOpen={false}
        onPopoverOpenChange={vi.fn()}
        onSetPostcode={onSetPostcode}
        searchOpen={false}
      />,
    );
    const nudge = screen.getByRole('button', { name: SET_POSTCODE_DESKTOP });
    expect(nudge.textContent.startsWith(SET_POSTCODE_SHORT)).toBe(true);
    const more = nudge.querySelector('.wf-today-nudge-more');
    expect(more.textContent).toBe(SET_POSTCODE_DESKTOP.slice(SET_POSTCODE_SHORT.length));
    expect(declared('.wf-today-nudge-more', 'display', '@container wf-mastrow (max-width: 759px)')).toBe('none');
    fireEvent.click(nudge);
    expect(onSetPostcode).toHaveBeenCalledTimes(1);
  });
});
