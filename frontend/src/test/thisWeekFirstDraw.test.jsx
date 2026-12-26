import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen } from '@testing-library/react';
import { renderShellWithCtx } from './renderShellWithCtx.jsx';

vi.mock('../components/WindowFirstHeatStrip.jsx', () => ({
  default: ({ cards }) => <div role="group" aria-label="Strip stub">{`${cards.length} cards`}</div>,
}));

afterEach(() => { vi.restoreAllMocks(); });

const drawable = { loading: false, heatStripCards: [{ key: 'k' }], paneItems: [{ key: 'k' }] };

describe('This week\'s first drawing, through the shell', () => {
  it('shows the loading line and hands the strip no cards while the reader\'s settings are out', async () => {
    await renderShellWithCtx(drawable, { settingsPending: true });

    expect(await screen.findByRole('group', { name: 'Strip stub' })).toHaveTextContent('0 cards');
    expect(screen.getByTestId('window-first-pane-status')).toHaveTextContent('Loading the forecast…');
  });

  it('draws the cards with no loading line once nothing is outstanding', async () => {
    await renderShellWithCtx(drawable, { settingsPending: false });

    expect(await screen.findByRole('group', { name: 'Strip stub' })).toHaveTextContent('1 cards');
    expect(screen.queryByText('Loading the forecast…')).toBeNull();
  });
});
