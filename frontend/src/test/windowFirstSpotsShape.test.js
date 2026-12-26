import { describe, it, expect } from 'vitest';
import { buildWindowSpots } from '../utils/windowFirstSpots.js';

/**
 * The whole shape of a spot: every key, in order, with its value — and which keys are ABSENT.
 * Single rules are pinned in {@code windowFirstSpots.test.js}.
 */

const summary = (slots, tideFacts) => ({
  regions: [{ regionName: 'Lakes', slots }],
  window: tideFacts ? { tideFacts } : undefined,
});

const FULL_SLOT = {
  locationId: 1,
  locationName: 'Buttermere',
  claudeRating: 4,
  neighbourOutlier: true,
  sky: 'CLEAR',
  solarEventTime: '2026-08-05T19:30:00',
};

const REACH = new Map([[1, {
  driveMinutes: 90, distanceMiles: 41, driveStatus: 'MEASURED', driveTo: 'Glenridding',
}]]);

const FACTS = [{
  locationId: 1, tideState: 'HIGH', tideAligned: false, tideAlignmentQuality: 'GOOD',
}];

/** A spot's last keys when the reader has no reach entry and the window serves no tide fact for it. */
const NO_REACH_NO_TIDE = {
  driveMinutes: null,
  distanceMiles: null,
  driveStatus: null,
  far: false,
  tideState: null,
  tideAligned: null,
  tideGood: null,
  tideQuality: null,
};

function expectExactly(actual, expected) {
  expect(actual).toStrictEqual(expected);
  expect(Object.keys(actual)).toEqual(Object.keys(expected));
}

describe('buildWindowSpots — the whole spot', () => {
  it('copies every slot, reach and tide field', () => {
    const [spot] = buildWindowSpots(summary([FULL_SLOT], FACTS), REACH, 60);

    expectExactly(spot, {
      key: '1',
      locationId: 1,
      locationName: 'Buttermere',
      regionName: 'Lakes',
      solarEventTime: '2026-08-05T19:30:00',
      rating: 4,
      neighbourOutlier: true,
      sky: 'CLEAR',
      driveMinutes: 90,
      distanceMiles: 41,
      driveStatus: 'MEASURED',
      driveTo: 'Glenridding',
      far: true,
      tideState: 'HIGH',
      tideAligned: false,
      tideGood: false,
      tideQuality: 'GOOD',
    });
  });

  it('omits neighbourOutlier, gated and driveTo, and answers null for the rest, on a bare slot', () => {
    const [spot] = buildWindowSpots({ regions: [{ slots: [{ locationName: 'Bare' }] }] }, null);

    expectExactly(spot, {
      key: 'Bare',
      locationId: null,
      locationName: 'Bare',
      regionName: null,
      solarEventTime: null,
      rating: null,
      sky: null,
      ...NO_REACH_NO_TIDE,
    });
  });

  it('gives a gated place no star and no outlier mark', () => {
    const [spot] = buildWindowSpots(summary([FULL_SLOT]), null, null, new Set([2]));

    expectExactly(spot, {
      key: '1',
      locationId: 1,
      locationName: 'Buttermere',
      regionName: 'Lakes',
      solarEventTime: '2026-08-05T19:30:00',
      rating: null,
      gated: true,
      sky: 'CLEAR',
      ...NO_REACH_NO_TIDE,
    });
  });

  it('answers null, not false, for the tide fit of an inland fact', () => {
    const [spot] = buildWindowSpots(summary([FULL_SLOT], [{ locationId: 1, tideAligned: false }]), null);

    expect(spot.tideAligned).toBeNull();
  });
});
