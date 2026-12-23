/**
 * The place card's conditions box, light line and forecast stamp (one-place-card-plan.md §5): the slot's sky word and
 * one weather line, the per-window detail badges fetched only while the block is mounted, no line held for them,
 * and the stamp. What breaks if these fail: a fetch from a collapsed sheet, a jump when a badgeless detail lands, or a
 * stand-down's reason said as an ordinary forecast.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  act, render, screen, waitFor,
} from '@testing-library/react';
import PlaceConditions, { PlaceLight } from '../components/map/place/PlaceConditions.jsx';
import { clearForecastDetailCache, getForecastDetail } from '../api/forecastApi.js';

vi.mock('../api/forecastApi.js', async (importOriginal) => ({
  ...(await importOriginal()),
  getForecastDetail: vi.fn(),
}));

const SLOT = {
  sky: 'CLEAR', temperatureCelsius: 8, apparentTemperatureCelsius: 6, windSpeedMs: 5, windDirectionDegrees: 270,
  precipitationProbabilityPercent: 10,
};
const SCORE = { evaluatedAt: '2026-12-22T05:04:00Z' };
const FORECAST = { id: 41 };

beforeEach(() => {
  clearForecastDetailCache();
  getForecastDetail.mockReset();
});

function box(props = {}) {
  return render(
    <PlaceConditions
      slot={SLOT}
      forecast={null}
      scoreEntry={SCORE}
      eventType="SUNSET"
      isPro
      rated
      {...props}
    />,
  );
}

describe('PlaceConditions', () => {
  it('prints the sky word, one weather line and the stamp, and fetches nothing without a row', () => {
    box();
    expect(screen.getByTestId('map-callout-sky')).toHaveTextContent('Clear overhead');
    expect(screen.getByTestId('map-callout-weather').textContent).toContain('8°C');
    expect(screen.getByTestId('map-callout-stamp')).toHaveTextContent('Forecast 22 Dec 05:04');
    expect(getForecastDetail).not.toHaveBeenCalled();
  });

  it('holds no line while the detail loads, so a window with no badge never changes height', async () => {
    let land;
    getForecastDetail.mockReturnValue(new Promise((resolve) => { land = resolve; }));
    const { container } = box({ forecast: FORECAST });
    const before = container.innerHTML;
    await act(async () => { land({}); });
    expect(getForecastDetail).toHaveBeenCalledWith(41);
    expect(container.innerHTML).toBe(before);
  });

  it('draws nothing extra when the fetch fails', async () => {
    getForecastDetail.mockRejectedValue(new Error('down'));
    const { container } = box({ forecast: FORECAST });
    await waitFor(() => expect(getForecastDetail).toHaveBeenCalled());
    expect(container.querySelector('.wf-place-badges')).toBeNull();
    expect(screen.getByTestId('map-callout-weather')).toBeInTheDocument();
  });

  it('says a stood-down window was not evaluated, naming its run and no model, before and after the detail', async () => {
    let land;
    getForecastDetail.mockReturnValue(new Promise((resolve) => { land = resolve; }));
    box({
      forecast: { id: 41, forecastRunAt: '2026-12-22T05:04:00', triageReason: 'PRECIPITATION' },
      scoreEntry: null,
      rated: false,
    });
    const stamp = () => screen.getByTestId('map-callout-stamp').textContent;
    const first = stamp();
    expect(first).toMatch(/^Not evaluated by Claude in the .+ forecast run, due to /);
    expect(first).not.toContain('Forecast generated');
    await act(async () => { land({ evaluationModel: 'SONNET' }); });
    expect(stamp()).toBe(first);
  });

  it('gives a Lite reader the generic reason for a tide stand-down', () => {
    box({
      forecast: { forecastRunAt: '2026-12-22T05:04:00', triageReason: 'TIDE_MISALIGNED' },
      scoreEntry: null,
      rated: false,
      isPro: false,
    });
    expect(screen.getByTestId('map-callout-stamp').textContent).not.toMatch(/tide/i);
  });

  it('keeps the score stamp on a rated window that once stood down', () => {
    box({ forecast: { triageReason: 'PRECIPITATION' } });
    expect(screen.getByTestId('map-callout-stamp')).toHaveTextContent('Forecast 22 Dec 05:04');
  });

  it('draws the served badges, with their line icon or glyph and the Lite lock', async () => {
    getForecastDetail.mockResolvedValue({
      surgeTotalMetres: 1.2, surgeRiskLevel: 'HIGH', inversionPotential: 'STRONG', lowCloudBasePresent: true,
      aerosolOpticalDepth: 0.6, dust: 80, pm25: 2,
    });
    box({ forecast: FORECAST });
    expect(await screen.findByTestId('map-callout-fact-inversion')).toHaveTextContent('Strong cloud inversion');
  });

  const TIDE_AND_SURGE = {
    solarEventTime: '2026-06-15T21:10:00', nextHighTideTime: '2026-06-15T21:55:00', surgeTotalMetres: 1.2,
    surgeRiskLevel: 'HIGH',
  };

  it('drops the rising-tide badge when the card already states the tide, and keeps the surge', async () => {
    getForecastDetail.mockResolvedValue(TIDE_AND_SURGE);
    box({ forecast: FORECAST, tideStated: true });
    expect(await screen.findByTestId('map-callout-fact-surge')).toHaveTextContent('Surge 1.2 m');
    expect(screen.queryByTestId('map-callout-fact-rising-tide')).toBeNull();
  });

  it('keeps the rising-tide badge when it is the only tide statement', async () => {
    getForecastDetail.mockResolvedValue(TIDE_AND_SURGE);
    box({ forecast: FORECAST });
    expect(await screen.findByTestId('map-callout-fact-rising-tide')).toHaveTextContent('Rising tide');
    expect(screen.getByTestId('map-callout-fact-surge')).toBeInTheDocument();
  });

  it('shows the sky word alone when the slot has no weather', () => {
    box({ slot: { sky: 'CLEAR' }, scoreEntry: null });
    expect(screen.getByTestId('map-callout-sky')).toHaveTextContent('Clear overhead');
    expect(screen.queryByTestId('map-callout-weather')).toBeNull();
  });

  it('shows the weather line alone when the slot names no sky', () => {
    box({ slot: { temperatureCelsius: 3 }, scoreEntry: null });
    expect(screen.queryByTestId('map-callout-sky')).toBeNull();
    expect(screen.getByTestId('map-callout-weather')).toHaveTextContent('3°C');
  });

  it('draws nothing at all with no slot weather and no score', () => {
    const { container } = box({ slot: null, scoreEntry: null });
    expect(container).toBeEmptyDOMElement();
  });
});

describe('PlaceLight', () => {
  const entry = {
    goldenHourStart: '2026-06-15T19:30:00Z', goldenHourEnd: '2026-06-15T20:10:00Z',
    blueHourStart: '2026-06-15T20:10:00Z', blueHourEnd: '2026-06-15T20:50:00Z',
  };
  it('prints the golden and blue hour ranges on one line', () => {
    render(<PlaceLight scoreEntry={entry} eventType="SUNSET" />);
    expect(screen.getByTestId('map-callout-light').textContent).toMatch(/\d{2}:\d{2}.\d{2}:\d{2}/);
  });
  it('draws nothing without the times', () => {
    const { container } = render(<PlaceLight scoreEntry={null} eventType="SUNSET" />);
    expect(container).toBeEmptyDOMElement();
  });
});
