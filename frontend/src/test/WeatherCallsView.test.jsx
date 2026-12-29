import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import WeatherCallsView from '../components/runs/weather/WeatherCallsView.jsx';
import { noCountDay, weatherDay, weatherResponse } from './runsWeatherFixtures.js';

function draw(weather = {}, props = {}) {
  const refresh = vi.fn();
  const onRangeChange = vi.fn();
  render(
    <WeatherCallsView
      weather={{ data: weatherResponse(), loading: false, error: null, refresh, ...weather }}
      range={30}
      onRangeChange={onRangeChange}
      {...props}
    />,
  );
  return { refresh, onRangeChange };
}

const value = (id) => screen.getByTestId(`runs-weather-${id}-value`);
const sub = (id) => screen.getByTestId(`runs-weather-${id}-sub`);
const openDaily = () => fireEvent.click(screen.getByTestId('runs-weather-daily-toggle'));

describe('WeatherCallsView states', () => {
  it('shows a skeleton while loading', () => {
    draw({ data: null, loading: true });
    expect(screen.getByTestId('runs-weather-loading')).toBeInTheDocument();
    expect(screen.queryByTestId('runs-weather-stats')).toBeNull();
  });

  it('shows the error with a Retry', () => {
    const { refresh } = draw({ data: null, error: 'Server down' });
    expect(screen.getByRole('alert')).toHaveTextContent('Server down');
    fireEvent.click(screen.getByTestId('runs-weather-error-retry'));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('keeps the answer and says so when a refresh fails', () => {
    draw({ error: 'Timed out' });
    expect(screen.getByTestId('runs-weather-stale')).toHaveTextContent('Could not refresh (Timed out)');
    expect(value('used')).toHaveTextContent('3,120');
  });

  it('says nothing has been counted, and draws no chart or job table', () => {
    draw({
      data: weatherResponse({
        usedToday: 0, expectedByMidnight: null, busiestDay: null, typicalDay: null,
        daily: [noCountDay('2026-12-28'), noCountDay('2026-12-29', { partial: true })],
      }),
    });
    expect(screen.getByTestId('runs-weather-empty')).toHaveTextContent('No calls have been counted in the last 30 days.');
    expect(screen.queryByTestId('runs-weather-chart-card')).toBeNull();
    expect(screen.queryByTestId('runs-weather-jobs')).toBeNull();
    expect(value('used')).toHaveTextContent('0');
  });

  it('with too little history, shows dashes and says why', () => {
    draw({
      data: weatherResponse({
        expectedByMidnight: null, busiestDay: null, typicalDay: null,
        jobs: [{ source: 'overnight', label: 'Overnight cycle', callsPerDay: null, share: null }],
      }),
    });
    expect(value('expected')).toHaveTextContent('—');
    expect(sub('expected')).toHaveTextContent('Needs 3 full days of history');
    expect(value('busiest')).toHaveTextContent('—');
    expect(sub('typical')).toHaveTextContent('no full day yet');
    expect(screen.getByTestId('runs-weather-jobs-empty')).toBeInTheDocument();
  });

  it('words the served figures', () => {
    draw();
    expect(value('used')).toHaveTextContent('3,120');
    expect(sub('used')).toHaveTextContent('of 10,000 a day');
    expect(value('expected')).toHaveTextContent('9,400');
    expect(sub('expected')).toHaveTextContent('used so far, plus the usual rest');
    expect(value('busiest')).toHaveTextContent('10,080');
    expect(sub('busiest')).toHaveTextContent('19 Dec');
    expect(value('typical')).toHaveTextContent('9,353');
    expect(value('reached')).toHaveTextContent('Not reached');
    expect(screen.getByTestId('runs-weather-estimate'))
      .toHaveTextContent('Our estimate. The day resets at midnight GMT (1am in British Summer Time).');
    expect(screen.queryByTestId('runs-weather-over')).toBeNull();
  });

  it('flags an expected figure above the limit in words', () => {
    draw({ data: weatherResponse({ expectedByMidnight: 10350 }) });
    expect(sub('expected')).toHaveTextContent('above the limit of 10,000');
  });

  it('says today is above the limit with no refusal', () => {
    draw({ data: weatherResponse({ usedToday: 10080 }) });
    expect(screen.getByTestId('runs-weather-over'))
      .toHaveTextContent('above 10,000, but Open-Meteo has not refused a call');
  });

  it('gives the time of a refusal, and drops the no-refusal line', () => {
    draw({ data: weatherResponse({ usedToday: 10080, limitReachedAt: '2026-12-29T21:07:00Z' }) });
    expect(value('reached')).toHaveTextContent('21:07');
    expect(sub('reached')).toHaveTextContent('UK time');
    expect(screen.queryByTestId('runs-weather-over')).toBeNull();
  });
});

describe('WeatherCallsView chart and tables', () => {
  it('draws a gap for a day with no count and fades part days', () => {
    draw();
    expect(screen.queryByTestId('runs-weather-bar-2026-12-27')).toBeNull();
    expect(screen.getByTestId('runs-weather-bar-2026-12-28')).toBeInTheDocument();
    expect(screen.getByTestId('runs-weather-partial-2026-12-29')).toBeInTheDocument();
    expect(screen.getByTestId('runs-weather-partial-2026-12-26')).toBeInTheDocument();
    expect(screen.queryByTestId('runs-weather-partial-2026-12-28')).toBeNull();
  });

  it('draws only the groups that made calls, and names the limit off the plot', () => {
    draw();
    const today = screen.getByTestId('runs-weather-bar-2026-12-29');
    expect([...today.querySelectorAll('[data-group]')].map((r) => r.dataset.group))
      .toEqual(['overnight', 'night_snow_wildlife', 'other']);
    expect(screen.getByTestId('runs-weather-legend')).toHaveTextContent('Daily limit 10,000');
    expect(screen.getByTestId('runs-weather-svg')).not.toHaveTextContent('Limit 10,000');
    expect(screen.getByRole('img', { name: /line at the daily limit of 10,000/ })).toBeInTheDocument();
  });

  it('marks a refused day with a shape as well as colour', () => {
    draw({
      data: weatherResponse({
        daily: [weatherDay('2026-12-28', { limitReachedAt: '2026-12-28T21:00:00Z' }), weatherDay('2026-12-29')],
      }),
    });
    expect(screen.getByTestId('runs-weather-refused-2026-12-28')).toBeInTheDocument();
    expect(screen.queryByTestId('runs-weather-refused-2026-12-29')).toBeNull();
  });

  it('has no clickable bars', () => {
    draw();
    expect(within(screen.getByTestId('runs-weather-svg')).queryByRole('button')).toBeNull();
  });

  it('lists every day under a disclosure, newest first, never showing zero for no count', () => {
    draw();
    const toggle = screen.getByTestId('runs-weather-daily-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('runs-weather-daily')).toBeNull();
    openDaily();
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const rows = [...screen.getByTestId('runs-weather-daily').querySelectorAll('tbody tr')];
    expect(rows.map((r) => r.dataset.testid)).toEqual([
      'runs-weather-day-2026-12-29', 'runs-weather-day-2026-12-28',
      'runs-weather-day-2026-12-27', 'runs-weather-day-2026-12-26',
    ]);
    expect(rows[0]).toHaveTextContent('today, part day');
    expect(rows[1]).toHaveTextContent('8,510');
    expect(rows[1]).toHaveTextContent('Night, snow and wildlife 660');
    expect(rows[2]).toHaveTextContent('No count');
    expect(rows[2]).not.toHaveTextContent('0 ');
    expect(rows[3]).toHaveTextContent('first day counted');
  });

  it('lists the jobs in the served order with calls a day and share', () => {
    draw();
    const table = screen.getByRole('table', { name: 'Weather calls by job' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((r) => r.textContent)).toEqual([
      'Overnight cycle2,85031%', 'Wildlife comfort30under 1%', 'Admin runs00%',
    ]);
  });

  it('picks a range', () => {
    const { onRangeChange } = draw();
    expect(screen.getByTestId('runs-weather-range-30')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByTestId('runs-weather-range-60'));
    expect(onRangeChange).toHaveBeenCalledWith(60);
  });
});
