import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import SchedulerJobPanel from '../components/scheduler/SchedulerJobPanel.jsx';
import { catalogue, job, jobDetail } from './schedulerFixtures.js';

vi.mock('../api/schedulerApi', () => ({ fetchJobDetail: vi.fn() }));
vi.mock('../api/skyRatingEvalApi', () => ({ getSkyRatingEvalSchedule: vi.fn(), setSkyRatingEvalScheduled: vi.fn() }));
vi.mock('../api/modelsApi', () => ({ getAvailableModels: vi.fn() }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));

import { fetchJobDetail } from '../api/schedulerApi';

// The panel on its own: the two blocks that differ with and without a catalogue entry, and the lines under the rule.

const actions = { running: false, runError: null, pausing: false, pauseError: null, confirmation: null };
const panel = (served, editing = false) => (
  <SchedulerJobPanel
    job={served} jobs={[served]} editing={editing} actions={actions} onClose={vi.fn()} onSelectJob={vi.fn()}
    onEditStart={vi.fn()} onEditCancel={vi.fn()} onSolarSaved={vi.fn()} onPartial={vi.fn()} onInlineSave={vi.fn()}
    onSwitch={vi.fn()} onRunNow={vi.fn()} onPause={vi.fn()} onResume={vi.fn()}
  />
);

beforeEach(() => {
  fetchJobDetail.mockResolvedValue(jobDetail());
});

describe('SchedulerJobPanel', () => {
  it('draws the stored description, not What it does, for a job with no catalogue entry', () => {
    render(panel(job()));
    expect(screen.queryByTestId('scheduler-panel-what')).not.toBeInTheDocument();
    expect(screen.getAllByText('The morning forecast cycle')[0]).toHaveClass('border-b');
  });

  it('draws What it does for a catalogued job and reads a missing services list as none', () => {
    const served = job({ catalogue: { ...catalogue(), services: undefined } });
    render(panel(served));
    expect(screen.getByTestId('scheduler-panel-what-text')).toHaveTextContent('Does one plain thing.');
    expect(screen.getByTestId('scheduler-panel-services-none')).toBeInTheDocument();
  });

  it('draws the status, the why and the next fires in that order under the rule, and none while editing', () => {
    const served = job({ status: 'PAUSED', catalogue: catalogue() });
    const view = render(panel(served));
    const status = screen.getByTestId('scheduler-panel-status');
    const why = screen.getByTestId('scheduler-panel-why');
    const note = screen.getByTestId('scheduler-panel-paused-note');
    expect(status.compareDocumentPosition(why) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(why.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    view.rerender(panel(served, true));
    expect(screen.queryByTestId('scheduler-panel-why')).not.toBeInTheDocument();
    expect(screen.queryByTestId('scheduler-panel-status')).not.toBeInTheDocument();
    expect(screen.queryByTestId('scheduler-panel-paused-note')).not.toBeInTheDocument();
  });

  it('says nothing about status under the rule of an active job', () => {
    render(panel(job({ catalogue: catalogue() })));
    expect(screen.queryByTestId('scheduler-panel-status')).not.toBeInTheDocument();
  });

  it.each([
    ['PAUSED', 'Paused'],
    ['DISABLED_BY_CONFIG', 'Off in config'],
  ])('notes a job that is %s under the rule', (status, words) => {
    render(panel(job({ status, catalogue: catalogue() })));
    expect(screen.getByTestId('scheduler-panel-status')).toHaveTextContent(words);
  });

  it('draws no description line for the empty description the server sends when there is none', () => {
    const { container } = render(panel(job({ description: '' })));
    expect(container.querySelector('p.border-b')).not.toBeInTheDocument();
  });
});
