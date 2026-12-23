/**
 * The place card's "outside your sub-regions" block: why there are no ratings, naming the sub-region and region when
 * they are served, and no sentence about ratings on a wildlife hide, which is never rated anywhere.
 */
import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import PlaceOutside from '../components/map/place/PlaceOutside.jsx';

const text = () => screen.getByTestId('map-callout-outside-text').textContent;

describe('PlaceOutside', () => {
  it('names the sub-region and the region when both are served', () => {
    render(<PlaceOutside location={{ name: 'Bamburgh', regionName: 'Northumberland', subRegionName: 'North coast' }} hide={false} />);
    expect(text()).toContain('North coast isn');
    expect(text()).toContain('forecast for Northumberland still show');
  });

  it('falls back to the place and the light times when neither is served', () => {
    render(<PlaceOutside location={{ name: 'Bamburgh' }} hide={false} />);
    expect(text()).toContain('Bamburgh isn');
    expect(text()).toContain('Light times still show.');
  });

  it('drops the sentence on a wildlife hide', () => {
    render(<PlaceOutside location={{ name: 'Gosforth' }} hide />);
    expect(screen.getByTestId('map-callout-outside')).toBeInTheDocument();
    expect(screen.queryByTestId('map-callout-outside-text')).toBeNull();
  });
});
