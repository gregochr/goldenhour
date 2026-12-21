import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import AppFooter from '../components/app/AppFooter.jsx';

describe('AppFooter', () => {
  it('passes inert and hidden straight through to the footer element', () => {
    const { rerender } = render(<AppFooter inert={false} hidden={false} />);
    expect(screen.getByRole('contentinfo')).not.toHaveAttribute('inert');
    expect(screen.getByRole('contentinfo')).not.toHaveAttribute('hidden');

    rerender(<AppFooter inert hidden={false} />);
    expect(screen.getByRole('contentinfo')).toHaveAttribute('inert');
    expect(screen.getByRole('contentinfo')).not.toHaveAttribute('hidden');

    rerender(<AppFooter inert={false} hidden />);
    expect(screen.getByRole('contentinfo', { hidden: true })).toHaveAttribute('hidden');
    expect(screen.getByRole('contentinfo', { hidden: true })).not.toHaveAttribute('inert');
  });

  it.each([
    ['Instagram', 'https://www.instagram.com/photocastuk'],
    ['Facebook', 'https://www.facebook.com/photocast'],
  ])('links %s to its page in a new tab, without leaking the opener', (name, href) => {
    render(<AppFooter inert={false} hidden={false} />);
    const link = screen.getByRole('link', { name });
    expect(link).toHaveAttribute('href', href);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('offers exactly the two social links', () => {
    render(<AppFooter inert={false} hidden={false} />);
    expect(screen.getAllByRole('link')).toHaveLength(2);
  });
});
