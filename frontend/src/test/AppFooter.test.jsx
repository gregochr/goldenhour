import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import AppFooter from '../components/app/AppFooter.jsx';

describe('AppFooter', () => {
  it('is a contentinfo landmark carrying its border, padding and margin classes', () => {
    render(<AppFooter inert={false} hidden={false} />);
    const footer = screen.getByRole('contentinfo');
    expect(footer).toHaveClass('border-t', 'border-line', 'px-4', 'py-4', 'mt-8');
    expect(footer).not.toHaveAttribute('inert');
    expect(footer).not.toHaveAttribute('hidden');
  });

  it('passes inert and hidden straight through to the footer element', () => {
    const { rerender } = render(<AppFooter inert hidden={false} />);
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
    expect(link).toHaveClass('text-ink-3', 'hover:text-on', 'transition-colors');
  });

  it('draws one 18px icon per link and nothing else', () => {
    render(<AppFooter inert={false} hidden={false} />);
    expect(screen.getAllByRole('link')).toHaveLength(2);
    screen.getAllByRole('link').forEach((link) => {
      const icon = link.querySelector('svg');
      expect(icon).toHaveAttribute('width', '18');
      expect(icon).toHaveAttribute('height', '18');
    });
  });
});
