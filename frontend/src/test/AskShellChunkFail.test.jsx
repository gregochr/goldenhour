import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import {
  act, cleanup, fireEvent, screen,
} from '@testing-library/react';
import { renderAskShell } from './askShellHarness.jsx';
import { resetViewport } from './askViewport.js';
import { ASK_DOCK_ID } from '../components/ask/askIds.js';
import { __inspectForTests } from '../utils/dialogHistory.js';

/** The dock and the sheet whose chunks never arrive (pinned through the shell before W10). */
const sheetRenders = vi.hoisted(() => vi.fn());
vi.mock('../components/ask/AskDock.jsx', () => ({ default: () => { throw new Error('chunk'); } }));
vi.mock('../components/ask/AskSheet.jsx', () => ({ default: () => { sheetRenders(); throw new Error('chunk'); } }));
vi.mock('../api/askApi.js', async (importOriginal) => ({
  ...(await importOriginal()), getReady: vi.fn(() => new Promise(() => {})), getAskSettings: vi.fn(),
}));

afterEach(() => { cleanup(); vi.restoreAllMocks(); resetViewport(); });

describe('the Ask dock that fails to load', () => {
  it('says so in the dock\'s own column, under the dock\'s id, and can be dismissed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderAskShell({ width: 1280 });
    fireEvent.click(await screen.findByTestId('ask-field'));

    const column = await screen.findByRole('complementary', { name: 'Ask PhotoCast' });
    expect(column.id).toBe(ASK_DOCK_ID);
    expect(screen.queryByRole('dialog', { name: 'Ask PhotoCast' })).toBeNull();

    fireEvent.click(screen.getByTestId('chunk-error-close'));
    expect(screen.queryByRole('complementary', { name: 'Ask PhotoCast' })).toBeNull();
  });
});

describe('the Ask sheet that fails to load', () => {
  it('is not rendered before the reader opens it, and its failure adds no Back layer to the sheet\'s own', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderAskShell({ width: 390 });
    const bar = await screen.findByTestId('ask-bar');
    // Let any chunk the shell asked for arrive and render before saying none was drawn.
    await act(() => vi.dynamicImportSettled());
    await act(() => vi.dynamicImportSettled());
    expect(sheetRenders).not.toHaveBeenCalled();

    fireEvent.click(bar);

    expect(await screen.findByTestId('chunk-error')).toBeInTheDocument();
    expect(__inspectForTests().layers).toBe(1);
  });
});
