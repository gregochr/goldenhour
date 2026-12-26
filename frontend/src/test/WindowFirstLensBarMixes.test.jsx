import React, { useState } from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import WindowFirstLensBar from '../components/WindowFirstLensBar.jsx';
import useRatingLens from '../hooks/useRatingLens.js';
import useReachLens from '../hooks/useReachLens.js';

vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);

/**
 * The bar across every mix of phone or wide, locked or not, verdict or not: what is drawn in which order, what can be
 * tabbed to, what is announced, and which nodes survive a change (so focus survives it).
 */

const VERDICT = {
  lead: '0',
  text: 'at 4★+ this week',
  action: { kind: 'rating', id: '3', label: 'Drop to 3★+' },
  announce: 'Nothing at 4 stars or better this week.',
};

/** A matchMedia the test can flip, as a resize or a rotation does. */
let phone = false;
let listeners = new Set();
const viewport = (isPhone) => {
  phone = isPhone;
  listeners = new Set();
  vi.stubGlobal('matchMedia', (query) => ({
    get matches() { return phone && query === '(max-width: 639px)'; },
    media: query,
    addEventListener(type, fn) { listeners.add(fn); },
    removeEventListener(type, fn) { listeners.delete(fn); },
  }));
};
const resizeTo = (isPhone) => act(() => {
  phone = isPhone;
  listeners.forEach((fn) => fn({ matches: isPhone }));
});

function Bar({ locked = false, verdict = null, ...rest }) {
  const lens = useReachLens('2026-08-04', locked);
  const ratingLens = useRatingLens();
  const [popover, setPopover] = useState(null);
  return (
    <WindowFirstLensBar
      lens={lens}
      ratingLens={ratingLens}
      verdict={verdict}
      popover={popover}
      onPopoverChange={setPopover}
      {...rest}
    />
  );
}

const bar = () => screen.getByTestId('window-first-lens');
const outline = () => [...bar().children].map((el) => el.dataset.testid ?? el.className);
const tabStops = () => [...bar().querySelectorAll('button:not([disabled])')]
  .map((el) => el.getAttribute('aria-label') ?? el.textContent.replace(/\s+/g, ' ').trim());
const status = () => screen.getByTestId('window-first-lens-verdict-status').textContent;

/** Chooses "Any" on the drive control, which is what puts the override's two marks on the bar. */
const override = (isPhone) => {
  if (isPhone) fireEvent.click(screen.getByTestId('window-first-lens-tiers-trigger'));
  fireEvent.click(screen.getByRole('button', { name: 'Any' }));
};

const C = 'window-first-lens-controls';
const R = 'window-first-lens-rating';
const RULE = 'wf-lens-rule';
const TEMP = 'window-first-lens-temporary';
const RESET = 'window-first-lens-reset';
const PRO = 'window-first-lens-upsell';
const WHY = 'guide-why';
const OUT = 'window-first-lens-readout';
const Q = 'guide-link';
const GUIDE = 'How the drive and rating bar works';
const TIERS = ['45 min', '1h 30min', '2h 30min', 'Any'];
const FLOORS = ['Any rating', '3★+', '4★+'];
const ACT = 'Drop to 3★ stars+ ›';

const MIXES = [
  {
    isPhone: false, locked: false, verdict: null,
    drawn: [C, RULE, R, Q],
    stops: [...TIERS, ...FLOORS, GUIDE],
    overridden: [C, TEMP, RESET, RULE, R, Q],
    overriddenStops: [...TIERS, 'Back to 45 min', ...FLOORS, GUIDE],
  },
  {
    isPhone: false, locked: false, verdict: VERDICT,
    drawn: [C, RULE, R, OUT, Q],
    stops: [...TIERS, ...FLOORS, ACT, GUIDE],
    overridden: [C, TEMP, RESET, RULE, R, OUT, Q],
    overriddenStops: [...TIERS, 'Back to 45 min', ...FLOORS, ACT, GUIDE],
  },
  {
    isPhone: false, locked: true, verdict: null,
    drawn: [C, PRO, WHY, RULE, R, Q],
    stops: ['What does this do?', ...FLOORS, GUIDE],
  },
  {
    isPhone: false, locked: true, verdict: VERDICT,
    drawn: [C, PRO, WHY, RULE, R, OUT, Q],
    stops: ['What does this do?', ...FLOORS, ACT, GUIDE],
  },
  {
    isPhone: true, locked: false, verdict: null,
    drawn: [C, RULE, R],
    stops: ['Drive 45 min', 'Any rating', GUIDE],
    overridden: [C, RULE, R, TEMP, RESET],
    overriddenStops: ['Drive Any', 'Any rating', GUIDE, 'Back to 45 min'],
  },
  {
    isPhone: true, locked: false, verdict: VERDICT,
    drawn: [C, RULE, R, OUT],
    stops: ['Drive 45 min', 'Any rating', GUIDE, ACT],
    overridden: [C, RULE, R, TEMP, RESET, OUT],
    overriddenStops: ['Drive Any', 'Any rating', GUIDE, 'Back to 45 min', ACT],
  },
  {
    isPhone: true, locked: true, verdict: null,
    drawn: [C, RULE, R],
    stops: ['Drive Any Pro', 'Any rating', GUIDE],
  },
  {
    isPhone: true, locked: true, verdict: VERDICT,
    drawn: [C, RULE, R, OUT],
    stops: ['Drive Any Pro', 'Any rating', GUIDE, ACT],
  },
];

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe.each(MIXES)('WindowFirstLensBar — phone $isPhone, locked $locked, verdict $verdict.lead', (mix) => {
  beforeEach(() => viewport(mix.isPhone));

  it('draws its parts in this order, with these tab stops, and announces only the verdict', () => {
    render(<Bar locked={mix.locked} verdict={mix.verdict} />);
    expect(outline()).toEqual(mix.drawn);
    expect(tabStops()).toEqual(mix.stops);
    expect(status()).toBe(mix.verdict ? mix.verdict.announce : '');
  });
});

describe.each(MIXES.filter((mix) => mix.overridden))(
  'WindowFirstLensBar — overridden, phone $isPhone, verdict $verdict.lead',
  (mix) => {
    it('puts the override marks in their own place', () => {
      viewport(mix.isPhone);
      render(<Bar verdict={mix.verdict} />);
      override(mix.isPhone);
      expect(outline()).toEqual(mix.overridden);
      expect(tabStops()).toEqual(mix.overriddenStops);
    });
  },
);

describe('WindowFirstLensBar — what survives a change', () => {
  it.each([false, true])('keeps every control it already had when the override marks arrive (phone %s)', (isPhone) => {
    viewport(isPhone);
    render(<Bar verdict={VERDICT} />);
    const floors = isPhone ? 'window-first-lens-floors-trigger' : 'window-first-lens-floors';
    const drive = isPhone ? 'window-first-lens-tiers-trigger' : 'window-first-lens-tiers';
    const kept = [drive, floors, OUT, 'guide-link'].map((id) => screen.getByTestId(id));
    override(isPhone);
    expect(screen.getByTestId(TEMP)).toBeInTheDocument();
    [drive, floors, OUT, 'guide-link'].forEach((id, i) => expect(screen.getByTestId(id)).toBe(kept[i]));
  });

  it('keeps focus on a pressed tier while the marks appear beside it', () => {
    viewport(false);
    render(<Bar />);
    const any = screen.getByRole('button', { name: 'Any' });
    any.focus();
    fireEvent.click(any);
    expect(screen.getByTestId(TEMP)).toBeInTheDocument();
    expect(any).toHaveFocus();
  });

  it('keeps focus on the readout, and the same status node, across a resize either way', () => {
    viewport(false);
    render(<Bar verdict={VERDICT} />);
    const readout = screen.getByTestId(OUT);
    const node = screen.getByTestId('window-first-lens-verdict-status');
    readout.focus();
    resizeTo(true);
    expect(screen.getByTestId('window-first-lens-tiers-trigger')).toBeInTheDocument();
    expect(screen.getByTestId(OUT)).toBe(readout);
    expect(readout).toHaveFocus();
    resizeTo(false);
    expect(screen.getByTestId(OUT)).toBe(readout);
    expect(readout).toHaveFocus();
    expect(screen.getByTestId('window-first-lens-verdict-status')).toBe(node);
  });
});

describe('WindowFirstLensBar — the bar itself and the popover it is told about', () => {
  beforeEach(() => viewport(false));

  it.each([
    [false, false, 'wf-lens'],
    [true, false, 'wf-lens wf-lens-stuck'],
    [false, true, 'wf-lens wf-lens-away'],
    [true, true, 'wf-lens wf-lens-stuck wf-lens-away'],
  ])('stuck %s, hidden %s: exactly "%s", inert only when hidden', (stuck, hidden, classes) => {
    render(<Bar stuck={stuck} hidden={hidden} />);
    expect(bar().getAttribute('class')).toBe(classes);
    expect(bar().hasAttribute('inert')).toBe(hidden);
  });

  it('hands its own node to attachLens and spreads the focus handlers on it', () => {
    const attachLens = vi.fn();
    const onFocus = vi.fn();
    render(<Bar attachLens={attachLens} focusProps={{ onFocus }} />);
    expect(attachLens).toHaveBeenLastCalledWith(bar());
    act(() => screen.getByTestId('guide-link').focus());
    expect(onFocus).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['drive', 'window-first-lens-tiers'],
    ['rating', 'window-first-lens-floors'],
  ])('opens the %s popover only while named and not hidden, and asks to close it with null', (name, id) => {
    viewport(true);
    const onPopoverChange = vi.fn();
    const { rerender } = render(<Bar popover={name} onPopoverChange={onPopoverChange} />);
    expect(screen.getByTestId(`${id}-pop`)).toBeInTheDocument();
    rerender(<Bar popover={name} onPopoverChange={onPopoverChange} hidden />);
    expect(screen.queryByTestId(`${id}-pop`)).toBeNull();
    rerender(<Bar popover={null} onPopoverChange={onPopoverChange} />);
    expect(screen.queryByTestId(`${id}-pop`)).toBeNull();
    fireEvent.click(screen.getByTestId(`${id}-trigger`));
    expect(onPopoverChange).toHaveBeenLastCalledWith(name);
    rerender(<Bar popover={name} onPopoverChange={onPopoverChange} />);
    fireEvent.click(screen.getByTestId(`${id}-catcher`));
    expect(onPopoverChange).toHaveBeenLastCalledWith(null);
  });
});
