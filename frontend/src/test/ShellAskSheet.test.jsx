import React from 'react';
import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import {
  cleanup, fireEvent, render, screen,
} from '@testing-library/react';
import { __inspectForTests } from '../utils/dialogHistory.js';

/** `ShellAskSheet` (shell-app-split-plan.md W10): when the sheet is mounted and what it is handed. */
const sheetChild = vi.hoisted(() => ({ props: null, mode: 'draw' }));
vi.mock('../components/shell/shellChunks.js', () => ({
  AskSheet: (props) => {
    if (sheetChild.mode === 'wait') throw new Promise(() => {});
    if (sheetChild.mode === 'fail') throw new Error('chunk');
    sheetChild.props = props;
    return <div data-testid="a-sheet" />;
  },
}));

import ShellAskSheet from '../components/shell/ShellAskSheet.jsx';

const askContent = { askViewSpec: { view: 'map', label: 'Map' }, askPickActions: vi.fn(), askPlanActions: {} };
const closeAskSheet = vi.fn();
const askRestoreFallback = vi.fn();

function draw({
  askEntry = 'bar', askSheetShown = true, askSheetLoaded = false, mode = 'draw',
} = {}) {
  Object.assign(sheetChild, { props: null, mode });
  return render(
    <ShellAskSheet
      askEntry={askEntry}
      askSheetShown={askSheetShown}
      askSheetLoaded={askSheetLoaded}
      closeAskSheet={closeAskSheet}
      askRestoreFallback={askRestoreFallback}
      askContent={askContent}
    />,
  );
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.resetAllMocks(); });

describe('ShellAskSheet', () => {
  it.each([
    ['there is no entry', { askEntry: null, askSheetLoaded: true }],
    ['it has never been opened', { askSheetShown: false }],
  ])('mounts nothing while %s', (_name, given) => {
    draw(given);
    expect(screen.queryByTestId('a-sheet')).toBeNull();
  });

  it('stays mounted, closed, once loaded', () => {
    draw({ askSheetShown: false, askSheetLoaded: true });
    expect(sheetChild.props.open).toBe(false);
  });

  it('hands the sheet the view, the actions and both ways back', () => {
    draw();
    expect(sheetChild.props).toEqual({
      open: true, onClose: closeAskSheet, view: 'map', viewLabel: 'Map', pickActions: askContent.askPickActions,
      planActions: askContent.askPlanActions, restoreFallback: askRestoreFallback,
    });
  });

  it('stands in as the dialog, outside the page, while the chunk is on the way, and Escape cancels', () => {
    const { container } = draw({ mode: 'wait' });
    expect(container).toBeEmptyDOMElement();
    expect(screen.getByRole('dialog', { name: 'Ask PhotoCast' })).toBe(screen.getByTestId('ask-sheet-fallback'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(closeAskSheet).toHaveBeenCalledTimes(1);
  });

  it('gives focus back where the shell says when the stand-in goes and leaves it nowhere', () => {
    const door = document.body.appendChild(document.createElement('button'));
    askRestoreFallback.mockReturnValue(door);
    draw({ mode: 'wait' }).unmount();
    expect(document.activeElement).toBe(door);
    door.remove();
  });

  it('leaves no stand-in once the sheet is closed', () => {
    draw({ mode: 'wait', askSheetShown: false, askSheetLoaded: true });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says so over the page when the chunk fails, registers no Back layer of its own, and closes', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    draw({ mode: 'fail' });
    expect(screen.getByRole('dialog', { name: 'Ask PhotoCast' })).toBeInTheDocument();
    expect(__inspectForTests().layers).toBe(0);
    fireEvent.click(screen.getByTestId('chunk-error-close'));
    expect(closeAskSheet).toHaveBeenCalledTimes(1);
  });

  it('shows no failure once the sheet is closed', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    draw({ mode: 'fail', askSheetShown: false, askSheetLoaded: true });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
