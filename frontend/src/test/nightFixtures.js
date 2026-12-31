import { act, fireEvent, screen } from '@testing-library/react';

/** Served nights for tests, in the shape of GET /api/nights (night-nav-plan.md Contract 1). */
export function darkSkyBlock({ scored = true, rating = 3, verdict = 'MAYBE', name = 'Kielder' } = {}) {
  return {
    scored, verdict: scored ? verdict : null, best: scored ? { locationId: 1, name, rating } : null, byTier: {}, order: scored ? [1] : [],
  };
}

export function auroraBlock({ rating = 4, verdict = 'WORTH_IT' } = {}) {
  return {
    scored: true, cloudAssumed: false, verdict, best: { locationId: 2, name: 'Dunstanburgh', rating }, byTier: {}, order: [2],
  };
}

export function night(date, { aurora = null, nightEvent, darkSky = darkSkyBlock() } = {}) {
  const event = nightEvent === undefined && aurora ? { kind: 'AURORA', label: 'Aurora', topicId: `AURORA:${date}` } : nightEvent;
  return {
    date, nightStart: `${date}T18:00:00`, nightEnd: null, nightEvent: event ?? null, darkSky, aurora,
  };
}

/** The `nights` prop of the map once the fetch has answered. */
export function readyNights(nights, { currentNightEndsAt = null, stamp = 's1', retry = () => {} } = {}) {
  return {
    status: 'ready', data: { nights, currentNightEndsAt }, stamp, retry,
  };
}

/** The `nights` prop before the fetch has answered. */
export const NIGHTS_PENDING = Object.freeze({
  status: 'loading', data: null, stamp: '', retry: () => {},
});

/** Presses the Sun / Night switch of the map on screen. */
export async function switchSequence(mode) {
  const option = screen.getAllByTestId('sun-night-option').find((b) => b.dataset.option === mode);
  await act(async () => { fireEvent.click(option); });
}
