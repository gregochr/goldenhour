/**
 * Values `MapView` passes to the builders of `utils/mapScopeCounts.js` and `utils/mapBarProps.js`
 * (mapview-split-plan.md M3). A name left out of one of those calls is a silent `undefined`, and no other suite went
 * red for these.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { mapViewState } from './mapViewMocks.jsx';
import { installGlanceHooks } from './mapViewGlanceHarness.jsx';
import { TODAY } from './mapViewGlanceFixtures.js';

const { renderMap } = installGlanceHooks();

const DOOR = {
  source: 'plan', nonce: 1, date: TODAY, eventType: 'SUNSET', region: null, minRating: null, limitMinutes: null,
  locationName: null, focusNames: ['Tynemouth'],
};
const press = (testId) => fireEvent.click(screen.getByTestId(testId));

describe('the filters popover', () => {
  it('counts the places a door left shown', async () => {
    await renderMap({ planHandoff: DOOR });
    press('wf-filters-chip');
    expect(document.querySelector('.wf-filters-foot span')).toHaveTextContent('1 of 3 shown');
  });

  describe('on a phone', () => {
    beforeEach(() => { mapViewState.isMobile = true; });

    const openPhoneFilters = async () => {
      await renderMap({ planHandoff: DOOR });
      press('wf-map-peek-btn-lay');
      press('wf-map-peek-lay-filters');
    };

    it('opens with its toggles', async () => {
      await openPhoneFilters();
      expect(screen.getByTestId('dark-sky-filter-toggle')).toBeInTheDocument();
    });

    it('carries no door lens row', async () => {
      await openPhoneFilters();
      expect(screen.queryByTestId('wf-filters-door-lens-text')).not.toBeInTheDocument();
    });
  });
});

describe('the window pill on a phone', () => {
  beforeEach(() => { mapViewState.isMobile = true; });

  it('says the Windows section is closed before the press', async () => {
    await renderMap();
    expect(screen.getByTestId('wf-win-pill')).toHaveAttribute('aria-expanded', 'false');
  });

  it('says the Windows section is open after the press', async () => {
    await renderMap();
    press('wf-win-pill');
    expect(screen.getByTestId('wf-win-pill')).toHaveAttribute('aria-expanded', 'true');
  });
});
