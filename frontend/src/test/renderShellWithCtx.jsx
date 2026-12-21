import React from 'react';
import { vi } from 'vitest';
import { render, act } from '@testing-library/react';
import WindowFirstShell from '../components/WindowFirstShell.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import { lensShellCtx } from './shellLensHarness.jsx';

/**
 * Renders the shell over {@code lensShellCtx} with {@code over} laid on top, and the almanac feed left on its default.
 * The caller restores the spy (`vi.restoreAllMocks`). The tests of one part of This week use it so each file states
 * only the field it varies.
 *
 * @param {object} over fields to lay over the briefing context
 * @param {object} props props for the shell
 */
export async function renderShellWithCtx(over, props = {}) {
  vi.spyOn(briefingContext, 'useWindowFirstBriefing').mockReturnValue({ ...lensShellCtx(), ...over });
  await act(async () => {
    render(<WindowFirstShell onOpenSettings={vi.fn()} onSignOut={vi.fn()} locations={[]} {...props} />);
  });
}
