import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import BackendDownBanner from '../components/app/BackendDownBanner.jsx';

describe('BackendDownBanner', () => {
  it('is an alert saying the service is unavailable and the data may be out of date', () => {
    render(<BackendDownBanner />);
    const banner = screen.getByRole('alert');

    expect(banner).toBe(screen.getByTestId('backend-down-banner'));
    expect(banner.querySelector('.wf-aurora-strip-l1').textContent).toBe('Service unavailable');
    expect(banner.querySelector('.wf-aurora-strip-l2').textContent)
      .toBe('What you see may be out of date. This clears by itself when the service is back.');
  });

  it('wears the aurora strip in its down form, as a statement with nothing to press', () => {
    render(<BackendDownBanner />);
    const banner = screen.getByTestId('backend-down-banner');

    expect(banner).toHaveClass('wf-aurora-strip', 'wf-aurora-strip--down', 'mb-2');
    expect(banner).toHaveAttribute('data-actionable', 'false');
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('draws a decorative warning triangle stroked in the accent ink, never currentColor', () => {
    render(<BackendDownBanner />);
    const glyph = screen.getByTestId('backend-down-banner').querySelector('.wf-aurora-glyph');

    expect(glyph).toHaveAttribute('aria-hidden', 'true');
    expect(glyph.querySelector('svg')).toHaveAttribute('stroke', 'var(--acc-ink)');
    expect(glyph.innerHTML).not.toContain('currentColor');
  });
});
