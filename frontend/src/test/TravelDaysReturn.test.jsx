import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import TravelDaysView from '../components/TravelDaysView.jsx';
import { LONDON, NOW } from './travelCalendarHarness.jsx';
import {
  fetchTravelDays, addTravelDay, updateTravelDay, deleteTravelDay,
} from '../api/travelDayApi';
import {
  LONDON_REFUSED, MADE, SINGLE, allById, byId, comeBack, draftDays, fillAdd, held, leave, mount, openRow, pressId, settle,
} from './travelViewKit.jsx';

vi.mock('../api/travelDayApi', () => import('./travelDayApiStub.js'));
vi.mock('../hooks/useIsSplitLayout.js', () => ({ useIsSplitLayout: () => true }));
vi.mock('../hooks/useIsMobile.js', () => ({ useIsMobile: () => false }));

// Leaving the tab with a write out and coming back before it answers, and reads that answer out of order.

const LONGER = { ...LONDON, endDate: '2026-11-07' };

/** Sends London's removal, leaves, and comes back before it answers. */
async function returnMidRemoval() {
  const view = await mount();
  const request = held(deleteTravelDay);
  openRow(1);
  pressId('travel-day-delete-1');
  leave(view);
  await comeBack();
  return request;
}

async function returnMidAdd() {
  const view = await mount();
  const request = held(addTravelDay);
  pressId('travel-day-add-open');
  fillAdd();
  pressId('travel-day-add');
  leave(view);
  await comeBack();
  return request;
}

async function returnMidSave() {
  const view = await mount();
  const request = held(updateTravelDay);
  openRow(1);
  pressId('travel-panel-edit');
  pressId('travel-edit-save');
  leave(view);
  await comeBack();
  return request;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  window.location.hash = '#manage/traveldays';
});

afterEach(() => {
  vi.useRealTimers();
});

describe('coming back while a write is out', () => {
  it('reads again when a save answers, so the old dates do not stay', async () => {
    const request = await returnMidSave();
    fetchTravelDays.mockResolvedValue([LONGER, SINGLE]);
    await settle(() => request.resolve({}));
    expect(byId('travel-range-1')).toHaveTextContent('Sat 7 Nov');
  });

  it('shows the range an add made', async () => {
    const request = await returnMidAdd();
    fetchTravelDays.mockResolvedValue([LONDON, SINGLE, MADE]);
    await settle(() => request.resolve(MADE));
    expect(byId('travel-days-row-10')).toBeInTheDocument();
  });

  it('shows a removal as busy and sends no second one', async () => {
    const request = await returnMidRemoval();
    openRow(1);
    expect(byId('travel-day-delete-1')).toHaveTextContent('Removing…');
    pressId('travel-day-delete-1');
    expect(deleteTravelDay).toHaveBeenCalledTimes(1);
    fetchTravelDays.mockResolvedValue([SINGLE]);
    await settle(() => request.resolve());
    expect(screen.queryByTestId('travel-days-row-1')).not.toBeInTheDocument();
  });

  it('says that the removal was refused', async () => {
    const request = await returnMidRemoval();
    await settle(() => request.reject(new Error('down')));
    expect(allById('travel-notice')).toEqual([LONDON_REFUSED]);
  });

  it('keeps a finished removal busy until the list has been read again', async () => {
    const request = await returnMidRemoval();
    openRow(1);
    // Every read from here is left unanswered, the one the old view still makes included.
    fetchTravelDays.mockReturnValue(new Promise(() => {}));
    await settle(() => request.resolve());
    pressId('travel-day-delete-1');
    expect(deleteTravelDay).toHaveBeenCalledTimes(1);
  });

  it('holds both Adds until the earlier add has been read back', async () => {
    const request = await returnMidAdd();
    draftDays();
    expect(byId('travel-draft-add')).toHaveAttribute('aria-disabled', 'true');
    pressId('travel-draft-add');
    pressId('travel-day-add-open');
    fillAdd();
    expect(byId('travel-day-add')).toHaveAttribute('aria-disabled', 'true');
    pressId('travel-day-add');
    expect(addTravelDay).toHaveBeenCalledTimes(1);
    await settle(() => request.resolve(MADE));
    expect(byId('travel-day-add')).not.toHaveAttribute('aria-disabled');
  });

  it('holds Save on the range whose own save is out', async () => {
    const request = await returnMidSave();
    openRow(1);
    pressId('travel-panel-edit');
    expect(byId('travel-edit-save')).toHaveAttribute('aria-disabled', 'true');
    pressId('travel-edit-save');
    expect(updateTravelDay).toHaveBeenCalledTimes(1);
    await settle(() => request.resolve({}));
    expect(byId('travel-edit-save')).not.toHaveAttribute('aria-disabled');
  });

  it('reads once when nothing is out', async () => {
    fetchTravelDays.mockResolvedValue([LONDON]);
    render(<TravelDaysView />);
    await settle();
    expect(fetchTravelDays).toHaveBeenCalledTimes(1);
  });
});

describe('reads that answer out of order', () => {
  /** Removes both ranges; the two reloads are left for the test to answer. */
  async function removeBoth() {
    await mount();
    deleteTravelDay.mockResolvedValue();
    const older = held(fetchTravelDays);
    const newer = held(fetchTravelDays);
    for (const id of [1, 2]) {
      openRow(id);
      await settle(() => pressId(`travel-day-delete-${id}`));
    }
    return { older, newer };
  }

  it('does not bring a removed range back', async () => {
    const { older, newer } = await removeBoth();
    await settle(() => newer.resolve([MADE]));
    await settle(() => older.resolve([SINGLE, MADE]));
    expect(screen.queryByTestId('travel-days-row-2')).not.toBeInTheDocument();
  });

  it('keeps a new range whose own reload was overtaken', async () => {
    await mount();
    addTravelDay.mockResolvedValue(MADE);
    deleteTravelDay.mockResolvedValue();
    const older = held(fetchTravelDays);
    held(fetchTravelDays);
    pressId('travel-day-add-open');
    fillAdd();
    await settle(() => pressId('travel-day-add'));
    openRow(1);
    await settle(() => pressId('travel-day-delete-1'));
    openRow(2);
    await settle(() => older.resolve([LONDON, SINGLE]));
    expect(byId('travel-days-row-10')).toBeInTheDocument();
  });

});
