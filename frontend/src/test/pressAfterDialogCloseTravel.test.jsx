import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, renderHook, screen, fireEvent, act } from '@testing-library/react';
import TravelDaysView from '../components/TravelDaysView.jsx';
import useSettledPress from '../hooks/useSettledPress.js';
import { fetchTravelDays, addTravelDay } from '../api/travelDayApi';
import {
  installAddressBrowser, uninstallAddressBrowser, openDialog, pass, land,
} from './addressBrowser.js';

// A travel range added by the Add form or by the calendar's draft bar answers while a reader's press is waiting for
// the history: the new range is not opened over it.

vi.mock('../api/travelDayApi');
vi.mock('../hooks/useIsSplitLayout.js', () => ({ useIsSplitLayout: () => true }));

let browser;
let answer;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-11-02T10:00:00Z') });
  vi.clearAllMocks();
  fetchTravelDays.mockResolvedValue([]);
  addTravelDay.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
  browser = installAddressBrowser({ navigation: true });
});

afterEach(() => {
  uninstallAddressBrowser();
  vi.useRealTimers();
});

function drag(fromIso, toIso) {
  const cell = (iso) => screen.getByTestId(`travel-cell-${iso}`);
  fireEvent.pointerDown(cell(fromIso), { button: 0, pointerType: 'mouse' });
  fireEvent.pointerMove(cell(toIso), { pointerType: 'mouse' });
  fireEvent.pointerUp(cell(toIso), { button: 0, pointerType: 'mouse' });
  fireEvent.click(cell(toIso));
}

describe('a new travel range that answers with a press waiting', () => {
  it.each([
    ['the Add form', () => {
      fireEvent.click(screen.getByTestId('travel-day-add-open'));
      drag('2026-11-18', '2026-11-19');
      fireEvent.click(screen.getByTestId('travel-day-add'));
    }],
    ['the draft bar', () => {
      drag('2026-11-18', '2026-11-19');
      fireEvent.click(screen.getByTestId('travel-draft-add'));
    }],
  ])('leaves the press to run: %s', async (_name, save) => {
    act(() => { window.location.hash = 'manage/traveldays'; });
    await pass(0);
    render(<TravelDaysView />);
    const { result: press } = renderHook(() => useSettledPress());
    await pass(50);
    save();
    await pass(0);
    const dialog = await openDialog();
    await act(async () => { dialog.release(); });
    await pass(1);
    const pressed = vi.fn(() => { window.location.hash = 'manage/users'; });

    act(() => press.current(pressed));
    await act(async () => { answer({ id: 9, startDate: '2026-11-18', endDate: '2026-11-19', note: null }); });
    await pass(0);
    await land(browser);

    expect(pressed).toHaveBeenCalledTimes(1);
    expect(window.location.hash).toBe('#manage/users');
  });
});
