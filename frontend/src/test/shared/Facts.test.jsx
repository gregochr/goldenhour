import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import Facts from '../../components/shared/Facts.jsx';

describe('Facts', () => {
  it('renders each item as its own span, in order', () => {
    const { container } = render(<Facts items={['08:11', '2°C', '6.9 mph']} />);
    const row = container.querySelector('.wf-fact-row');
    const items = [...row.children].filter((el) => !el.classList.contains('sr-only'));
    expect(items.map((el) => el.textContent)).toEqual(['08:11', '2°C', '6.9 mph']);
  });

  it('drops falsy items and renders nothing when none are left', () => {
    const { container, rerender } = render(<Facts items={['a', null, false, undefined, '', 'b']} />);
    const items = [...container.querySelector('.wf-fact-row').children].filter((el) => !el.classList.contains('sr-only'));
    expect(items.map((el) => el.textContent)).toEqual(['a', 'b']);
    rerender(<Facts items={[null, false]} />);
    expect(container.querySelector('.wf-fact-row')).toBeNull();
  });

  it('puts a hidden comma between items only, never before the first or after the last', () => {
    const { container } = render(<Facts items={['a', 'b', 'c']} />);
    const seps = container.querySelectorAll('.sr-only');
    expect(seps).toHaveLength(2);
    seps.forEach((el) => expect(el.textContent).toBe(','));
    expect(container.textContent).toBe('a, b, c');
    expect(container.querySelector('.wf-fact-row').firstElementChild.classList.contains('sr-only')).toBe(false);
    expect(container.querySelector('.wf-fact-row').lastElementChild.classList.contains('sr-only')).toBe(false);
  });

  it('keeps a pause in the accessible name of a button that contains it', () => {
    render(<button type="button"><Facts items={['Seascape', '45 min']} /></button>);
    expect(screen.getByRole('button', { name: 'Seascape, 45 min' })).toBeInTheDocument();
  });

  it('adds extra classes and never a middot', () => {
    const { container } = render(<Facts items={['a', 'b']} className="extra" />);
    const row = container.querySelector('.wf-fact-row');
    expect(row.className).toContain('extra');
    expect(row.textContent).not.toContain('·');
  });
});
