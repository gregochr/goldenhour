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

  it('is a full-width, border-box, overflow-hidden strip, so it cannot widen a 390 px screen', () => {
    render(<BackendDownBanner />);
    const { style } = screen.getByTestId('backend-down-banner');
    expect(style.width).toBe('100%');
    expect(style.boxSizing).toBe('border-box');
    expect(style.overflow).toBe('hidden');
  });
});
