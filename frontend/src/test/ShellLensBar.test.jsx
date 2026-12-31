import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import ShellLensBar from '../components/shell/ShellLensBar.jsx';

/**
 * The shell's lens bar and its sentinel (shell-app-split-plan.md W6). The bar itself is stubbed so each prop it is
 * handed is read back exactly; `WindowFirstLensBar.test.jsx` and the shell suites cover the real one.
 */
const barProps = vi.hoisted(() => ({ calls: [] }));

vi.mock('../components/WindowFirstLensBar.jsx', () => ({
  default: (props) => {
    barProps.calls.push(props);
    return <div data-testid="bar-stub" />;
  },
}));

const REACH_LENS = { tierId: '45', selectTier: () => {} };
const RATING_LENS = { floorId: 'any', selectFloor: () => {} };
const ATTACH_LENS = () => {};
const FOCUS_PROPS = { onFocus: () => {}, onBlur: () => {} };
const LINE = { lead: '0', text: 'within 45min', action: null, announce: 'Nothing within 45min.' };

const props = (overrides = {}) => ({
  operationsShown: false,
  reachLens: REACH_LENS,
  ratingLens: RATING_LENS,
  sentinelRef: vi.fn(),
  stuck: false,
  past: { hidden: false, attachLens: ATTACH_LENS, focusProps: FOCUS_PROPS },
  origin: null,
  conflict: null,
  onVerdictAction: vi.fn(),
  sheetOpen: false,
  onSheetOpenChange: vi.fn(),
  ...overrides,
});
const draw = (overrides) => render(<ShellLensBar {...props(overrides)} />);
const lastBarProps = () => barProps.calls.at(-1);
const expectNeitherPiece = () => {
  expect(screen.queryByTestId('window-first-lens-sentinel')).toBeNull();
  expect(screen.queryByTestId('bar-stub')).toBeNull();
};

beforeEach(() => { barProps.calls = []; });

describe('ShellLensBar mounting', () => {
  it('draws the sentinel when both lenses exist and Operations is closed', () => {
    draw();
    expect(screen.getByTestId('window-first-lens-sentinel')).toBeInTheDocument();
  });

  it('draws the bar when both lenses exist, with Operations closed', () => {
    draw();
    expect(screen.getByTestId('bar-stub')).toBeInTheDocument();
  });

  it.each([
    ['Operations covers the screen', { operationsShown: true }],
    ['there is no reach lens', { reachLens: null }],
    ['there is no rating lens', { ratingLens: null }],
  ])('draws neither piece when %s', (_, overrides) => {
    draw(overrides);
    expectNeitherPiece();
  });

  it('removes both pieces together when Operations opens', () => {
    const { rerender } = draw();
    rerender(<ShellLensBar {...props({ operationsShown: true })} />);
    expectNeitherPiece();
  });
});

describe('ShellLensBar sentinel', () => {
  it('is a div', () => {
    draw();
    expect(screen.getByTestId('window-first-lens-sentinel').tagName).toBe('DIV');
  });

  it('is hidden from the accessibility tree', () => {
    draw();
    expect(screen.getByTestId('window-first-lens-sentinel')).toHaveAttribute('aria-hidden', 'true');
  });

  it('carries the sentinel class', () => {
    draw();
    expect(screen.getByTestId('window-first-lens-sentinel')).toHaveClass('wf-lens-sentinel');
  });

  it('is empty', () => {
    draw();
    expect(screen.getByTestId('window-first-lens-sentinel')).toBeEmptyDOMElement();
  });

  it('hands its node to the sentinel ref', () => {
    const sentinelRef = vi.fn();
    draw({ sentinelRef });
    expect(sentinelRef).toHaveBeenCalledWith(screen.getByTestId('window-first-lens-sentinel'));
  });

  it('sits directly above the bar', () => {
    draw();
    expect(screen.getByTestId('window-first-lens-sentinel').nextElementSibling)
      .toBe(screen.getByTestId('bar-stub'));
  });

  it('shares the bar parent, so no wrapper element is added', () => {
    const { container } = draw();
    expect(screen.getByTestId('window-first-lens-sentinel').parentElement).toBe(container);
    expect(screen.getByTestId('bar-stub').parentElement).toBe(container);
  });
});

describe('ShellLensBar props for the bar', () => {
  it('passes the reach lens as lens', () => {
    draw();
    expect(lastBarProps().lens).toBe(REACH_LENS);
  });

  it('passes the rating lens', () => {
    draw();
    expect(lastBarProps().ratingLens).toBe(RATING_LENS);
  });

  it.each([
    { name: 'stuck true', key: 'stuck', overrides: { stuck: true }, expected: true },
    { name: 'stuck false', key: 'stuck', overrides: { stuck: false }, expected: false },
    {
      name: 'past-week hidden true',
      key: 'hidden',
      overrides: { past: { hidden: true, attachLens: ATTACH_LENS, focusProps: FOCUS_PROPS } },
      expected: true,
    },
    {
      name: 'past-week hidden false',
      key: 'hidden',
      overrides: { past: { hidden: false, attachLens: ATTACH_LENS, focusProps: FOCUS_PROPS } },
      expected: false,
    },
  ])('passes $name', ({ key, overrides, expected }) => {
    draw(overrides);
    expect(lastBarProps()[key]).toBe(expected);
  });

  it('passes the past-week attachLens', () => {
    draw();
    expect(lastBarProps().attachLens).toBe(ATTACH_LENS);
  });

  it('passes the past-week focusProps', () => {
    draw();
    expect(lastBarProps().focusProps).toBe(FOCUS_PROPS);
  });

  it('passes the away origin base town', () => {
    draw({ origin: { baseName: 'Keswick' } });
    expect(lastBarProps().originBase).toBe('Keswick');
  });

  it('passes a null base town at home', () => {
    draw({ origin: null });
    expect(lastBarProps().originBase).toBeNull();
  });

  it('passes a null base town for an origin without one', () => {
    draw({ origin: {} });
    expect(lastBarProps().originBase).toBeNull();
  });

  it('passes the conflict line as the verdict', () => {
    draw({ conflict: { id: 'reach', line: LINE } });
    expect(lastBarProps().verdict).toBe(LINE);
  });

  it('passes a null verdict when there is no conflict', () => {
    draw({ conflict: null });
    expect(lastBarProps().verdict).toBeNull();
  });

  it('passes a null verdict when the conflict has no line', () => {
    draw({ conflict: { id: 'reach' } });
    expect(lastBarProps().verdict).toBeNull();
  });

  it('passes the verdict action handler', () => {
    const onVerdictAction = vi.fn();
    draw({ onVerdictAction });
    expect(lastBarProps().onVerdictAction).toBe(onVerdictAction);
  });

  it('passes whether the sheet is open', () => {
    draw({ sheetOpen: true });
    expect(lastBarProps().sheetOpen).toBe(true);
  });

  it('passes the sheet change handler', () => {
    const onSheetOpenChange = vi.fn();
    draw({ onSheetOpenChange });
    expect(lastBarProps().onSheetOpenChange).toBe(onSheetOpenChange);
  });
});
