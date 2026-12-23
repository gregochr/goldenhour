import { describe, it, expect } from 'vitest';
import { buildUnscoredStates, buildHidesOnlyStates } from '../utils/mapEmptyStates.js';
import { NIGHT_RETRY_LINE } from '../utils/mapCallout.js';
import { EVENT_KIND, HIGH_WATER } from '../utils/mapEvents.js';
import { STOOD_DOWN_UNSCORED_LINE, STOOD_DOWN_SOME_UNRATED_LINE } from '../utils/mapViewConstants.js';

const unscored = (over = {}) => buildUnscoredStates({
  shaped: false,
  heat: null,
  windowUnscored: true,
  fillerHasRatings: false,
  eventType: 'SUNSET',
  isAstroMode: false,
  activeMapEvent: { kind: EVENT_KIND.SOLAR },
  ratingRetrying: false,
  standGround: {},
  ...over,
});
const weather = [{ key: 'a', reason: 'HIGH_CLOUD' }];

describe('buildUnscoredStates', () => {
  it('says an unscored window is not scored yet', () => {
    expect(unscored()).toMatchObject({ unscoredLineShown: true, unscoredLineText: 'This event is not scored yet' });
  });

  it('stays quiet on a scored window', () => {
    expect(unscored({ windowUnscored: false }).unscoredLineShown).toBe(false);
  });

  it('stays quiet on a filler row that holds ratings', () => {
    expect(unscored({ fillerHasRatings: true }).unscoredLineShown).toBe(false);
  });

  it('stays quiet on the High water row', () => {
    expect(unscored({ eventType: HIGH_WATER }).unscoredLineShown).toBe(false);
  });

  it('stays quiet for a shaped reader with no picks', () => {
    const states = unscored({ shaped: true, heat: { allowedCount: 0 } });
    expect(states).toMatchObject({ noPicks: true, unscoredLineShown: false });
  });

  it('speaks in astro mode with no event row', () => {
    expect(unscored({ isAstroMode: true, activeMapEvent: null }).unscoredLineShown).toBe(true);
  });

  it('stays quiet with no event row outside astro mode', () => {
    expect(unscored({ activeMapEvent: null }).unscoredLineShown).toBe(false);
  });

  it('says a failed night request is being retried', () => {
    expect(unscored({ ratingRetrying: true }).unscoredLineText).toBe(NIGHT_RETRY_LINE);
  });

  it('says every place stood down when none is unrated', () => {
    const standGround = { entry: { stood: weather } };
    expect(unscored({ standGround }).unscoredLineText).toBe(STOOD_DOWN_UNSCORED_LINE);
  });

  it('says some places stood down when others are unrated', () => {
    const standGround = { entry: { stood: weather, unrated: ['b'] } };
    expect(unscored({ standGround }).unscoredLineText).toBe(STOOD_DOWN_SOME_UNRATED_LINE);
  });

  it('keeps the plain wording for a tide-only stand-down', () => {
    const standGround = { entry: { stood: [{ key: 'a', reason: 'TIDE_MISALIGNED' }] } };
    expect(unscored({ standGround }).unscoredLineText).toBe('This event is not scored yet');
  });

  it('says there is no forecast when there is no row', () => {
    expect(unscored({ activeMapEvent: null }).noForecastLineShown).toBe(true);
  });

  it('says one thing only in astro mode with no row', () => {
    expect(unscored({ isAstroMode: true, activeMapEvent: null }).noForecastLineShown).toBe(false);
  });

  it('keeps the no-forecast line off a window with a row', () => {
    expect(unscored({ windowUnscored: false }).noForecastLineShown).toBe(false);
  });
});

describe('buildHidesOnlyStates', () => {
  const place = (locationType, hourly = []) => ({
    locationType, forecastsByDate: new Map([['2026-01-15', { hourly }]]),
  });
  const hide = place(['WILDLIFE'], [{}]);
  const hides = (over = {}) => buildHidesOnlyStates({
    mapEvents: [], selectedLoc: hide, locations: [hide], ...over,
  });

  it('gives a selected hide its day card when there is no solar row', () => {
    expect(hides()).toEqual({ noSolarEvent: true, hideDayCard: true, hidesOnlyForecast: true });
  });

  it('gives no day card once a solar row exists', () => {
    const states = hides({ mapEvents: [{ kind: EVENT_KIND.SOLAR }] });
    expect(states).toEqual({ noSolarEvent: false, hideDayCard: false, hidesOnlyForecast: false });
  });

  it('keeps the day card beside a night row', () => {
    expect(hides({ mapEvents: [{ kind: EVENT_KIND.AURORA }] }).hideDayCard).toBe(true);
  });

  it('gives a sky place no day card', () => {
    expect(hides({ selectedLoc: place(['LANDSCAPE']) }).hideDayCard).toBe(false);
  });

  it('gives no day card with nothing selected', () => {
    expect(hides({ selectedLoc: null }).hideDayCard).toBe(false);
  });

  it('needs hourly rows before it speaks for the hides', () => {
    expect(hides({ locations: [place(['WILDLIFE'])] }).hidesOnlyForecast).toBe(false);
  });

  it('speaks for one hide among other places', () => {
    expect(hides({ locations: [place(['LANDSCAPE']), hide] }).hidesOnlyForecast).toBe(true);
  });

  it('does not speak for a sky place with hourly rows', () => {
    expect(hides({ locations: [place(['LANDSCAPE'], [{}])] }).hidesOnlyForecast).toBe(false);
  });
});
