import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { renderShellWithCtx } from './renderShellWithCtx.jsx';

const chunk = vi.hoisted(() => {
  const gate = {};
  gate.arrived = new Promise((resolve) => { gate.arrive = resolve; });
  return gate;
});
vi.mock('../api/settingsApi.js', () => ({ markComingUpSeen: vi.fn() }));
vi.mock('../components/WindowFirstHeatStrip.jsx', async () => {
  await chunk.arrived;
  return { default: () => <div role="group" aria-label="Strip stub" /> };
});

afterEach(() => { vi.restoreAllMocks(); });

describe('This week while the heat strip\'s chunk is still on its way', () => {
  it('keeps Further ahead hidden, holds the space and answers an early jump once the strip is in', async () => {
    await renderShellWithCtx({
      loading: false, heatStripCards: [{ key: 'k' }], paneItems: [{ key: 'k' }], heatSpots: [{ id: 1 }],
    });
    const heading = () => document.getElementById('wf-further-ahead-h');

    await act(async () => { fireEvent.click(screen.getByTestId('further-ahead-jump')); });

    expect(screen.getByTestId('further-ahead')).not.toBeVisible();
    expect(screen.getByTestId('draw-reserve')).toBeInTheDocument();
    expect(screen.getByTestId('window-first-pane-status')).toHaveTextContent('Loading the forecast…');
    expect(heading()).not.toHaveFocus();

    await act(async () => { chunk.arrive(); });
    await screen.findByRole('group', { name: 'Strip stub' });

    expect(screen.getByTestId('further-ahead')).toBeVisible();
    expect(screen.queryByTestId('draw-reserve')).toBeNull();
    expect(heading()).toHaveFocus();
  });
});
