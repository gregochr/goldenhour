import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import BackendDownBanner from '../components/app/BackendDownBanner.jsx';

describe('BackendDownBanner', () => {
  it('says the service is unavailable and the data may be stale', () => {
    render(<BackendDownBanner />);
    expect(screen.getByTestId('backend-down-banner')).toHaveTextContent(
      'Service is temporarily unavailable. Data shown may be stale.',
    );
  });

  it('is a full-width, border-box, overflow-hidden danger strip', () => {
    render(<BackendDownBanner />);
    const banner = screen.getByTestId('backend-down-banner');
    expect(banner).toHaveClass('bg-danger/15', 'border-b', 'border-danger', 'py-3');
    expect(banner.style.width).toBe('100%');
    expect(banner.style.boxSizing).toBe('border-box');
    expect(banner.style.overflow).toBe('hidden');
  });

  it('centres its message in the app column', () => {
    render(<BackendDownBanner />);
    expect(screen.getByText(/Service is temporarily unavailable/)).toHaveClass(
      'max-w-4xl', 'mx-auto', 'px-4', 'text-sm', 'text-danger-2', 'text-center',
    );
  });
});
