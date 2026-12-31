import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import MapBottomLeftChrome from '../components/map/MapBottomLeftChrome.jsx';
import { RAMPS } from '../utils/scoreRamp.js';

vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);
vi.mock('../hooks/useTheme.js', () => ({ useTheme: () => 'light' }));

/** A gradient as jsdom reads it back off a style. */
function painted(value) {
  const probe = document.createElement('div');
  probe.style.background = value;
  return probe.style.background;
}

describe('the legend popover over a night map in the light theme', () => {
  it.each([
    ['the dark ramp on a night', true, RAMPS.dark],
    ['the page\'s own ramp otherwise', false, RAMPS.light],
  ])('paints %s', (_case, nightSurface, ramp) => {
    const legend = {
      open: true, onOpenChange: () => {}, handoverFraction: 0, ringsEnabled: false, onToggleRings: () => {},
      hasHome: false, reachMeasured: false, groundKey: true, ruledOutPainted: false, seasKey: false, nightSurface,
      eventType: 'ASTRO', countsProps: null,
    };
    render(
      <MapBottomLeftChrome
        isMobile={false}
        chromeBlRef={{ current: null }}
        mapPaneRef={{ current: null }}
        heatOffered
        legend={legend}
        topicSky={[]}
        viewlineUpsell={{ show: false, onDismiss: () => {} }}
      />,
    );
    expect(screen.getByTestId('wf-legend-ramp').style.background).toBe(painted(ramp.gradientCss));
  });
});
