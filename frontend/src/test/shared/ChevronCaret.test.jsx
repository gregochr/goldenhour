import React from 'react';
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import Chevron from '../../components/shared/Chevron.jsx';
import Caret from '../../components/shared/Caret.jsx';

function svgOf(ui) {
  const { container } = render(ui);
  return container.querySelector('svg');
}

describe('Chevron', () => {
  it('is a decorative 14 px svg with the shared path', () => {
    const svg = svgOf(<Chevron />);
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('focusable', 'false');
    expect(svg).toHaveAttribute('width', '14');
    expect(svg.querySelector('path')).toHaveAttribute('d', 'M3 5.5l4 4 4-4');
    expect(svg).not.toHaveAttribute('aria-expanded');
  });

  it('is closed by default and takes wf-chev--open when open', () => {
    expect(svgOf(<Chevron />)).not.toHaveClass('wf-chev--open');
    expect(svgOf(<Chevron open />)).toHaveClass('wf-chev', 'wf-chev--open');
  });

  it('adds the tree and docked-bottom classes, a size and the caller\'s className', () => {
    expect(svgOf(<Chevron variant="tree" />)).toHaveClass('wf-chev--tree');
    expect(svgOf(<Chevron docked="bottom" />)).toHaveClass('wf-chev--up');
    const plain = svgOf(<Chevron variant="disclosure" docked="top" />);
    expect(plain).not.toHaveClass('wf-chev--tree');
    expect(plain).not.toHaveClass('wf-chev--up');
    const sized = svgOf(<Chevron size={20} className="mine" />);
    expect(sized).toHaveAttribute('width', '20');
    expect(sized).toHaveClass('mine');
  });
});

describe('Caret', () => {
  it('is a decorative 8 px filled triangle', () => {
    const svg = svgOf(<Caret />);
    expect(svg).toHaveClass('wf-caret');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('focusable', 'false');
    expect(svg).toHaveAttribute('width', '8');
    expect(svg.querySelector('path')).toHaveAttribute('d', 'M1 2.5h6L4 6z');
  });

  it('takes a className for placement', () => {
    expect(svgOf(<Caret className="ml-1" />)).toHaveClass('wf-caret', 'ml-1');
  });
});
