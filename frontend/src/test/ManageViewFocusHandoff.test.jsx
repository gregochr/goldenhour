/**
 * A change of width swaps one Operations navigation for another: focus that was in the old one stays in the new one.
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import './manageViewMocks.js';
import { loadAt, resetWorld, setWidth, settle } from './manageViewStubs.jsx';
import ManageView from '../components/ManageView.jsx';

afterEach(() => vi.unstubAllGlobals());

const control = () => screen.queryByTestId('manage-section-select') ?? screen.getByTestId('manage-tab-users');

async function mount(layout) {
  resetWorld(layout);
  loadAt('#manage/users');
  render(<ManageView onComplete={vi.fn()} />);
  await settle();
}

const CROSSINGS = [['phone', 'tablet'], ['tablet', 'phone'], ['tablet', 'wide'], ['wide', 'tablet'], ['phone', 'wide'], ['wide', 'phone']];

describe('focus in the Operations navigation across a change of width', () => {
  it.each(CROSSINGS)('goes from %s to the tab showing on %s', async (from, to) => {
    await mount(from);
    control().focus();

    setWidth(to);
    await settle();

    expect(document.activeElement).toBe(control());
  });

  it('is left alone when it was elsewhere', async () => {
    await mount('phone');
    setWidth('tablet');
    await settle();
    expect(document.activeElement).toBe(document.body);
  });
});
