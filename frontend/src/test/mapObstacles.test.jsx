/**
 * The map's surfaces declare themselves to the label placer with `data-map-obstacle` (`utils/mapLabelPlacement.js`).
 * These render the real components that had no suite of their own for it: losing the attribute means labels are
 * drawn under the surface, which no other test would see. The rest are pinned in their own suites.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import MapEmptyPills from '../components/map/MapEmptyPills.jsx';
import MapScoredToast from '../components/map/MapScoredToast.jsx';
import MapTopicChips from '../components/map/MapTopicChips.jsx';
import ViewlineUpsellChip from '../components/map/ViewlineUpsellChip.jsx';

const declares = (testid, value) => expect(screen.getByTestId(testid)).toHaveAttribute('data-map-obstacle', value);

describe('map obstacles declare themselves', () => {
  it.each([
    ['wf-map-no-forecast', { noForecastLineShown: true }],
    ['wf-map-no-places', { heatOffered: false, placesCount: 3 }],
  ])('the empty state %s', (testid, props) => {
    render(<MapEmptyPills heatOffered {...props} />);
    declares(testid, 'box');
  });

  it('the scored toast, as the toast while it shows', () => {
    render(
      <MapScoredToast
        isMobile={false}
        briefingScores={new Map([['loc|2026-12-05|SUNRISE|x', { score: 4 }]])}
        date="2026-12-05"
        eventType="SUNRISE"
        isAuroraMode={false}
        isAstroMode={false}
        solarWindowOnScreen={() => true}
      />,
    );
    declares('photocast-scored-legend', 'toast');
  });

  it('the phone topic column, and not the chips laid out as a row', () => {
    const chips = [{ type: 'MIST', label: 'Mist' }];
    const { rerender } = render(<MapTopicChips chips={chips} onToggle={vi.fn()} layout="column" />);
    declares('wf-topics-column', 'box');
    rerender(<MapTopicChips chips={chips} onToggle={vi.fn()} />);
    expect(screen.getByTestId('wf-topics')).not.toHaveAttribute('data-map-obstacle');
  });

  it('the LITE viewline chip and its open popover', () => {
    render(<ViewlineUpsellChip onDismiss={vi.fn()} mapPaneRef={{ current: null }} />);
    declares('viewline-upsell-chip', 'box');
    fireEvent.click(screen.getByTestId('viewline-upsell-trigger'));
    declares('viewline-upsell-popover', 'box');
  });
});
