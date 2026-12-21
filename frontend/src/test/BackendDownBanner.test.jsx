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
});
