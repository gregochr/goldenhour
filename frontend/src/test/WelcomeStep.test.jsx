import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import WelcomeStep from '../components/register/WelcomeStep.jsx';

describe('WelcomeStep', () => {
  it('welcomes the reader and says what happens next', () => {
    render(<WelcomeStep />);

    expect(screen.getByRole('heading', { name: 'Welcome to PhotoCast!' })).toBeInTheDocument();
    expect(screen.getByTestId('success-step')).toHaveTextContent('Redirecting…');
  });
});
