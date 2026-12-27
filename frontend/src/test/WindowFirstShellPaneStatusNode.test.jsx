import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import WindowFirstShell from '../components/WindowFirstShell.jsx';
import * as briefingContext from '../context/WindowFirstBriefingContext.jsx';
import { lensShellCtx } from './shellLensHarness.jsx';

vi.mock('../api/almanacApi.js', () => ({ getAlmanac: vi.fn(), ALMANAC_DAYS: 90 }));

const shell = () => <WindowFirstShell onOpenSettings={vi.fn()} onSignOut={vi.fn()} locations={[]} />;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the pane status wrapper', () => {
  it('is the same node before and after the briefing loads', async () => {
    const spy = vi.spyOn(briefingContext, 'useWindowFirstBriefing');
    spy.mockReturnValue({ ...lensShellCtx(), loading: true });
    let view;
    await act(async () => { view = render(shell()); });
    const wrapper = screen.getByTestId('window-first-pane-status');
    expect(wrapper).toHaveTextContent('Loading the forecast…');

    spy.mockReturnValue({ ...lensShellCtx(), loading: false });
    await act(async () => { view.rerender(shell()); });

    expect(screen.getByTestId('window-first-pane-status')).toBe(wrapper);
    expect(wrapper).toHaveTextContent('No forecast to show.');
  });
});
