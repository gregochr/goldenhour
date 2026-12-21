import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import { renderShellWithCtx } from './renderShellWithCtx.jsx';

vi.mock('../api/almanacApi.js', () => ({ getAlmanac: vi.fn(), ALMANAC_DAYS: 90 }));

let mockIsMobile = false;
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => mockIsMobile }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  mockIsMobile = false;
});

describe('the This week bar help on a phone', () => {
  it('draws the compact help under the phone query', async () => {
    mockIsMobile = true;
    await renderShellWithCtx({});
    expect(within(screen.getByTestId('this-week-bar')).getByRole('button', { name: 'What the colours and outlines mean' }))
      .toHaveClass('wf-guide-link--compact');
  });

  it('draws the default help otherwise', async () => {
    await renderShellWithCtx({});
    expect(within(screen.getByTestId('this-week-bar')).getByRole('button', { name: 'What the colours and outlines mean' }))
      .not.toHaveClass('wf-guide-link--compact');
  });
});
