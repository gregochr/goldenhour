import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import Facts from '../../components/shared/Facts.jsx';

describe('Facts', () => {
  it('renders each item as its own span, in order', () => {
    const { container } = render(<Facts items={['08:11', '2°C', '6.9 mph']} />);
    const row = container.querySelector('.wf-fact-row');
    expect(row.children).toHaveLength(3);
    expect([...row.children].map((el) => el.textContent.replace(/,$/, ''))).toEqual(['08:11', '2°C', '6.9 mph']);
  });

  it('drops falsy items and renders nothing when none are left', () => {
    const { container, rerender } = render(<Facts items={['a', null, false, undefined, '', 'b']} />);
    const items = [...container.querySelector('.wf-fact-row').children];
    expect(items.map((el) => el.textContent.replace(/,$/, ''))).toEqual(['a', 'b']);
    rerender(<Facts items={[null, false]} />);
    expect(container.querySelector('.wf-fact-row')).toBeNull();
  });

  it('keeps a numeric zero and drops only null, undefined, false and the empty string', () => {
    const { container } = render(<Facts items={[0, null, undefined, false, '', 'x']} />);
    const row = container.querySelector('.wf-fact-row');
    expect(row.textContent).toBe('0, x');
  });

  it('puts a hidden comma between items only, never before the first or after the last', () => {
    const { container } = render(<Facts items={['a', 'b', 'c']} />);
    const seps = container.querySelectorAll('.sr-only');
    expect(seps).toHaveLength(2);
    seps.forEach((el) => expect(el.textContent).toBe(','));
    expect(container.textContent).toBe('a, b, c');
    // The last item carries no comma of its own.
    expect(container.querySelector('.wf-fact-row').lastElementChild.querySelector('.sr-only')).toBeNull();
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
