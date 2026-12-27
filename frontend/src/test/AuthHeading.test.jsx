import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import AuthHeading from '../components/auth/AuthHeading.jsx';

describe('AuthHeading', () => {
  it('is an h2 (the lockup owns the h1) in Figtree 800 22px bone ink', () => {
    render(<AuthHeading testId="h">Sign in</AuthHeading>);

    const heading = screen.getByRole('heading', { level: 2, name: 'Sign in' });
    expect(heading).toBe(screen.getByTestId('h'));
    expect(heading).toHaveClass(
      'font-extrabold', 'text-[22px]', 'leading-tight', 'tracking-[-0.015em]', 'text-ink',
    );
  });

  it('never takes a verdict, status or danger colour, and renders no kicker', () => {
    const { container } = render(<AuthHeading>Sign in</AuthHeading>);

    expect(container.querySelector('h2').className).not.toMatch(/danger|verdict|danger|-ok(?![a-z0-9-])/);
    // Exactly one element: the heading, with nothing rendered above it.
    expect(container.children).toHaveLength(1);
  });

  it('renders no data-testid when none is given', () => {
    const { container } = render(<AuthHeading>Sign in</AuthHeading>);
    expect(container.querySelector('h2')).not.toHaveAttribute('data-testid');
  });

  it('is a focus target only when it is given a ref, and then draws no outline', () => {
    const ref = { current: null };
    const { rerender } = render(<AuthHeading testId="h">Sign in</AuthHeading>);
    expect(screen.getByTestId('h')).not.toHaveAttribute('tabindex');

    rerender(<AuthHeading testId="h" ref={ref}>Sign in</AuthHeading>);

    expect(screen.getByTestId('h')).toHaveAttribute('tabindex', '-1');
    expect(screen.getByTestId('h')).toHaveClass('focus:outline-hidden');
  });
});
