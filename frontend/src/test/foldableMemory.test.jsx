import React, { useRef } from 'react';
import {
  describe, it, expect, afterEach, vi,
} from 'vitest';
import {
  act, cleanup, fireEvent, render, renderHook, screen,
} from '@testing-library/react';
import PropTypes from 'prop-types';
import { createCardMemory, describeControl, findControl } from '../utils/cardMemory.js';
import { CardMemoryContext } from '../context/CardMemoryContext.js';
import { useKeepCardFocus, useRestoreCardFocus } from '../hooks/useCardFocus.js';
import { useSheetExpansion } from '../hooks/useSheetExpansion.js';
import { useLayoutShift } from '../hooks/useLayoutShift.js';
import { useMediaQuery } from '../hooks/useMediaQuery.js';
import { BOOK_QUERY } from '../utils/phoneLayout.js';
import { sheetCover } from '../utils/placeSheet.js';
import { placePanelNarrow, placePanelWidth } from '../utils/mapCallout.js';
import { installViewport, resetViewport } from './askViewport.js';
import { SubRegionActionButton } from '../components/subregions/SubRegionActions.jsx';
import { useSubRegionStatus } from '../context/SubRegionStatusContext.jsx';
import { subRegionAction } from '../utils/subRegionAction.js';

vi.mock('../context/SubRegionStatusContext.jsx', () => ({ useSubRegionStatus: vi.fn() }));
vi.mock('../utils/subRegionAction.js', () => ({ subRegionAction: vi.fn() }));

afterEach(() => {
  cleanup();
  resetViewport();
});

describe('the card memory', () => {
  it('keeps what one place wrote, and forgets it for another or when cleared', () => {
    const memory = createCardMemory();
    memory.write('a', { expanded: true });
    memory.write('a', { scroll: 40 });
    expect(memory.read('a')).toMatchObject({ expanded: true, scroll: 40 });
    expect(memory.read('b')).toEqual({});
    memory.write('b', { expanded: false });
    expect(memory.read('a')).toEqual({});
    memory.clear();
    expect(memory.read('b')).toEqual({});
  });

  it('finds the twin of a control by test id and window, else by name, else not at all', () => {
    const root = document.createElement('div');
    root.innerHTML = '<button data-testid="row" data-ev-id="1"></button><button data-testid="row" data-ev-id="2"></button>'
      + '<button aria-label="Close"></button>';
    const [one, two, close] = root.children;
    expect(findControl(root, describeControl(two))).toBe(two);
    expect(findControl(root, describeControl(one))).toBe(one);
    expect(findControl(root, { testId: 'gone', evId: null, label: 'Close' })).toBe(close);
    expect(findControl(root, { testId: 'gone', evId: null, label: null })).toBeNull();
    expect(findControl(root, { testId: null, evId: null, label: 'Close' })).toBe(close);
    expect(findControl(root, { testId: null, evId: null, label: 'Nobody' })).toBeNull();
  });
});

/** A card with one named control and a close button, keeping and restoring focus. */
function Card({ name, control }) {
  const rootRef = useRef(null);
  const closeRef = useRef(null);
  useKeepCardFocus(() => rootRef.current, 'place');
  useRestoreCardFocus(() => rootRef.current, 'place', closeRef);
  return (
    <div ref={rootRef}>
      <button type="button" ref={closeRef} data-testid="close">Close</button>
      <button type="button" data-testid={control}>{name}</button>
    </div>
  );
}
Card.propTypes = { name: PropTypes.string.isRequired, control: PropTypes.string.isRequired };

describe('focus across a swap of cards', () => {
  const draw = (memory, which, control = 'plan') => (
    <CardMemoryContext.Provider value={memory}>
      <Card key={which} name={which} control={control} />
    </CardMemoryContext.Provider>
  );

  it('lands on the same control of the other card', () => {
    const memory = createCardMemory();
    const view = render(draw(memory, 'sheet'));
    screen.getByTestId('plan').focus();
    view.rerender(draw(memory, 'panel'));
    expect(document.activeElement).toBe(screen.getByTestId('plan'));
    expect(screen.getByTestId('plan')).toHaveTextContent('panel');
  });

  it('lands on the close button where the other card has no such control', () => {
    const memory = createCardMemory();
    const view = render(draw(memory, 'sheet', 'more'));
    screen.getByTestId('more').focus();
    view.rerender(draw(memory, 'panel', 'other'));
    expect(document.activeElement).toBe(screen.getByTestId('close'));
  });

  it('takes no focus when the card did not hold it, or something else has it', () => {
    const memory = createCardMemory();
    const view = render(draw(memory, 'sheet'));
    view.rerender(draw(memory, 'panel'));
    expect(document.activeElement).toBe(document.body);
    memory.write('place', { focus: { testId: 'plan', evId: null, label: null } });
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    outside.focus();
    view.rerender(draw(memory, 'sheet'));
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });
});

describe('the sheet view across a swap', () => {
  it('opens where the last sheet of the same place was left', () => {
    const memory = createCardMemory();
    const wrapper = ({ children }) => <CardMemoryContext.Provider value={memory}>{children}</CardMemoryContext.Provider>;
    const first = renderHook(() => useSheetExpansion(7), { wrapper });
    act(() => first.result.current.setExpanded(true));
    first.unmount();
    expect(renderHook(() => useSheetExpansion(7), { wrapper }).result.current.expanded).toBe(true);
    expect(renderHook(() => useSheetExpansion(8), { wrapper }).result.current.expanded).toBe(false);
  });
});

/** The map's menus and focus across a change of layout. */
function Shift({ isMobile, place, setMenu }) {
  const paneRef = useRef(null);
  const { cardMemory, book } = useLayoutShift({
    isMobile, selectedLocationName: place, setOpenMapMenu: setMenu, mapPaneRef: paneRef,
  });
  return (
    <div className="wf-map-screen">
      <div ref={paneRef} tabIndex={-1} data-testid="pane" data-book={String(book)} />
      {!isMobile && <button type="button" data-testid="toolbar">Filters</button>}
      <button type="button" data-testid="keep" onClick={() => cardMemory.write('a', { expanded: true })}>Keep</button>
      <output data-testid="kept">{String(cardMemory.read('a').expanded ?? false)}</output>
    </div>
  );
}
Shift.propTypes = { isMobile: PropTypes.bool.isRequired, place: PropTypes.string, setMenu: PropTypes.func.isRequired };

describe('a change of layout', () => {
  it('releases the menus of the layout left, and leaves the others', () => {
    let menu = 'peek:lay';
    const setMenu = vi.fn((update) => { menu = update(menu); });
    const view = render(<Shift isMobile place="a" setMenu={setMenu} />);
    expect(setMenu).not.toHaveBeenCalled();
    view.rerender(<Shift isMobile={false} place="a" setMenu={setMenu} />);
    expect(menu).toBeNull();
    menu = 'filters';
    view.rerender(<Shift isMobile place="a" setMenu={setMenu} />);
    expect(menu).toBe('filters');
  });

  it('puts focus on the pane when the control that had it has gone, and only then', async () => {
    const view = render(<Shift isMobile={false} place="a" setMenu={() => {}} />);
    screen.getByTestId('toolbar').focus();
    view.rerender(<Shift isMobile place="a" setMenu={() => {}} />);
    await act(() => new Promise((done) => { requestAnimationFrame(done); }));
    expect(document.activeElement).toBe(screen.getByTestId('pane'));
    screen.getByTestId('keep').focus();
    view.rerender(<Shift isMobile={false} place="a" setMenu={() => {}} />);
    await act(() => new Promise((done) => { requestAnimationFrame(done); }));
    expect(document.activeElement).toBe(screen.getByTestId('keep'));
  });

  it('rescues focus from a sheet of the map’s own that is drawn outside the view', async () => {
    const sheetRoot = document.createElement('div');
    sheetRoot.setAttribute('data-testid', 'bottom-sheet-root');
    sheetRoot.innerHTML = '<button type="button">Done</button>';
    document.body.appendChild(sheetRoot);
    const view = render(<Shift isMobile place="a" setMenu={() => {}} />);
    sheetRoot.firstChild.focus();
    sheetRoot.remove();
    view.rerender(<Shift isMobile={false} place="a" setMenu={() => {}} />);
    await act(() => new Promise((done) => { requestAnimationFrame(done); }));
    expect(document.activeElement).toBe(screen.getByTestId('pane'));
  });

  it('forgets the card when no place is selected', () => {
    const view = render(<Shift isMobile place="a" setMenu={() => {}} />);
    fireEvent.click(screen.getByTestId('keep'));
    view.rerender(<Shift isMobile place={undefined} setMenu={() => {}} />);
    view.rerender(<Shift isMobile place="a" setMenu={() => {}} />);
    expect(screen.getByTestId('kept')).toHaveTextContent('false');
  });
});

describe('the shapes in scripts', () => {
  it('follows the window in and out of the book', () => {
    const viewport = installViewport(951, 585);
    const { result } = renderHook(() => useMediaQuery(BOOK_QUERY));
    expect(result.current).toBe(true);
    act(() => viewport.resize(956, undefined, 440));
    expect(result.current).toBe(false);
  });

  it('covers to the middle of the window in the split, never less than the floor, until the sheet is measured', () => {
    expect(sheetCover(700, 74, 0, 867)).toBe(434);
    expect(sheetCover(700, 74, 200, 867)).toBe(274);
    expect(sheetCover(700, 74, 0, 100)).toBe(414);
    // A shorter split keeps the 340px floor, the figure the stylesheet uses.
    expect(sheetCover(700, 74, 0, 690)).toBe(414);
    // Where the card says it holds no warning, the lower floor.
    expect(sheetCover(700, 74, 0, 690, 300)).toBe(374);
    // Outside the split the cap's own floor holds under a lower one, and a raised floor raises it.
    expect(sheetCover(600, 74, 0, 0, 300)).toBe(414);
    expect(sheetCover(600, 74, 0, 0, 380)).toBe(454);
  });

  it('halves the pane for the book panel, past the docked panel’s 384px', () => {
    expect(placePanelWidth(913, true)).toBe(456.5);
    expect(placePanelWidth(913)).toBe(384);
    expect(placePanelNarrow(1000, true)).toBe(true);
    expect(placePanelNarrow(1000)).toBe(false);
  });
});

describe('the sub-region button, redrawn while Settings is open', () => {
  it('hands Settings a way to find the button that now stands in its place', () => {
    const openSubRegions = vi.fn();
    vi.mocked(useSubRegionStatus).mockReturnValue({ state: {}, openSubRegions });
    vi.mocked(subRegionAction).mockReturnValue({ label: 'Change' });
    const view = render(<SubRegionActionButton key="sheet" testId="change" />);
    fireEvent.click(screen.getByTestId('change'));
    view.rerender(<SubRegionActionButton key="panel" testId="change" />);
    expect(openSubRegions.mock.calls[0][0]()).toBe(screen.getByTestId('change'));
  });
});
