import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import FamilyTile, { FAMILIES } from '../components/shared/FamilyTile.jsx';

describe('FamilyTile (Fell F5h, D12)', () => {
  it('serves exactly the seven families', () => {
    expect(FAMILIES).toEqual(['coastal', 'aurora', 'air', 'night-sky', 'sun-moon', 'dust', 'eclipse']);
  });

  it.each(FAMILIES)('draws one icon for %s, decorative and tagged with the family', (family) => {
    render(<FamilyTile family={family} />);
    const tile = screen.getByTestId('coming-up-tile');
    expect(tile).toHaveAttribute('data-family', family);
    expect(tile).toHaveAttribute('aria-hidden', 'true');
    expect(tile.querySelector('svg')).not.toBeNull();
    expect(tile).toHaveClass('wf-cu-tile', 'wf-cu-tile-sm');
  });

  it('gives each family its own icon', () => {
    const drawn = FAMILIES.map((family) => {
      const { container, unmount } = render(<FamilyTile family={family} />);
      const html = container.querySelector('svg').innerHTML;
      unmount();
      return html;
    });
    expect(new Set(drawn).size).toBe(FAMILIES.length);
  });

  it('falls back to a calendar mark and an "other" tag for an unknown or missing family', () => {
    for (const family of ['plasma', undefined]) {
      const { container, unmount } = render(<FamilyTile family={family} />);
      expect(screen.getByTestId('coming-up-tile')).toHaveAttribute('data-family', 'other');
      expect(container.querySelector('svg rect')).not.toBeNull();
      unmount();
    }
  });

  it('draws the large detail size on request', () => {
    render(<FamilyTile family="coastal" size="lg" />);
    expect(screen.getByTestId('coming-up-tile')).toHaveClass('wf-cu-tile-lg');
  });
});
