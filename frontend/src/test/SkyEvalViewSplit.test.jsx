import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import SkyEvalView from '../components/skyeval/SkyEvalView.jsx';
import {
  AVAILABLE, HEAD, NOW_ISO, overview, run, runFixture, session,
} from './skyEvalFixtures.js';

vi.mock('../api/skyRatingEvalApi', () => ({
  getSkyEvalOverview: vi.fn(),
  startSkyEvalCheck: vi.fn(),
}));
vi.mock('../api/modelsApi', () => ({ getAvailableModels: vi.fn() }));

import { getSkyEvalOverview, startSkyEvalCheck } from '../api/skyRatingEvalApi';
import { getAvailableModels } from '../api/modelsApi';

/** A request held open by the test, resolved later inside an awaited act. */
function deferred() {
  const d = {};
  d.promise = new Promise((resolve, reject) => { d.resolve = resolve; d.reject = reject; });
  return d;
}

const settle = () => act(async () => {});
const tick = (ms = 4000) => act(async () => { vi.advanceTimersByTime(ms); });
const click = (testId) => fireEvent.click(screen.getByTestId(testId));
const press = (testId) => act(async () => { click(testId); });
const answer = (d, value) => act(async () => { d.resolve(value); });
const refuse = (d, error) => act(async () => { d.reject(error); });
const calls = () => getSkyEvalOverview.mock.calls.length;
const fixtureCount = () => screen.getByTestId('sky-eval-fixture-count').textContent;
const expanded = (id) => screen.getByTestId(`sky-eval-session-toggle-${id}`).getAttribute('aria-expanded');
const pressed = (testId) => screen.getByTestId(testId).getAttribute('aria-pressed');
const httpError = (error, status = 500) => Object.assign(new Error(`status ${status}`), {
  response: { status, data: { error } },
});

const FIX = overview().fixtures;
const running = (extra = {}) => overview({
  sessions: [session({ id: 56, status: 'RUNNING', runs: [run({ id: 56, status: 'RUNNING', progress: 0.2 })] })],
  ...extra,
});
const listed = (extra = {}) => overview({
  sessions: [session({ id: 70, runs: [run({ id: 70 })] }), ...overview().sessions], ...extra,
});

async function mountWith(ov = overview()) {
  getSkyEvalOverview.mockResolvedValue({ data: ov });
  const utils = render(<SkyEvalView />);
  await settle();
  return utils;
}

/** Opens the panel and submits it, with the POST answering the given run ids. */
async function submitCheck(data = { runIds: [70, 71] }) {
  startSkyEvalCheck.mockResolvedValue({ data });
  click('sky-eval-open-check');
  await press('sky-eval-check-run');
}

beforeEach(() => {
  vi.clearAllMocks();
  getSkyEvalOverview.mockReset();
  startSkyEvalCheck.mockReset();
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(new Date(NOW_ISO));
  window.localStorage.clear();
  getAvailableModels.mockResolvedValue(AVAILABLE);
});

afterEach(() => {
  vi.restoreAllMocks();
  delete Element.prototype.scrollIntoView;
  vi.useRealTimers();
  window.localStorage.clear();
});

describe('SkyEvalView: loading', () => {
  it('shows Loading, a disabled button and no tabs until the first answer', async () => {
    const d = deferred();
    getSkyEvalOverview.mockReturnValue(d.promise);
    render(<SkyEvalView />);
    expect(screen.getByTestId('sky-eval-loading')).toHaveTextContent('Loading…');
    expect(screen.getByTestId('sky-eval-open-check')).toBeDisabled();
    expect(screen.queryByTestId('sky-eval-subline')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Sky Eval views' })).not.toBeInTheDocument();
    await answer(d, { data: overview() });
    expect(screen.queryByTestId('sky-eval-loading')).not.toBeInTheDocument();
    expect(screen.getByTestId('sky-eval-open-check')).toBeEnabled();
    expect(screen.getByRole('group', { name: 'Sky Eval views' })).toBeInTheDocument();
    expect(getSkyEvalOverview).toHaveBeenCalledTimes(1);
    expect(getAvailableModels).toHaveBeenCalledTimes(1);
  });

  it('replaces Loading with the error, using the plain message when the server said nothing', async () => {
    getSkyEvalOverview.mockRejectedValue(new Error('Network Error'));
    render(<SkyEvalView />);
    await settle();
    expect(screen.getByTestId('sky-eval-load-error')).toHaveTextContent('Network Error');
    expect(screen.queryByTestId('sky-eval-loading')).not.toBeInTheDocument();
  });

  it('has its own sentence for a failure with no message at all', async () => {
    getSkyEvalOverview.mockRejectedValue({});
    render(<SkyEvalView />);
    await settle();
    expect(screen.getByTestId('sky-eval-load-error')).toHaveTextContent('Failed to load Sky Eval');
  });

  it('keeps the page on a failed poll, and clears the error on the next good one', async () => {
    await mountWith(running());
    getSkyEvalOverview.mockRejectedValueOnce(httpError('Overview unavailable'));
    await tick();
    expect(screen.getByTestId('sky-eval-load-error')).toHaveTextContent('Overview unavailable');
    expect(fixtureCount()).toBe('2 fixtures');
    getSkyEvalOverview.mockResolvedValue({ data: running({ fixtures: [FIX[0]] }) });
    await tick();
    expect(screen.queryByTestId('sky-eval-load-error')).not.toBeInTheDocument();
    expect(fixtureCount()).toBe('1 fixtures');
  });
});

describe('SkyEvalView: late and out-of-order answers', () => {
  it('ignores an older failure that arrives after a newer answer', async () => {
    await mountWith(running());
    const stale = deferred();
    getSkyEvalOverview.mockReturnValueOnce(stale.promise);
    await tick();
    getSkyEvalOverview.mockResolvedValue({ data: running() });
    await submitCheck({ runIds: [56] });
    await refuse(stale, httpError('Old failure'));
    expect(screen.queryByTestId('sky-eval-load-error')).not.toBeInTheDocument();
  });

  it('does not let an older answer free the poll while a newer load is still open', async () => {
    await mountWith(running());
    const stale = deferred();
    getSkyEvalOverview.mockReturnValueOnce(stale.promise);
    await tick();
    const newer = deferred();
    getSkyEvalOverview.mockReturnValueOnce(newer.promise);
    await submitCheck({ runIds: [56] });
    await answer(stale, { data: running() });
    const open = calls();
    await tick();
    expect(calls()).toBe(open);
    getSkyEvalOverview.mockResolvedValue({ data: running() });
    await answer(newer, { data: running() });
    await tick();
    expect(calls()).toBe(open + 1);
  });

  it('frees the poll again after a failed request', async () => {
    await mountWith(running());
    getSkyEvalOverview.mockRejectedValueOnce(httpError('once'));
    await tick();
    const failed = calls();
    await tick();
    expect(calls()).toBe(failed + 1);
  });

  it('polls on the four-second interval, not sooner', async () => {
    await mountWith(running());
    await tick(3999);
    expect(calls()).toBe(1);
    await tick(1);
    expect(calls()).toBe(2);
  });

  it('polls while any one session is running among finished ones', async () => {
    await mountWith(overview({ sessions: [...running().sessions, ...overview().sessions.slice(1)] }));
    await tick();
    expect(calls()).toBe(2);
  });

  it('does not poll before a full interval has passed since a forced load', async () => {
    await mountWith(running());
    await tick(3000);
    await submitCheck({ runIds: [56] });
    const forced = calls();
    await tick(1000);
    expect(calls()).toBe(forced);
    await tick(4000);
    expect(calls()).toBe(forced + 1);
  });
});

describe('SkyEvalView: submitting a check', () => {
  it('asks for the new run before it reloads, so the first reload opens its row', async () => {
    await mountWith();
    getSkyEvalOverview.mockResolvedValue({ data: listed() });
    await submitCheck();
    expect(calls()).toBe(2);
    expect(expanded(70)).toBe('true');
    expect(expanded(56)).toBe('false');
    await tick();
    expect(calls()).toBe(2);
  });

  it('waits for a run that is not listed yet while something runs, then opens it once', async () => {
    await mountWith();
    getSkyEvalOverview.mockResolvedValue({ data: running() });
    await submitCheck();
    expect(expanded(56)).toBe('false');
    getSkyEvalOverview.mockResolvedValue({ data: listed() });
    await tick();
    expect(expanded(70)).toBe('true');
    const found = calls();
    await tick();
    await tick();
    expect(calls()).toBe(found);
    click('sky-eval-session-toggle-70');
    expect(expanded(70)).toBe('false');
  });

  it('keeps a row the reader closed closed on later polls', async () => {
    await mountWith();
    getSkyEvalOverview.mockResolvedValue({
      data: overview({ sessions: [session({ id: 70, status: 'RUNNING', runs: [run({ id: 70 })] })] }),
    });
    await submitCheck();
    click('sky-eval-session-toggle-70');
    await tick();
    expect(expanded(70)).toBe('false');
  });

  it('gives up waiting when nothing is running and the run is not listed', async () => {
    await mountWith();
    await submitCheck();
    expect(calls()).toBe(2);
    await tick();
    await tick();
    expect(calls()).toBe(2);
  });

  it('after a failed reload, stops at the first answer with nothing running and no such run', async () => {
    await mountWith();
    getSkyEvalOverview.mockRejectedValueOnce(httpError('blip'));
    await submitCheck();
    expect(calls()).toBe(2);
    await tick();
    expect(calls()).toBe(3);
    await tick();
    expect(calls()).toBe(3);
  });

  it.each([[{}], [{ runIds: [] }], [undefined]])('waits for nothing when the answer is %o', async (data) => {
    await mountWith();
    startSkyEvalCheck.mockResolvedValue({ data });
    getSkyEvalOverview.mockRejectedValueOnce(httpError('blip'));
    click('sky-eval-open-check');
    await press('sky-eval-check-run');
    expect(screen.queryByTestId('sky-eval-check-panel')).not.toBeInTheDocument();
    expect(screen.getByTestId('sky-eval-runs-tab')).toBeInTheDocument();
    const after = calls();
    await tick();
    expect(calls()).toBe(after);
  });

  it('lets a poll run while the POST is still open, without touching the panel', async () => {
    await mountWith(running());
    const post = deferred();
    startSkyEvalCheck.mockReturnValue(post.promise);
    click('sky-eval-open-check');
    await press('sky-eval-check-run');
    const before = calls();
    getSkyEvalOverview.mockResolvedValue({ data: running({ fixtures: [FIX[0]] }) });
    await tick();
    expect(calls()).toBe(before + 1);
    expect(fixtureCount()).toBe('1 fixtures');
    expect(screen.getByTestId('sky-eval-check-run')).toHaveTextContent('Starting…');
    getSkyEvalOverview.mockResolvedValue({ data: listed() });
    await answer(post, { data: { runIds: [70] } });
    expect(expanded(70)).toBe('true');
  });

  it('holds the button until the reload after the POST has answered', async () => {
    await mountWith();
    const reload = deferred();
    getSkyEvalOverview.mockReturnValue(reload.promise);
    await submitCheck();
    expect(screen.queryByTestId('sky-eval-check-panel')).not.toBeInTheDocument();
    expect(screen.getByTestId('sky-eval-runs-tab')).toBeInTheDocument();
    expect(screen.getByTestId('sky-eval-open-check')).toBeDisabled();
    await answer(reload, { data: overview() });
    expect(screen.getByTestId('sky-eval-open-check')).toBeEnabled();
  });

  it('stays on the Models tab with the panel open and the error when the POST fails, and does not reload', async () => {
    await mountWith();
    startSkyEvalCheck.mockRejectedValue(new Error('Network Error'));
    click('sky-eval-open-check');
    await press('sky-eval-check-run');
    expect(screen.getByTestId('sky-eval-check-error')).toHaveTextContent('Network Error');
    expect(screen.getByTestId('sky-eval-models-tab')).toBeInTheDocument();
    expect(window.localStorage.getItem('skyEval.tab')).toBeNull();
    expect(calls()).toBe(1);
    expect(startSkyEvalCheck).toHaveBeenCalledTimes(1);
  });

  it('has its own sentence for a failed POST with no message, and clears it on the next try and on reopening', async () => {
    await mountWith();
    startSkyEvalCheck.mockRejectedValue({});
    click('sky-eval-open-check');
    await press('sky-eval-check-run');
    expect(screen.getByTestId('sky-eval-check-error')).toHaveTextContent('Failed to start the check');
    const post = deferred();
    startSkyEvalCheck.mockReturnValue(post.promise);
    await press('sky-eval-check-run');
    expect(screen.queryByTestId('sky-eval-check-error')).not.toBeInTheDocument();
    await refuse(post, httpError('Again'));
    expect(screen.getByTestId('sky-eval-check-error')).toHaveTextContent('Again');
    click('sky-eval-check-close');
    click('sky-eval-open-check');
    expect(screen.queryByTestId('sky-eval-check-error')).not.toBeInTheDocument();
  });

  it('opens a row once when the check is followed by another', async () => {
    await mountWith();
    getSkyEvalOverview.mockResolvedValue({ data: listed() });
    await submitCheck();
    getSkyEvalOverview.mockResolvedValue({
      data: listed({ sessions: [session({ id: 80, runs: [run({ id: 80 })] }), ...listed().sessions] }),
    });
    await submitCheck({ runIds: [80] });
    expect(expanded(80)).toBe('true');
    expect(expanded(70)).toBe('false');
  });
});

describe('SkyEvalView: the panel', () => {
  it('toggles from the header button and starts afresh each time it opens', async () => {
    await mountWith();
    click('sky-eval-open-check');
    click('sky-eval-check-model-HAIKU');
    expect(pressed('sky-eval-check-model-HAIKU')).toBe('false');
    click('sky-eval-open-check');
    expect(screen.queryByTestId('sky-eval-check-panel')).not.toBeInTheDocument();
    click('sky-eval-open-check');
    expect(pressed('sky-eval-check-model-HAIKU')).toBe('true');
  });

  it('starts afresh when a lane opens it over an already open panel', async () => {
    await mountWith();
    click('sky-eval-open-check');
    click('sky-eval-check-model-OPUS');
    fireEvent.click(screen.getAllByTestId('sky-eval-lane-check-stale')[0]);
    expect(pressed('sky-eval-check-model-OPUS')).toBe('true');
    expect(pressed('sky-eval-check-model-SONNET_55')).toBe('false');
    expect(screen.getAllByTestId('sky-eval-check-panel')).toHaveLength(1);
  });

  it('scrolls to the panel each time it opens, not when it closes or polls', async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    await mountWith(running());
    expect(scrollIntoView).not.toHaveBeenCalled();
    click('sky-eval-open-check');
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView).toHaveBeenLastCalledWith({ block: 'start' });
    expect(scrollIntoView.mock.contexts[0]).toBe(screen.getByTestId('sky-eval-check-panel').parentElement);
    // A new object each time, so the poll really re-renders the view.
    getSkyEvalOverview.mockImplementation(async () => ({ data: running() }));
    await tick();
    expect(calls()).toBe(2);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    startSkyEvalCheck.mockRejectedValue(httpError('Refused', 400));
    await press('sky-eval-check-run');
    expect(screen.getByTestId('sky-eval-check-error')).toHaveTextContent('Refused');
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getAllByTestId('sky-eval-lane-check-stale')[0]);
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
    click('sky-eval-check-close');
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it('keeps the header button in place, with focus, through opening and closing', async () => {
    await mountWith();
    const button = screen.getByTestId('sky-eval-open-check');
    button.focus();
    click('sky-eval-open-check');
    click('sky-eval-open-check');
    expect(screen.getByTestId('sky-eval-open-check')).toBe(button);
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('type', 'button');
  });

  it('offers the models the endpoint serves', async () => {
    await mountWith();
    click('sky-eval-open-check');
    expect(screen.getByTestId('sky-eval-check-model-SONNET')).toBeInTheDocument();
  });

  it.each([[{ available: [] }], [{}], [null]])('falls back to the overview models for %o', async (data) => {
    getAvailableModels.mockResolvedValue(data);
    await mountWith();
    click('sky-eval-open-check');
    expect(screen.getByTestId('sky-eval-check-model-OPUS')).toBeInTheDocument();
    expect(screen.queryByTestId('sky-eval-check-model-SONNET')).not.toBeInTheDocument();
  });
});

describe('SkyEvalView: header, sub-line and tabs', () => {
  it('separates the sub-line with hidden dots and bolds only the model names', async () => {
    await mountWith();
    const line = screen.getByTestId('sky-eval-subline');
    expect(line.textContent).toBe(
      'Sky-rating calibration·2 fixtures·weekly, Sun 04:00, on Sonnet 5.5, Haiku 4.5, Haiku 5.5Edit in Scheduler',
    );
    expect(line.querySelectorAll('[aria-hidden="true"]')).toHaveLength(2);
    expect(line.querySelector('b').textContent).toBe('Sonnet 5.5, Haiku 4.5, Haiku 5.5');
  });

  it('prints only the label when the active schedule has no models', async () => {
    await mountWith(overview({ schedule: { label: 'weekly, Sun 04:00', jobStatus: 'ACTIVE', models: [] } }));
    const line = screen.getByTestId('sky-eval-subline');
    expect(line.textContent).toContain('weekly, Sun 04:00Edit');
    expect(line.querySelector('b')).toBeNull();
  });

  it('marks the pressed tab, and counts on the two tabs that have counts', async () => {
    await mountWith(overview({ sessions: [...overview().sessions, session({ id: 12 })] }));
    const group = screen.getByRole('group', { name: 'Sky Eval views' });
    expect([...group.querySelectorAll('button')].map((b) => [b.type, b.textContent, b.getAttribute('aria-pressed')]))
      .toEqual([['button', 'Models', 'true'], ['button', 'Fixtures2', 'false'], ['button', 'Runs3 sessions', 'false']]);
    const models = screen.getByTestId('sky-eval-tab-models');
    const runs = screen.getByTestId('sky-eval-tab-runs');
    expect(models.className).toContain('border-ink text-ink');
    expect(runs.className).toContain('border-transparent text-ink-3');
    runs.focus();
    click('sky-eval-tab-runs');
    expect(screen.getByTestId('sky-eval-tab-runs')).toBe(runs);
    expect(runs).toHaveFocus();
    expect(runs.className).toContain('border-ink text-ink');
    expect(screen.queryByTestId('sky-eval-models-tab')).not.toBeInTheDocument();
    expect(screen.queryByTestId('sky-eval-fixtures-tab')).not.toBeInTheDocument();
  });

  it('keeps a preselected model when Fixtures is pressed while already on it', async () => {
    const fixture = 'copt-hill-11mar-false-positive';
    await mountWith(overview({
      sessions: [session({ runs: [run({ id: 56, model: 'SONNET_55' }), run({ id: 57, model: 'HAIKU' })] })],
      runFixtures: [runFixture(56, fixture), runFixture(57, fixture)],
    }));
    click('sky-eval-tab-runs');
    click('sky-eval-session-toggle-56');
    click('sky-eval-run-fixtures-57');
    click('sky-eval-tab-fixtures');
    expect(screen.getByTestId('sky-eval-fixtures-tab')).toHaveAttribute('data-model', 'HAIKU');
  });

  it('passes the served versions and the current time to the tabs', async () => {
    await mountWith();
    click('sky-eval-tab-runs');
    expect(screen.getByTestId('sky-eval-session-56')).toHaveTextContent(HEAD.message);
    expect(screen.getByTestId('sky-eval-session-56')).toHaveTextContent('50m ago');
  });
});

describe('SkyEvalView: leaving', () => {
  it('stops polling and listening, and takes a late answer quietly', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const added = vi.spyOn(window, 'addEventListener');
    const removed = vi.spyOn(window, 'removeEventListener');
    const view = await mountWith(running());
    const late = deferred();
    getSkyEvalOverview.mockReturnValueOnce(late.promise);
    await tick();
    const open = calls();
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(removed.mock.calls.filter(([type]) => type === 'focus'))
      .toHaveLength(added.mock.calls.filter(([type]) => type === 'focus').length);
    await answer(late, { data: listed() });
    await tick(120_000);
    fireEvent.focus(window);
    expect(calls()).toBe(open);
    expect(errors).not.toHaveBeenCalled();
  });
});
