/**
 * The banner's facts when the sighting's optional fields are empty or half there. What breaks if these fail: a lone
 * source is printed as an observer, or an empty field leaves a stray divider, "Look , low" or a zero-site line.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import NlcSightingBanner from '../components/NlcSightingBanner.jsx';
import { useNlcSighting } from '../hooks/useNlcSighting.js';

vi.mock('../hooks/useNlcSighting.js', () => ({ useNlcSighting: vi.fn() }));

/** Draws an active sighting with the given fields and returns the banner. */
function draw(fields) {
  useNlcSighting.mockReturnValue({ sighting: { active: true, description: 'NLC', ...fields } });
  render(<NlcSightingBanner eligible />);
  return screen.getByTestId('nlc-sighting-banner');
}

describe('NlcSightingBanner empty facts', () => {
  it.each([
    ['a source with no observer', { source: 'NLCNET' }],
    ['every field an empty string', {
      observerLocation: '', source: '', lookDirection: '', hexColour: '',
    }],
    ['every field null', {
      observerLocation: null, source: null, lookDirection: null, hexColour: null, darkSkyLocationCount: null,
    }],
  ])('%s draws only the clear-skies fact', (_name, fields) => {
    const banner = draw(fields);
    expect(banner.querySelector('.nlc-meta').textContent).toBe('Clear skies tonight');
    expect(banner.style.getPropertyValue('--nlc-accent')).toBe('var(--color-astro)');
    expect(screen.queryByTestId('nlc-sighting-darksky')).toBeNull();
  });
});
