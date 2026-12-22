import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import {
  cleanup, fireEvent, screen,
} from '@testing-library/react';
import { renderAskShell } from './askShellHarness.jsx';
import { resetViewport } from './askViewport.js';
import { ASK_DOCK_ID } from '../components/ask/askIds.js';

/** The dock whose chunk never arrives (pinned through the shell before W10). */
vi.mock('../components/ask/AskDock.jsx', () => ({ default: () => { throw new Error('chunk'); } }));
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
