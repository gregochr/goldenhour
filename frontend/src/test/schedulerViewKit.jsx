import { render, screen, fireEvent } from '@testing-library/react';
import SchedulerView from '../components/SchedulerView.jsx';
import { fetchSchedulerJobs, fetchSchedulerSummary } from '../api/schedulerApi';
import { pollingJob, summaryFor, tideJob } from './schedulerFixtures.js';

/** The All jobs suites' shared jobs and steps. The importing suite's mock of {@code api/schedulerApi} is in force. */

export const TIDE = tideJob({
  lastFireTime: new Date(Date.now() - 180_000).toISOString(),
  nextFireTime: new Date(Date.now() + 86_400_000).toISOString(),
});
export const POLLING = pollingJob({ status: 'PAUSED' });
export const BASE_JOBS = [TIDE, POLLING];

/** Renders the Scheduler over served jobs and their summary. */
export function mount(jobs = BASE_JOBS, summary = undefined) {
  fetchSchedulerJobs.mockResolvedValue(jobs);
  fetchSchedulerSummary.mockResolvedValue(summary === undefined ? summaryFor(jobs) : summary);
  return render(<SchedulerView />);
}

/** Opens a job's panel by pressing its row. */
export async function openPanel(jobKey) {
  fireEvent.click(await screen.findByTestId(`scheduler-row-${jobKey}`));
  return screen.findByTestId('scheduler-panel');
}

/** The scheduler row keys in the order they sit in the list. */
export const rowOrder = () => screen.getAllByTestId(/^scheduler-row-/)
  .map((row) => row.dataset.testid.replace('scheduler-row-', ''));
