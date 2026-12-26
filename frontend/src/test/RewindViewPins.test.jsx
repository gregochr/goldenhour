/**
 * Pins for the Rewind tool that must hold however its rows and custom-moment block are split: the bounds read the
 * wall clock at each render (across midnight and both clock changes, in a London browser), the press re-checks
 * them, and the custom form outlives loading and a failed load.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import RewindView from '../components/RewindView.jsx';
import { getRewind, setRewind, subscribeRewind } from '../utils/rewind.js';
import { getRewindEvents } from '../api/rewindApi.js';
import { deferred } from './askFixtures.js';

vi.mock('../api/rewindApi.js', () => ({ getRewindEvents: vi.fn() }));

process.env.TZ = 'Europe/London';

const HOUR = 3600 * 1000;

const EVENT = {
  date: '2026-10-04',
  eventType: 'SUNRISE',
  earliest: '2026-10-04T05:58:00Z',
  latest: '2026-10-04T06:21:00Z',
  rewindTo: '2026-10-04T04:58:00Z',
  passed: true,
  inBriefing: true,
  locationCount: 2,
};

const served = (events, extra = {}) => ({
  now: '2026-10-04T09:30:00Z', briefingGeneratedAt: null, maxAgeDays: 3, events, ...extra,
});

const at = (iso) => vi.setSystemTime(new Date(iso));
const input = () => screen.getByTestId('rewind-custom');
const go = () => screen.getByTestId('rewind-custom-go');
const type = (v) => fireEvent.change(input(), { target: { value: v } });

async function open(data = served([EVENT])) {
  getRewindEvents.mockResolvedValue(data);
  render(<RewindView />);
  await screen.findByTestId('rewind-events');
}

describe('RewindView pins', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    at('2026-10-04T09:30:00Z');
  });
  afterEach(() => {
    act(() => setRewind(null));
    vi.useRealTimers();
  });

  it('runs in a London browser', () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('Europe/London');
  });

  it.each([
    // now, min, max: each bound is three spans of 24 hours back, shown in local time.
    ['2026-10-03T23:00:00Z', '2026-10-01T00:00', '2026-10-04T00:00'], // local midnight
    ['2026-10-03T22:59:00Z', '2026-09-30T23:59', '2026-10-03T23:59'], // a minute before it
    ['2026-03-30T11:00:00Z', '2026-03-27T11:00', '2026-03-30T12:00'], // across the spring change
    ['2026-10-26T12:00:00Z', '2026-10-23T13:00', '2026-10-26T12:00'], // across the autumn change
  ])('at %s offers %s to %s', async (now, min, max) => {
    at(now);
    await open();
    expect(input()).toHaveAttribute('min', min);
    expect(input()).toHaveAttribute('max', max);
  });

  it.each([
    ['2026-03-30T12:00:00Z', '2026-03-29T00:30', '2026-03-29T00:30:00.000Z'], // before the spring change (GMT)
    ['2026-03-30T12:00:00Z', '2026-03-29T01:30', '2026-03-29T01:30:00.000Z'], // the hour that does not exist
    ['2026-10-26T12:00:00Z', '2026-10-25T01:30', '2026-10-25T00:30:00.000Z'], // the hour that happens twice
    ['2026-10-26T12:00:00Z', '2026-10-25T02:30', '2026-10-25T02:30:00.000Z'], // after the autumn change (GMT)
  ])('at %s the typed %s rewinds to %s with no focus', async (now, typed, to) => {
    at(now);
    await open();
    type(typed);
    fireEvent.click(go());
    expect(getRewind()).toEqual({ to, focus: null });
  });

  it('sets the rewind once per press', async () => {
    await open();
    const seen = [];
    const stop = subscribeRewind(() => seen.push(getRewind()?.to));
    type('2026-10-04T08:00');
    fireEvent.click(go());
    fireEvent.click(screen.getByTestId('rewind-to-2026-10-04-SUNRISE'));
    stop();
    expect(seen).toEqual(['2026-10-04T07:00:00.000Z', '2026-10-04T04:58:00Z']);
  });

  it('a disabled button does nothing', async () => {
    await open(served([{ ...EVENT, passed: false }]));
    fireEvent.click(screen.getByTestId('rewind-to-2026-10-04-SUNRISE'));
    type('2026-10-04T23:00');
    fireEvent.click(go());
    expect(getRewind()).toBeNull();
  });

  it('moves the bounds with the clock at the next render, not before', async () => {
    await open();
    type('2026-10-04T11:00'); // 10:00Z, ahead of 09:30Z
    expect(go()).toBeDisabled();
    at('2026-10-04T10:30:00Z');
    expect(input()).toHaveAttribute('max', '2026-10-04T10:30');
    type('2026-10-04T11:01');
    expect(input()).toHaveAttribute('max', '2026-10-04T11:30');
    expect(input()).toHaveAttribute('min', '2026-10-01T11:30');
    expect(go()).toBeEnabled();
  });

  it('checks the window again at the press', async () => {
    await open();
    type('2026-10-01T11:00'); // 10:00Z three days back: in range at 09:30Z
    expect(go()).toBeEnabled();
    at(new Date(Date.parse('2026-10-04T09:30:00Z') + HOUR).toISOString());
    fireEvent.click(go());
    expect(getRewind()).toBeNull();
  });

  it('bounds the custom moment on the wall clock even while rewound', async () => {
    act(() => setRewind('2026-10-02T06:00:00Z'));
    await open();
    expect(input()).toHaveAttribute('max', '2026-10-04T10:30');
  });

  it('keeps the form, its text and focus through loading, and applies the served limit when it arrives', async () => {
    const pending = deferred();
    getRewindEvents.mockReturnValue(pending.promise);
    render(<RewindView />);
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    const node = input();
    type('2026-10-02T10:30');
    node.focus();
    expect(go()).toBeEnabled();
    await act(async () => pending.resolve(served([EVENT], { maxAgeDays: 1 })));
    expect(screen.queryByText('Loading…')).toBeNull();
    expect(input()).toBe(node);
    expect(node).toHaveValue('2026-10-02T10:30');
    expect(node).toHaveFocus();
    expect(go()).toBeDisabled();
  });

  it('offers the custom moment after a failed load, on the default three days', async () => {
    const pending = deferred();
    getRewindEvents.mockReturnValue(pending.promise);
    render(<RewindView />);
    const node = input();
    type('2026-10-02T10:30');
    await act(async () => pending.reject(new Error('500')));
    expect(screen.getByText('Failed to load the recent solar events')).toBeInTheDocument();
    expect(screen.queryByText('Loading…')).toBeNull();
    expect(screen.queryByTestId('rewind-events')).toBeNull();
    expect(input()).toBe(node);
    expect(screen.getByText(/within the last 3 days/)).toBeInTheDocument();
    fireEvent.click(go());
    expect(getRewind()).toEqual({ to: '2026-10-02T09:30:00.000Z', focus: null });
  });

  it('reads the events once on opening', async () => {
    await open();
    expect(getRewindEvents).toHaveBeenCalledTimes(1);
  });

  it('says nothing about the build when it was built exactly at the moment', async () => {
    await open(served([EVENT], { briefingGeneratedAt: EVENT.rewindTo }));
    expect(screen.queryByTestId('rewind-built-after-2026-10-04-SUNRISE')).toBeNull();
  });

  it('adds no note to a window still ahead, even one the briefing lacks or that was built later', async () => {
    await open(served([{ ...EVENT, passed: false, inBriefing: false }], {
      briefingGeneratedAt: '2026-10-04T08:00:00Z',
    }));
    const row = screen.getByTestId('rewind-event-2026-10-04-SUNRISE');
    expect(row).toHaveTextContent('across 2 locations · still ahead');
    expect(row).not.toHaveTextContent('no longer in the forecast');
    expect(screen.queryByTestId('rewind-not-briefed-2026-10-04-SUNRISE')).toBeNull();
    expect(screen.queryByTestId('rewind-built-after-2026-10-04-SUNRISE')).toBeNull();
  });

  it('writes a row in one order: heading, times, why not, when built', async () => {
    await open(served([{ ...EVENT, inBriefing: false }], { briefingGeneratedAt: '2026-10-04T08:00:00Z' }));
    const row = screen.getByTestId('rewind-event-2026-10-04-SUNRISE');
    expect([...row.firstChild.children].map((c) => c.textContent)).toEqual([
      'Sunrise · Sun 4 Oct',
      '06:58–07:21 UK across 2 locations · no longer in the forecast',
      'The briefing has been rebuilt since and no longer holds this day, so This week cannot show it.',
      'Forecast last built 09:00 UK, after this moment — a passed window is not re-scored, so it normally still matches.',
    ]);
  });

  it('shows an event type it has no word for as sent', async () => {
    await open(served([{ ...EVENT, eventType: 'MOONRISE' }]));
    expect(screen.getByTestId('rewind-event-2026-10-04-MOONRISE')).toHaveTextContent('MOONRISE · Sun 4 Oct');
    expect(screen.getByRole('button', { name: 'Rewind to 05:58, before the moonrise of Sun 4 Oct' }))
      .toBeInTheDocument();
  });

  it('keys a sunrise and a sunset of one date apart', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    await open(served([EVENT, { ...EVENT, eventType: 'SUNSET' }]));
    expect(screen.getAllByTestId(/^rewind-event-/)).toHaveLength(2);
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it('keeps the rows in the order served', async () => {
    await open(served([EVENT, { ...EVENT, date: '2026-10-03', eventType: 'SUNSET' }]));
    expect(screen.getAllByTestId(/^rewind-event-/).map((el) => el.dataset.testid)).toEqual([
      'rewind-event-2026-10-04-SUNRISE', 'rewind-event-2026-10-03-SUNSET',
    ]);
  });
});
