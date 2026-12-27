import { describe, it, expect } from 'vitest';
import { olderDayLabels } from '../utils/mapOlderDayLabels.js';

const TODAY = '2026-10-22';

describe('olderDayLabels', () => {
  it('names the day to load relatively, the empty one by date, and the one out relatively', () => {
    expect(olderDayLabels({
      olderDayDate: '2026-10-21', emptyOlderDayDate: '2026-10-21', olderDayLoading: '2026-10-19', mapTodayStr: TODAY,
    })).toEqual({ olderDayLabel: 'Yesterday', emptyOlderDayLabel: 'Wed 21', olderDayLoadingLabel: 'Mon 19' });
  });

  it('names nothing where there is no date', () => {
    expect(olderDayLabels({
      olderDayDate: null, emptyOlderDayDate: null, olderDayLoading: null, mapTodayStr: TODAY,
    })).toEqual({ olderDayLabel: null, emptyOlderDayLabel: null, olderDayLoadingLabel: null });
  });
});
