import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { useIsMobile } from '../hooks/useIsMobile.js';
import { useIsSplitLayout } from '../hooks/useIsSplitLayout.js';
import DataSplitLayout from '../components/data/DataSplitLayout.jsx';

/** Pins DataSplitLayout's focus and scroll bookkeeping and its exact chrome, so it can be cut into pieces unseen. */

vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: vi.fn() }));
vi.mock('../hooks/useIsSplitLayout.js', () => ({ useIsSplitLayout: vi.fn() }));

const LIST = (
  <>
    <h2>The list</h2>
    <input type="search" data-testid="search" />
    <div role="button" tabIndex={0} data-testid="grid-row-5">five</div>
    <div role="button" tabIndex={0} data-testid="grid-row-6">six</div>
  </>
);
const TITLE = <h2 tabIndex={-1} data-panel-title="" data-testid="title">Entry</h2>;

const BASE = { list: LIST, onClose: () => {}, panelLabel: 'Entry panel', backLabel: 'Tab', rowTestIdPrefix: 'grid' };

const renderLayout = (over) => {
  const view = render(<DataSplitLayout {...BASE} {...over} />);
  return { ...view, update: (next) => view.rerender(<DataSplitLayout {...BASE} {...over} {...next} />) };
};

const SHUT = { panel: null, selectionKey: null };
const open = (selectionKey, over = {}) => ({ panel: TITLE, selectionKey, ...over });

const setScrollY = (value) => Object.defineProperty(window, 'scrollY', { value, configurable: true });

beforeEach(() => {
  useIsMobile.mockReturnValue(false);
  useIsSplitLayout.mockReturnValue(true);
  window.scrollTo = vi.fn();
});

afterEach(() => {
  setScrollY(0);
  vi.restoreAllMocks();
});

describe('DataSplitLayout focus bookkeeping', () => {
  it('returns focus to the row of the entry last open, not the one it was opened on', () => {
    const view = renderLayout(SHUT);
    view.update(open(5));
    view.update(open(6));
    view.update(SHUT);
    expect(screen.getByTestId('grid-row-6')).toHaveFocus();
  });

  it('focuses the title for a new entry under an unchanged focusKey, as the Runs cycles have it', () => {
    const view = renderLayout(open(1, { focusKey: 'cycle' }));
    screen.getByTestId('search').focus();
    view.update(open(2, { focusKey: 'cycle' }));
    expect(screen.getByTestId('title')).toHaveFocus();
  });

  it('does not scroll the page as a desktop panel closes', () => {
    const view = renderLayout(open(5));
    view.update(SHUT);
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it('returns focus to the open entry\'s row when the key is still passed as the panel closes', () => {
    const view = renderLayout(open(5));
    view.update({ panel: null, selectionKey: 6 });
    expect(screen.getByTestId('grid-row-5')).toHaveFocus();
  });

  it('falls back to the search box when the row leaves in the same commit as the panel', () => {
    const view = renderLayout(open(5));
    view.update({ ...SHUT, list: <input type="search" data-testid="search" /> });
    expect(screen.getByTestId('search')).toHaveFocus();
    expect(screen.getByTestId('search')).not.toHaveAttribute('tabindex');
  });

  it('keeps a row\'s own tabindex, and gives the heading one only when it is the fallback', () => {
    const view = renderLayout(open(5));
    view.update(SHUT);
    expect(screen.getByTestId('grid-row-5')).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('heading', { name: 'The list' })).not.toHaveAttribute('tabindex');
    view.update({ ...open(5), list: <h2>The list</h2> });
    view.update({ ...SHUT, list: <h2>The list</h2> });
    expect(screen.getByRole('heading', { name: 'The list' })).toHaveAttribute('tabindex', '-1');
  });

  it('goes to the search box when no row prefix is given', () => {
    const view = renderLayout(open(5, { rowTestIdPrefix: undefined }));
    view.update({ ...SHUT, rowTestIdPrefix: undefined });
    expect(screen.getByTestId('search')).toHaveFocus();
  });

  it('looks for the row inside its own layout only', () => {
    render(<div role="button" tabIndex={0} data-testid="grid-row-9">elsewhere</div>);
    const view = renderLayout(open(9));
    view.update(SHUT);
    expect(screen.getByTestId('search')).toHaveFocus();
  });

  it('focuses the title and the row without scrolling', () => {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    const view = renderLayout(open(5));
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
    focus.mockClear();
    view.update(SHUT);
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
  });

  it('acts once per change: a later render with nothing open moves nothing', () => {
    const view = renderLayout(open(5));
    view.update(SHUT);
    document.activeElement.blur();
    view.update({ ...SHUT, panelLabel: 'again' });
    expect(document.body).toHaveFocus();
  });

  it('focuses the title again when the same entry is reopened', () => {
    const view = renderLayout(open(5));
    view.update(SHUT);
    view.update(open(5));
    expect(screen.getByTestId('title')).toHaveFocus();
  });

  it('lets the list\'s own effects place focus first', () => {
    function Claim({ claiming }) {
      const ref = useRef(null);
      useEffect(() => {
        if (claiming) ref.current.focus();
      }, [claiming]);
      return <button type="button" ref={ref}>claimed</button>;
    }
    Claim.propTypes = { claiming: PropTypes.bool.isRequired };
    const view = renderLayout({ ...open(5), list: <Claim claiming={false} /> });
    view.update({ ...SHUT, list: <Claim claiming /> });
    expect(screen.getByRole('button', { name: 'claimed' })).toHaveFocus();
  });

  it('sets the caller\'s panelRef to the panel and finds the title through it', () => {
    const panelRef = { current: null };
    renderLayout(open(5, { panelRef }));
    expect(panelRef.current).toBe(screen.getByTestId('data-split-panel'));
    expect(screen.getByTestId('title')).toHaveFocus();
  });
});

describe('DataSplitLayout phone scroll bookkeeping', () => {
  beforeEach(() => useIsMobile.mockReturnValue(true));

  it('listens passively while shut, and not while a panel is open', () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const view = renderLayout(SHUT);
    const added = add.mock.calls.filter(([type]) => type === 'scroll');
    expect(added).toEqual([['scroll', expect.any(Function), { passive: true }]]);
    view.update(open(5));
    expect(remove).toHaveBeenCalledWith('scroll', added[0][1]);
  });

  it('ignores scrolling of the panel page and restores the list position', () => {
    const view = renderLayout(SHUT);
    setScrollY(300);
    fireEvent.scroll(window);
    view.update(open(5));
    setScrollY(40);
    fireEvent.scroll(window);
    view.update(SHUT);
    expect(window.scrollTo.mock.calls).toEqual([[0, 0], [0, 300]]);
  });

  it('goes to the top once, not again when the entry or the mode changes', () => {
    const view = renderLayout(open(5, { focusKey: '5:view' }));
    view.update(open(6, { focusKey: '6:view' }));
    view.update(open(6, { focusKey: '6:edit' }));
    expect(window.scrollTo.mock.calls).toEqual([[0, 0]]);
  });

  it('draws the back bar above the panel box, with the chevron hidden from readers', () => {
    renderLayout(open(5, { backAction: <button type="button">Edit</button> }));
    const panel = screen.getByTestId('data-split-panel');
    expect(panel.className).toBe('min-w-0 bg-surface pb-[var(--safe-b)] pl-[var(--safe-l)] pr-[var(--safe-r)]');
    const [bar, box] = panel.children;
    expect(bar.className).toBe('sticky top-0 z-10 flex h-[52px] items-center justify-between gap-2 border-b border-line bg-surface px-2');
    expect(box.getAttribute('class')).toBe('');
    const back = screen.getByTestId('data-split-back');
    expect(bar.firstChild).toBe(back);
    expect(bar.lastChild.textContent).toBe('Edit');
    expect(back.className).toBe('flex min-h-[44px] items-center gap-1 rounded px-2 text-sm font-medium text-ink focus-visible:outline-2 focus-visible:outline-focus');
    expect(back).toHaveAttribute('type', 'button');
    expect(back.firstChild.getAttribute('aria-hidden')).toBe('true');
    expect(back.textContent).toBe('‹Tab');
  });

  it('gives the list wrapper no scrim and no class but its own', () => {
    renderLayout(open(5));
    expect(screen.getByTestId('data-split').className).toBe('relative');
    expect([...screen.getByTestId('data-split').children].map((c) => c.dataset.testid)).toEqual([
      'data-split-list', 'data-split-panel',
    ]);
  });
});

const PANEL_SHADOW = 'shadow-[-12px_0_32px_color-mix(in_srgb,var(--color-shade)_45%,transparent)]';
const PANEL_EDGE = 'max-w-full border-l border-line bg-surface';
const SCRIM = 'absolute inset-0 z-10 bg-[color-mix(in_srgb,var(--color-scrim)_66%,transparent)]';

describe('DataSplitLayout desktop classes', () => {
  it.each([
    [
      'split', 'relative max-[999px]:min-h-[34rem] min-[1000px]:grid min-[1000px]:grid-cols-[minmax(0,1fr)_440px]',
      `absolute inset-y-0 right-0 z-20 w-[440px] ${PANEL_EDGE} ${PANEL_SHADOW} min-[1000px]:static min-[1000px]:w-auto min-[1000px]:shadow-none`,
      `${SCRIM} min-[1000px]:hidden`,
    ],
    [
      'overlay', 'relative min-h-[34rem]',
      `absolute inset-y-0 right-0 z-20 w-[520px] ${PANEL_EDGE} ${PANEL_SHADOW}`,
      `${SCRIM} `,
    ],
  ])('draws the %s mode with its exact root, panel, scrim and box', (mode, root, panel, scrim) => {
    renderLayout(open(5, { mode }));
    const layout = screen.getByTestId('data-split');
    expect(layout.className).toBe(root);
    expect([...layout.children].map((c) => c.dataset.testid)).toEqual([
      'data-split-list', 'data-split-scrim', 'data-split-panel',
    ]);
    expect(screen.getByTestId('data-split-panel').className).toBe(panel);
    expect(screen.getByTestId('data-split-scrim').className).toBe(scrim);
    expect(screen.getByTestId('data-split-panel-box').className).toBe(
      'sticky top-[var(--notices-foot,0px)] flex max-h-[min(100dvh-var(--notices-foot,0px),100%)] min-h-0 flex-col',
    );
  });

  it('is a plain relative box with the list alone when shut', () => {
    renderLayout(SHUT);
    const layout = screen.getByTestId('data-split');
    expect(layout.className).toBe('relative');
    expect([...layout.children].map((c) => c.dataset.testid)).toEqual(['data-split-list']);
    expect(layout.firstChild.className).toBe('min-w-0');
  });

  it('keeps the list and panel nodes as the panel\'s content and mode change', () => {
    const view = renderLayout(open(5));
    const list = screen.getByTestId('data-split-list');
    const panel = screen.getByTestId('data-split-panel');
    const box = screen.getByTestId('data-split-panel-box');
    view.update(open(6));
    useIsMobile.mockReturnValue(true);
    view.update(open(6));
    expect(screen.getByTestId('data-split-list')).toBe(list);
    expect(screen.getByTestId('data-split-panel')).toBe(panel);
    expect(screen.getByTestId('data-split-panel-box')).toBe(box);
  });
});
