import React from 'react';
import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import {
  act, cleanup, fireEvent, render, screen,
} from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** `ShellAskDocks` (shell-app-split-plan.md W10): the docked column, Ask's or the guide's. */
const dockChild = vi.hoisted(() => ({ props: null, guide: null, mode: 'draw' }));
vi.mock('../components/shell/shellChunks.js', () => ({
  AskDock: (props) => {
    if (dockChild.mode === 'wait') throw new Promise(() => {});
    if (dockChild.mode === 'late' && dockChild.gate) throw dockChild.gate;
    if (dockChild.mode === 'fail') throw new Error('chunk');
    dockChild.props = props;
    return <div data-testid="a-dock" />;
  },
}));
vi.mock('../components/guide/GuideDock.jsx', () => ({
  default: (props) => { dockChild.guide = props; return <div data-testid="a-guide" />; },
}));

import { ASK_DOCK_ID } from '../components/ask/askIds.js';
import { ASK_DOCK_CONTEXT } from '../utils/shellTables.js';
import ShellAskDocks from '../components/shell/ShellAskDocks.jsx';

const askContent = { askViewSpec: { view: 'plan', label: 'This week' }, askPickActions: vi.fn(), askPlanActions: {} };
const inputRef = { current: null };
const closeAskDock = vi.fn();
const screenFocusNode = vi.fn();

function draw(over = {}, mode = 'draw') {
  Object.assign(dockChild, { props: null, guide: null, mode });
  const column = (next) => (
    <ShellAskDocks
      askDockShown
      guideDockShown={false}
      askSurface="wide"
      askDialogOpen={false}
      mapOpen={false}
      askDockInputRef={inputRef}
      closeAskDock={closeAskDock}
      screenFocusNode={screenFocusNode}
      dockQuiet={false}
      askContent={askContent}
      {...over}
      {...next}
    />
  );
  const view = render(column());
  return (next) => view.rerender(column(next));
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('ShellAskDocks', () => {
  it('draws neither column when neither is shown', () => {
    draw({ askDockShown: false });
    expect(screen.queryByTestId('a-dock')).toBeNull();
    expect(screen.queryByTestId('a-guide')).toBeNull();
  });

  it('hands the dock the view, the actions and the focus targets', () => {
    draw();
    expect(dockChild.props).toMatchObject({
      band: 'wide', sticky: true, inert: false, view: 'plan', viewLabel: 'This week', inputRef,
      onClose: closeAskDock, fallbackFocus: screenFocusNode, pickActions: askContent.askPickActions,
      planActions: askContent.askPlanActions, focusOnMount: true,
    });
  });

  it('follows the map view, a dialog over the column and a quiet return', () => {
    draw();
    expect(dockChild.props.contextLabel).toBe(ASK_DOCK_CONTEXT.plan);
    cleanup();
    draw({ mapOpen: true, askDialogOpen: true, dockQuiet: true });
    expect(dockChild.props.contextLabel).toBe(ASK_DOCK_CONTEXT.map);
    expect(dockChild.props).toMatchObject({ inert: true, focusOnMount: false });
  });

  it('holds the column with its own fallback while the chunk is on the way', () => {
    draw({ askSurface: 'desktop' }, 'wait');
    const hold = screen.getByTestId('ask-dock-fallback');
    expect(hold.dataset.band).toBe('desktop');
    expect(hold).toHaveAttribute('data-sticky', '');
  });

  it('tells the dock that replaces the fallback the column is already open, and only that opening', async () => {
    let arrive;
    dockChild.gate = new Promise((done) => { arrive = done; });
    const redraw = draw({}, 'late');
    expect(screen.getByTestId('ask-dock-fallback')).toBeInTheDocument();
    await act(async () => { dockChild.gate = null; arrive(); });
    expect(await screen.findByTestId('a-dock')).toBeInTheDocument();
    expect(dockChild.props.held).toBe(true);

    redraw({ askDockShown: false });
    redraw({ askDockShown: true });
    expect(dockChild.props.held).toBe(false);
  });

  it('does not tell a dock drawn with no fallback that the column is open', () => {
    draw();
    expect(dockChild.props.held).toBe(false);
  });

  it('says so in the column when the chunk fails, and closes from there', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    draw({}, 'fail');
    expect(screen.getByRole('complementary', { name: 'Ask PhotoCast' }).id).toBe(ASK_DOCK_ID);
    fireEvent.click(screen.getByTestId('chunk-error-close'));
    expect(closeAskDock).toHaveBeenCalledTimes(1);
  });

  it.each([[false], [true]])('draws the guide\'s column, inert under a dialog: %s', (askDialogOpen) => {
    draw({ askDockShown: false, guideDockShown: true, askDialogOpen });
    expect(screen.getByTestId('a-guide')).toBeInTheDocument();
    expect(dockChild.guide).toEqual({ band: 'wide', sticky: true, inert: askDialogOpen });
  });
});

describe('the dock that replaces its fallback', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

  it('has no width-in of its own', () => {
    expect(css).toMatch(/\.wf-ask-dock\[data-held\]\s*\{\s*animation:\s*none;\s*\}/);
  });
});
