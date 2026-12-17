import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import FamilyTile, { FAMILIES, WARNING_FAMILY } from '../components/shared/FamilyTile.jsx';
import { WARNING_LEVELS } from '../utils/warnings.js';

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

  it('maps every served family, the warning included, to a tile that is not the fallback', () => {
    for (const family of [...FAMILIES, WARNING_FAMILY]) {
      const { unmount } = render(<FamilyTile family={family} />);
      expect(screen.getByTestId('coming-up-tile')).toHaveAttribute('data-family', family);
      unmount();
    }
  });

  it.each(['RED', 'AMBER', 'YELLOW'])('fills a %s warning in its official level colour and ink, with no triangle', (level) => {
    const { container } = render(<FamilyTile family={WARNING_FAMILY} level={level} />);
    const tile = screen.getByTestId('coming-up-tile');
    expect(tile).toHaveClass('wf-cu-tile-warning');
    expect(tile.style.getPropertyValue('--wf-tile-bg')).toBe(WARNING_LEVELS[level].hex);
    expect(tile.style.getPropertyValue('--wf-tile-ink')).toBe(WARNING_LEVELS[level].ink);
    expect(container.querySelector('svg circle')).not.toBeNull();
    expect(container.querySelector('svg polygon')).toBeNull();
  });

  it.each(['RED', 'AMBER', 'YELLOW'])('keeps the %s tile ink at 3:1 or better against its fill', (level) => {
    const lum = (hex) => {
      const [r, g, b] = [1, 3, 5].map((i) => {
        const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [a, b] = [lum(WARNING_LEVELS[level].hex), lum(WARNING_LEVELS[level].ink)].sort((x, y) => y - x);
    expect((a + 0.05) / (b + 0.05)).toBeGreaterThanOrEqual(3);
  });

  it('draws an unknown warning level in the neutral chip colours', () => {
    render(<FamilyTile family={WARNING_FAMILY} level="PURPLE" />);
    const tile = screen.getByTestId('coming-up-tile');
    expect(tile.style.getPropertyValue('--wf-tile-bg')).toBe('');
    expect(tile).toHaveAttribute('data-family', 'warning');
  });
});
