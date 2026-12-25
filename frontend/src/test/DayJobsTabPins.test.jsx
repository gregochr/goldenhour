import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import DayJobsTab from '../components/scheduler/day/DayJobsTab.jsx';
import { ZOOM_STORAGE_KEY } from '../utils/schedulerDay.js';
import { dayData, dayFire, dayJob, dayRepeatingJob } from './schedulerDayFixtures.js';
import { NIGHTLY, catalogue, pollingJob, solarJob } from './schedulerFixtures.js';

vi.mock('../api/schedulerApi', () => ({ fetchSchedulerDay: vi.fn() }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));

import { fetchSchedulerDay } from '../api/schedulerApi';

// The Day tab on its own: what it tells the view (the day's word, how to reload) and where focus goes when the panel
// closes.

const FAILED = dayData({ jobs: [dayJob({ fires: [dayFire({ status: 'FAILED', summary: 'x' })] })] });

beforeEach(() => {
  vi.clearAllMocks();
  window.location.hash = '#manage/scheduler?view=day';
  window.localStorage.removeItem(ZOOM_STORAGE_KEY);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-03T12:00:00Z'));
  fetchSchedulerDay.mockResolvedValue(FAILED);
});

afterEach(() => {
  vi.useRealTimers();
});

const tab = (props) => <DayJobsTab jobs={[solarJob()]} onSelect={() => {}} {...props} />;
const loaded = () => screen.findByTestId('scheduler-day-picture');

describe('DayJobsTab: what it tells the view', () => {
  it('registers its reload on every render, clearing it first, and clears it on unmount', async () => {
    const registerReload = vi.fn();
    const view = render(tab({ registerReload }));
    await loaded();
    registerReload.mockClear();
    view.rerender(tab({ registerReload }));
    expect(registerReload.mock.calls.map((call) => typeof call[0])).toEqual(['object', 'function']);
    expect(registerReload.mock.calls[0][0]).toBeNull();
    registerReload.mockClear();
    view.unmount();
    expect(registerReload.mock.calls).toEqual([[null]]);
  });

  it('says the viewed day\'s word once for a word, not on every render', async () => {
    const onDayWord = vi.fn();
    const view = render(tab({ onDayWord }));
    await loaded();
    view.rerender(tab({ onDayWord }));
    expect(onDayWord.mock.calls).toEqual([['Today']]);
  });

  it('reports the day word before it registers the reload', async () => {
    const order = [];
    render(tab({ onDayWord: () => order.push('word'), registerReload: (reload) => order.push(reload ? 'reload' : 'null') }));
    await loaded();
    expect(order.slice(0, 2)).toEqual(['word', 'reload']);
  });
});

describe('DayJobsTab: the zoom and arrows', () => {
  it('remembers the zoom chosen', async () => {
    render(tab({}));
    await loaded();
    fireEvent.click(screen.getByRole('button', { name: /close-up/ }));
    expect(window.localStorage.getItem(ZOOM_STORAGE_KEY)).toBe('closeup');
    expect(screen.getByTestId('scheduler-day-picture')).toHaveAttribute('data-zoom', 'closeup');
  });

  it('says UK time, and the zone once when both ends agree', async () => {
    render(tab({}));
    await loaded();
    expect(screen.getByTestId('scheduler-day-zone')).toHaveTextContent('UK time (GMT)');
  });
});

describe('DayJobsTab: focus when the panel closes', () => {
  const open = async (view, props, testId = 'scheduler-look-open-0') => {
    const control = await screen.findByTestId(testId);
    fireEvent.click(control);
    view.rerender(tab({ ...props, selectedKey: NIGHTLY }));
    return control;
  };

  it('captures the opener before telling the view', async () => {
    const onSelect = vi.fn(() => { screen.getByTestId(`scheduler-row-${NIGHTLY}`).remove(); });
    const view = render(<>
      <h2 tabIndex={-1} data-testid="scheduler-heading">Scheduler</h2>
      {tab({ onSelect })}
    </>);
    await loaded();
    fireEvent.click(screen.getByTestId(`scheduler-fire-${NIGHTLY}-0`));
    const frame = (selectedKey) => (
      <>
        <h2 tabIndex={-1} data-testid="scheduler-heading">Scheduler</h2>
        {tab({ onSelect, selectedKey })}
      </>
    );
    view.rerender(frame(NIGHTLY));
    view.rerender(frame(null));
    expect(onSelect).toHaveBeenCalledWith(NIGHTLY);
    expect(screen.getByTestId('scheduler-heading')).toHaveFocus();
  });

  it('returns to the row label for a mark, which gives no control', async () => {
    const view = render(tab({}));
    await loaded();
    fireEvent.click(screen.getByTestId(`scheduler-fire-${NIGHTLY}-0`));
    view.rerender(tab({ selectedKey: NIGHTLY }));
    view.rerender(tab({}));
    expect(screen.getByTestId(`scheduler-row-${NIGHTLY}`)).toHaveFocus();
  });

  it('does not take focus when the panel was never opened from here', async () => {
    const view = render(tab({ selectedKey: NIGHTLY }));
    await loaded();
    view.rerender(tab({}));
    expect(document.body).toHaveFocus();
  });

  it('returns focus once: a later close with no new opener leaves focus alone', async () => {
    const view = render(tab({}));
    const control = await open(view, {});
    view.rerender(tab({}));
    expect(control).toHaveFocus();
    control.blur();
    view.rerender(tab({ selectedKey: NIGHTLY }));
    view.rerender(tab({}));
    await act(async () => {});
    await waitFor(() => expect(document.body).toHaveFocus());
  });
});

describe('DayJobsTab: what arrives late', () => {
  it('says UK time alone until the day arrives', () => {
    fetchSchedulerDay.mockReturnValue(new Promise(() => {}));
    render(tab({}));
    expect(screen.getByTestId('scheduler-day-zone').textContent).toBe('UK time');
  });

  it('redraws the repeating rows when the jobs list arrives after the day', async () => {
    fetchSchedulerDay.mockResolvedValue(dayData({ jobs: [dayJob(), dayRepeatingJob()] }));
    const view = render(tab({ jobs: [] }));
    await loaded();
    expect(screen.queryByTestId('scheduler-pound-aurora_polling')).not.toBeInTheDocument();
    view.rerender(tab({ jobs: [solarJob(), pollingJob({ catalogue: catalogue({ usesClaude: true }) })] }));
    expect(screen.getByTestId('scheduler-pound-aurora_polling')).toBeInTheDocument();
  });
});
