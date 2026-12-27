import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import SkySymbol from '../components/shared/SkySymbol.jsx';
import { SKY_ORDER } from '../utils/skyCondition.js';

/**
 * The sky symbol (docs/engineering/sky-symbols-plan.md, SK2). What breaks if these fail: a served sky with no drawing,
 * a symbol read aloud twice (or not at all), or a stale/unknown value drawing a broken box.
 */

describe('SkySymbol', () => {
  it.each(SKY_ORDER)('draws one inline svg for %s, with shapes and no shared id or <use>', (sky) => {
    const { container } = render(<SkySymbol sky={sky} />);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg).toHaveAttribute('data-sky', sky);
    expect(svg.querySelectorAll('path, circle').length).toBeGreaterThan(0);
    expect(container.querySelector('use')).toBeNull();
    expect(container.querySelector('symbol')).toBeNull();
    expect(container.querySelector('[id]')).toBeNull();
  });

  it('renders nothing for a null, missing or unknown sky', () => {
    [null, undefined, '', 'SUNNY', 'toString', 'constructor'].forEach((sky) => {
      const { container, unmount } = render(<SkySymbol sky={sky} />);
      expect(container).toBeEmptyDOMElement();
      unmount();
    });
  });

  it('with a label is an image with that name', () => {
    render(<SkySymbol sky="CLEAR" label="Clear" />);
    const svg = screen.getByRole('img', { name: 'Clear' });
    expect(svg).not.toHaveAttribute('aria-hidden');
  });

  it('without a label is aria-hidden and not an image (the caller prints the word)', () => {
    const { container } = render(<SkySymbol sky="RAIN" />);
    const svg = container.querySelector('svg');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).not.toHaveAttribute('role');
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('an empty label is no label', () => {
    const { container } = render(<SkySymbol sky="RAIN" label="" />);
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('takes a size and an extra class', () => {
    const { container } = render(<SkySymbol sky="CLOUDY" size={32} className="x" />);
    const svg = container.querySelector('svg');
    expect(svg).toHaveAttribute('width', '32');
    expect(svg).toHaveAttribute('height', '32');
    expect(svg).toHaveClass('sky-symbol', 'x');
  });

  it('draws a moon for CLEAR and MOSTLY_CLEAR at night, and a daytime sun otherwise', () => {
    const day = render(<SkySymbol sky="CLEAR" />);
    expect(day.container.querySelector('.sky-fill-sun')).not.toBeNull();
    expect(day.container.querySelector('.sky-fill-moon')).toBeNull();
    day.unmount();
    const clear = render(<SkySymbol sky="CLEAR" night />);
    expect(clear.container.querySelector('.sky-fill-moon')).not.toBeNull();
    expect(clear.container.querySelector('.sky-fill-sun')).toBeNull();
    clear.unmount();
    const mostly = render(<SkySymbol sky="MOSTLY_CLEAR" night />);
    expect(mostly.container.querySelector('.sky-fill-moon')).not.toBeNull();
    expect(mostly.container.querySelector('.sky-fill-cloud')).not.toBeNull();
    mostly.unmount();
    // Other skies have no moon variant: night does not change them.
    const rain = render(<SkySymbol sky="RAIN" night />);
    expect(rain.container.querySelector('.sky-fill-moon')).toBeNull();
    expect(rain.container.querySelector('.sky-stroke-rain')).not.toBeNull();
  });
});
