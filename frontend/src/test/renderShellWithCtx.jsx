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
 * @returns {Promise<{rerender: function}>} {@code rerender(over, props)} lays both over the same mounted shell
 */
export async function renderShellWithCtx(over, props = {}) {
  const context = vi.spyOn(briefingContext, 'useWindowFirstBriefing');
  const handlers = { onOpenSettings: vi.fn(), onSignOut: vi.fn(), locations: [] };
  const shell = (fields, shellProps) => {
    context.mockReturnValue({ ...lensShellCtx(), ...fields });
    return <WindowFirstShell {...handlers} {...shellProps} />;
  };
  let view;
  await act(async () => { view = render(shell(over, props)); });
  return {
    rerender: (fields, shellProps) => act(async () => { view.rerender(shell(fields, shellProps)); }),
  };
}
