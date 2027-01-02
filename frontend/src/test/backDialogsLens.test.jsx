/** Back on a phone with the lens's filter sheet open closes the sheet. */
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import React, { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { installBackBrowser, uninstallBackBrowser } from './backTestKit.js';
import { __inspectForTests } from '../utils/dialogHistory.js';
import WindowFirstLensBar from '../components/WindowFirstLensBar.jsx';
import useRatingLens from '../hooks/useRatingLens.js';
import useReachLens from '../hooks/useReachLens.js';
import { installViewport, resetViewport } from './askViewport.js';

vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);

function Bar() {
  const lens = useReachLens('2026-08-04', false);
  const ratingLens = useRatingLens();
  const [sheetOpen, setSheetOpen] = useState(false);
  return (
    <WindowFirstLensBar lens={lens} ratingLens={ratingLens} sheetOpen={sheetOpen} onSheetOpenChange={setSheetOpen} />
  );
}

let browser;

beforeEach(() => {
  localStorage.clear();
  installViewport(390);
  browser = installBackBrowser();
});

afterEach(() => {
  uninstallBackBrowser();
  vi.unstubAllGlobals();
  resetViewport();
});

describe('the phone\'s filter sheet', () => {
  it('takes a history entry only while open, and Back closes it', async () => {
    render(<Bar />);
    await browser.settle();
    expect(__inspectForTests().layers).toBe(0);

    fireEvent.click(screen.getByTestId('window-first-lens-filters'));
    await browser.settle();
    expect(__inspectForTests().layers).toBe(1);

    await browser.back();

    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
