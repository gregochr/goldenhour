import { describe, it, expect } from 'vitest';
import { buildBottomLeftChromeProps } from '../components/map/mapBottomLeftProps.js';
import { buildPlaceCardProps } from '../components/map/mapCardProps.js';

const night = { showViewlineUpsell: true, setViewlineUpsellDismissed: () => {} };

/** Whether each place that draws the viewline door is told to draw it. */
function shown(nightFacts) {
  const args = {
    night, nightFacts, isMobile: true, selectedLoc: null, ratings: {}, reach: {}, camera: {}, selectionActions: {},
    seasChips: {}, marks: {}, heat: {}, field: { stoodPoints: [] },
  };
  return [
    buildBottomLeftChromeProps(args).viewlineUpsell.show,
    buildPlaceCardProps(args).viewlineUpsell.show,
  ];
}

describe('the viewline door beside the Night view\'s aurora door', () => {
  it('is withheld while the Night door is drawn, and kept on every other night', () => {
    expect(shown({ auroraEventOnScreen: true })).toEqual([false, false]);
    expect(shown({ auroraEventOnScreen: false })).toEqual([true, true]);
  });
});
