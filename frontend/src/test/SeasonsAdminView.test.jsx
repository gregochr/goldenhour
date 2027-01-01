/** Operations → Seasons (place-highlights-plan.md S3). Seasons are invented. */
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import {
  act, fireEvent, render, screen, within,
} from '@testing-library/react';
import SeasonsAdminView from '../components/SeasonsAdminView.jsx';
import { deferred } from './locationHookKit.js';
import {
  addSeason, deleteSeason, fetchAdminSeasons, updateSeason,
} from '../api/seasons.js';

vi.mock('../api/seasons.js', () => ({
  fetchSeasons: vi.fn(), fetchAdminSeasons: vi.fn(), addSeason: vi.fn(), updateSeason: vi.fn(), deleteSeason: vi.fn(),
}));

const ROW = {
  code: 'MOSSFORTNIGHT', label: 'Moss fortnight', icon: 'leaf', when: 'Mid-April to early May', startDay: '04-10',
  endDay: '05-05', outOn: null, overOn: null, currentOutOn: null, currentOverOn: null,
  enabled: true, placeCount: 3,
};
const BODY = {
  label: 'Moss fortnight', icon: 'leaf', startDay: '04-10', endDay: '05-05', outOn: null, overOn: null, enabled: true,
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-04-12T12:00:00Z'));
  vi.clearAllMocks();
  fetchAdminSeasons.mockResolvedValue([ROW]);
  addSeason.mockResolvedValue({});
  updateSeason.mockResolvedValue({});
  deleteSeason.mockResolvedValue();
});
afterEach(() => vi.useRealTimers());

async function mount() {
  await act(async () => { render(<SeasonsAdminView />); });
}
const press = async (testId) => { await act(async () => { fireEvent.click(screen.getByTestId(testId)); }); };

describe('the Seasons panel', () => {
  it('lists each season with its usual dates and how many places have it', async () => {
    await mount();

    expect(screen.getByTestId('season-row-MOSSFORTNIGHT'))
      .toHaveTextContent('Moss fortnightMid-April to early May · 3 places');
  });

  it('says so when there is none', async () => {
    fetchAdminSeasons.mockResolvedValue([]);
    await mount();

    expect(screen.getByTestId('seasons-empty')).toHaveTextContent('No seasons yet.');
  });

  it('offers a retry when the list cannot be read', async () => {
    fetchAdminSeasons.mockRejectedValueOnce(new Error('down'));
    await mount();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry' })); });

    expect(screen.getByTestId('season-row-MOSSFORTNIGHT')).toBeInTheDocument();
  });

  it('adds a season with the icon chosen, and reads the list again', async () => {
    await mount();
    await press('season-add');
    fireEvent.change(screen.getByTestId('season-label'), { target: { value: ' Bell days ' } });
    await press('season-icon-bell');
    fireEvent.change(screen.getByTestId('season-start-month'), { target: { value: '6' } });
    fireEvent.change(screen.getByTestId('season-end-month'), { target: { value: '7' } });
    await press('season-save');

    expect(addSeason).toHaveBeenCalledWith({
      label: 'Bell days', icon: 'bell', startDay: '06-01', endDay: '07-30', outOn: null, overOn: null, enabled: true,
    });
    expect(fetchAdminSeasons).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId('season-form')).toBeNull();
  });

  it('refuses a form with no name without calling the server', async () => {
    await mount();
    await press('season-add');
    await press('season-save');

    expect(screen.getByTestId('season-form-error')).toHaveTextContent('Give the season a name.');
    expect(addSeason).not.toHaveBeenCalled();
  });

  it('edits a row, keeping what was not changed', async () => {
    await mount();
    await press('season-edit-MOSSFORTNIGHT');
    fireEvent.change(screen.getByTestId('season-end-day'), { target: { value: '8' } });
    await press('season-save');

    expect(updateSeason).toHaveBeenCalledWith('MOSSFORTNIGHT', { ...BODY, endDay: '05-08' });
  });

  it('shows the server\'s refusal of an edit and keeps the form open', async () => {
    updateSeason.mockRejectedValue({ response: { data: { message: 'That name is taken.' } } });
    await mount();
    await press('season-edit-MOSSFORTNIGHT');
    await press('season-save');

    expect(screen.getByTestId('season-form-error')).toHaveTextContent('That name is taken.');
  });

  it.each([
    ['season-out-now-MOSSFORTNIGHT', { outOn: '2026-04-12' }],
    ['season-over-now-MOSSFORTNIGHT', { overOn: '2026-04-12' }],
    ['season-toggle-MOSSFORTNIGHT', { enabled: false }],
  ])('%s saves the row with today\'s report or the switch', async (testId, change) => {
    await mount();
    await press(testId);

    expect(updateSeason).toHaveBeenCalledWith('MOSSFORTNIGHT', { ...BODY, ...change });
  });

  it('clears a current report', async () => {
    fetchAdminSeasons.mockResolvedValue([{ ...ROW, outOn: '2026-04-02', currentOutOn: '2026-04-02' }]);
    await mount();
    expect(screen.getByTestId('season-out-MOSSFORTNIGHT')).toHaveTextContent('Reported out on 2 April');
    await press('season-out-now-MOSSFORTNIGHT');

    expect(updateSeason).toHaveBeenCalledWith('MOSSFORTNIGHT', { ...BODY, outOn: null });
  });

  it('shows a report the server still counts, whatever year it is dated', async () => {
    fetchAdminSeasons.mockResolvedValue([{ ...ROW, outOn: '2025-12-28', currentOutOn: '2025-12-28' }]);
    await mount();
    expect(screen.getByTestId('season-out-MOSSFORTNIGHT')).toHaveTextContent('Reported out on 28 December 2025');
    expect(screen.getByTestId('season-out-now-MOSSFORTNIGHT')).toHaveTextContent('Clear');
  });

  it('offers "Out now" once the season is over, and drops the reached "over" with it', async () => {
    fetchAdminSeasons.mockResolvedValue([{
      ...ROW, outOn: '2026-04-02', overOn: '2026-04-11', currentOverOn: '2026-04-11',
    }]);
    await mount();
    expect(screen.queryByTestId('season-out-MOSSFORTNIGHT')).toBeNull();
    await press('season-out-now-MOSSFORTNIGHT');
    expect(updateSeason).toHaveBeenCalledWith('MOSSFORTNIGHT', { ...BODY, outOn: '2026-04-12', overOn: null });
  });

  it('keeps an "over" still to come when "Out now" is pressed', async () => {
    fetchAdminSeasons.mockResolvedValue([{ ...ROW, overOn: '2026-04-30', currentOverOn: '2026-04-30' }]);
    await mount();
    expect(screen.getByTestId('season-over-MOSSFORTNIGHT')).toHaveTextContent('Reported over on 30 April');
    await press('season-out-now-MOSSFORTNIGHT');
    expect(updateSeason).toHaveBeenCalledWith('MOSSFORTNIGHT', { ...BODY, outOn: '2026-04-12', overOn: '2026-04-30' });
  });

  it('deletes after a confirmation', async () => {
    await mount();
    await press('season-delete-MOSSFORTNIGHT');
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete season' }));
    });

    expect(deleteSeason).toHaveBeenCalledWith('MOSSFORTNIGHT');
  });

  it('explains a refused delete in plain words', async () => {
    deleteSeason.mockRejectedValue({ response: { status: 409 } });
    await mount();
    await press('season-delete-MOSSFORTNIGHT');
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete season' }));
    });

    expect(screen.getByTestId('season-error-MOSSFORTNIGHT')).toHaveTextContent(
      "Moss fortnight can't be deleted while 3 places have it. Untick it on those places first, or switch it off",
    );
  });
});

describe('leaving a form or a confirmation', () => {
  it('returns focus to Add after Cancel, and to Edit after Cancel on a row', async () => {
    await mount();
    await press('season-add');
    await press('season-cancel');
    expect(screen.getByTestId('season-add')).toHaveFocus();
    await press('season-edit-MOSSFORTNIGHT');
    await press('season-cancel');

    expect(screen.getByTestId('season-edit-MOSSFORTNIGHT')).toHaveFocus();
    expect(updateSeason).not.toHaveBeenCalled();
  });

  it('deletes nothing when the confirmation is cancelled', async () => {
    await mount();
    await press('season-delete-MOSSFORTNIGHT');
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    });

    expect(deleteSeason).not.toHaveBeenCalled();
    expect(screen.getByTestId('season-delete-MOSSFORTNIGHT')).toHaveFocus();
  });

  it('puts focus on Add when the deleted row has gone', async () => {
    fetchAdminSeasons.mockResolvedValueOnce([ROW]).mockResolvedValue([]);
    await mount();
    await press('season-delete-MOSSFORTNIGHT');
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete season' }));
    });

    expect(screen.getByTestId('season-add')).toHaveFocus();
  });
});

describe('the other fields and answers', () => {
  it('saves the report dates and the switch from the form', async () => {
    await mount();
    await press('season-edit-MOSSFORTNIGHT');
    fireEvent.change(screen.getByTestId('season-out-on'), { target: { value: '2026-04-09' } });
    fireEvent.change(screen.getByTestId('season-over-on'), { target: { value: '2026-04-11' } });
    await press('season-enabled');
    fireEvent.change(screen.getByTestId('season-start-day'), { target: { value: '2' } });
    await press('season-save');

    expect(updateSeason).toHaveBeenCalledWith('MOSSFORTNIGHT', {
      ...BODY, startDay: '04-02', outOn: '2026-04-09', overOn: '2026-04-11', enabled: false,
    });
  });

  it('words a switched-off row with one place and a report it is over', async () => {
    fetchAdminSeasons.mockResolvedValue([{ ...ROW, enabled: false, placeCount: 1, overOn: '2026-04-11', currentOverOn: '2026-04-11' }]);
    await mount();
    const row = screen.getByTestId('season-row-MOSSFORTNIGHT');

    expect(row).toHaveTextContent('Switched off');
    expect(row).toHaveTextContent('· 1 place');
    expect(screen.getByTestId('season-over-MOSSFORTNIGHT')).toHaveTextContent('Reported over on 11 April');
    expect(screen.getByRole('button', { name: 'Switch on Moss fortnight' })).toBeInTheDocument();
    await press('season-over-now-MOSSFORTNIGHT');
    expect(updateSeason.mock.calls[0][1]).toMatchObject({ overOn: null });
  });

  it('sends one write at a time', async () => {
    const out = deferred();
    updateSeason.mockReturnValue(out.promise);
    await mount();
    await press('season-toggle-MOSSFORTNIGHT');
    expect(screen.getByTestId('season-toggle-MOSSFORTNIGHT')).toHaveAttribute('aria-disabled', 'true');
    await press('season-out-now-MOSSFORTNIGHT');
    await press('season-over-now-MOSSFORTNIGHT');
    await press('season-toggle-MOSSFORTNIGHT');
    await press('season-edit-MOSSFORTNIGHT');
    expect(screen.getByTestId('season-save')).toHaveTextContent('Saving…');
    await press('season-save');
    await act(async () => { out.resolve({}); });

    expect(updateSeason).toHaveBeenCalledTimes(1);
  });

  it('shows a delete that failed for another reason', async () => {
    deleteSeason.mockRejectedValue(new Error('down'));
    await mount();
    await press('season-delete-MOSSFORTNIGHT');
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete season' }));
    });

    expect(screen.getByTestId('season-error-MOSSFORTNIGHT')).toHaveTextContent('Could not delete this season.');
  });

  it('draws an empty list for an answer that is no list', async () => {
    fetchAdminSeasons.mockResolvedValue('<html>');
    await mount();

    expect(screen.getByTestId('seasons-empty')).toBeInTheDocument();
  });

  it('keeps the newest answer when an earlier read of the list arrives late', async () => {
    const slow = deferred();
    fetchAdminSeasons.mockReset();
    fetchAdminSeasons.mockRejectedValueOnce(new Error('down')).mockReturnValueOnce(slow.promise)
      .mockResolvedValue([{ ...ROW, label: 'Newest' }]);
    await mount();
    const retry = screen.getByRole('button', { name: 'Retry' });
    await act(async () => {
      fireEvent.click(retry);
      fireEvent.click(retry);
    });
    await act(async () => { slow.resolve([{ ...ROW, label: 'Stale' }]); });

    expect(screen.getByTestId('season-row-MOSSFORTNIGHT')).toHaveTextContent('Newest');
  });
});

describe('answers that arrive out of turn', () => {
  it('writes once for two presses in the same instant', async () => {
    await mount();
    await act(async () => {
      fireEvent.click(screen.getByTestId('season-toggle-MOSSFORTNIGHT'));
      fireEvent.click(screen.getByTestId('season-toggle-MOSSFORTNIGHT'));
    });

    expect(updateSeason).toHaveBeenCalledTimes(1);
  });

  it('ignores an earlier read that fails after a later one answered', async () => {
    const slow = deferred();
    fetchAdminSeasons.mockReset();
    fetchAdminSeasons.mockRejectedValueOnce(new Error('down')).mockReturnValueOnce(slow.promise)
      .mockResolvedValue([ROW]);
    await mount();
    const retry = screen.getByRole('button', { name: 'Retry' });
    await act(async () => {
      fireEvent.click(retry);
      fireEvent.click(retry);
    });
    await act(async () => { slow.reject(new Error('late')); });

    expect(screen.queryByRole('alert')).toBeNull();
  });
});

const OTHER = { ...ROW, code: 'BELLDAYS', label: 'Bell days' };

describe('after a form has gone', () => {
  it('gives focus back once, not again when another row is changed', async () => {
    fetchAdminSeasons.mockImplementation(async () => [{ ...ROW }, { ...OTHER }]);
    await mount();
    await press('season-edit-MOSSFORTNIGHT');
    await press('season-cancel');
    screen.getByTestId('season-out-now-BELLDAYS').focus();
    await press('season-out-now-BELLDAYS');

    expect(screen.getByTestId('season-out-now-BELLDAYS')).toHaveFocus();
  });

  it('leaves a newer form and its words open when a slow save lands', async () => {
    const out = deferred();
    updateSeason.mockReturnValue(out.promise);
    await mount();
    await press('season-edit-MOSSFORTNIGHT');
    await press('season-save');
    await press('season-cancel');
    await press('season-add');
    fireEvent.change(screen.getByTestId('season-label'), { target: { value: 'Half typed' } });
    await act(async () => { out.resolve({}); });

    expect(screen.getByTestId('season-label')).toHaveValue('Half typed');
    expect(screen.getByTestId('season-label')).toHaveFocus();
  });
});

describe('when the list cannot be read again after a write', () => {
  beforeEach(() => {
    fetchAdminSeasons.mockReset();
    fetchAdminSeasons.mockResolvedValueOnce([ROW]).mockRejectedValue(new Error('down'));
  });

  it('keeps the saved row, so the next write does not undo it', async () => {
    updateSeason.mockResolvedValue({ ...ROW, outOn: '2026-04-12' });
    await mount();
    await press('season-out-now-MOSSFORTNIGHT');
    await press('season-toggle-MOSSFORTNIGHT');

    expect(updateSeason.mock.calls[1][1]).toEqual({ ...BODY, outOn: '2026-04-12', enabled: false });
  });

  it('lists an added season', async () => {
    addSeason.mockResolvedValue(OTHER);
    await mount();
    await press('season-add');
    fireEvent.change(screen.getByTestId('season-label'), { target: { value: 'Bell days' } });
    await press('season-save');

    expect(screen.getByTestId('season-row-BELLDAYS')).toBeInTheDocument();
    expect(screen.getByTestId('season-row-MOSSFORTNIGHT')).toBeInTheDocument();
  });

  it('lists a season added when the list had never been read', async () => {
    fetchAdminSeasons.mockReset();
    fetchAdminSeasons.mockRejectedValue(new Error('down'));
    addSeason.mockResolvedValue(OTHER);
    await mount();
    await press('season-add');
    fireEvent.change(screen.getByTestId('season-label'), { target: { value: 'Bell days' } });
    await press('season-save');

    expect(screen.getByTestId('season-row-BELLDAYS')).toBeInTheDocument();
  });

  it('drops a deleted season', async () => {
    await mount();
    await press('season-delete-MOSSFORTNIGHT');
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete season' }));
    });

    expect(screen.queryByTestId('season-row-MOSSFORTNIGHT')).toBeNull();
  });
});
