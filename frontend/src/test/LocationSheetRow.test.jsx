import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within, fireEvent } from '@testing-library/react';
import LocationSheetRow from '../components/LocationSheetRow.jsx';
import { scanRowsOf } from '../components/locationFourDaySheetModel.js';
import { buildTideAlignmentIndex } from '../utils/locationSheet.js';
import { warning } from './warningsFixture.js';

/**
 * One window row of the four-day sheet (`components/LocationSheetRow.jsx`), rendered on its own with a served-shaped
 * row, one case per branch.
 *
 * <p><b>What breaks if these fail:</b> a row stops saying what is unrated about itself, shows a "best here" tag to a
 * reader whose picks hold no ratings, dims the row the sheet leads with, loses the day marker on a wrapped departure,
 * gives a locked reader a "Nothing written" line, or a tide-fit jump stops opening the later row.
 */

const baseRow = (over = {}) => ({
  key: '2026-08-14:SUNSET', date: '2026-08-14', targetType: 'SUNSET', dow: 'Fri', dayNum: '14', eventWord: 'Sunset',
  time: '20:37', away: false, rating: null, scoresKnown: true, unratedWord: 'Not rated', stateLabel: 'Not forecast',
  sky: null, confidence: null, leave: null, light: null, fierySky: null, goldenHour: null, summary: null,
  summaryRegion: null, ...over,
});

const READER = { scoresLocked: false, outsidePicks: false, isPro: false };

function setup(rowOver = {}, props = {}) {
  const row = baseRow(rowOver);
  const handlers = { onToggle: vi.fn(), onFocusRow: vi.fn() };
  const utils = render(
    <LocationSheetRow
      row={row}
      rowIndex={0}
      expanded={false}
      bestKey={null}
      place={{ spot: { id: 7, name: 'Bamburgh' }, location: null }}
      tide={{ index: null, scanRows: scanRowsOf([row]), want: null, horizonWord: '1 day' }}
      eclipseIndex={null}
      reader={READER}
      drive={null}
      warnings={[]}
      warningsHref="https://example.test/warnings"
      {...handlers}
      {...props}
    />,
  );
  return { ...handlers, ...utils };
}

describe('LocationSheetRow — the row itself', () => {
  it('carries its window key, and no best or dim marker on an unrated row', () => {
    setup();
    const el = screen.getByTestId('location-sheet-row');
    expect(el).toHaveAttribute('data-window', '2026-08-14:SUNSET');
    expect(el).not.toHaveAttribute('data-best');
    expect(el).not.toHaveAttribute('data-dim');
  });

  it('marks the row the sheet leads with as best, and never dims it however poor', () => {
    setup({ rating: 1 }, { bestKey: '2026-08-14:SUNSET' });
    const el = screen.getByTestId('location-sheet-row');
    expect(el).toHaveAttribute('data-best', 'true');
    expect(el).not.toHaveAttribute('data-dim');
  });

  it('dims a poor rated row that is not the best one', () => {
    setup({ rating: 2 }, { bestKey: 'other' });
    const el = screen.getByTestId('location-sheet-row');
    expect(el).toHaveAttribute('data-dim', 'true');
    expect(el).not.toHaveAttribute('data-best');
  });

  it('flips the row through onToggle with its own key, and wires the toggle to its body', () => {
    const { onToggle } = setup();
    const toggle = screen.getByRole('button', { expanded: false });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAttribute('aria-controls', 'location-sheet-body-2026-08-14:SUNSET');
    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(onToggle).toHaveBeenCalledWith('2026-08-14:SUNSET');
    expect(screen.getByTestId('location-sheet-body')).toHaveAttribute('id', 'location-sheet-body-2026-08-14:SUNSET');
  });

  it('hides a closed body by attribute and shows an open one', () => {
    const { rerender } = setup();
    expect(screen.getByTestId('location-sheet-body')).toHaveAttribute('hidden');
    expect(screen.getByRole('button', { expanded: false })).toBeInTheDocument();
    rerender(
      <LocationSheetRow
        row={baseRow()}
        rowIndex={0}
        expanded
        onToggle={vi.fn()}
        onFocusRow={vi.fn()}
        bestKey={null}
        place={{ spot: null, location: null }}
        tide={{ index: null, scanRows: [], want: null, horizonWord: '1 day' }}
        eclipseIndex={null}
        reader={READER}
        drive={null}
        warnings={[]}
        warningsHref={null}
      />,
    );
    expect(screen.getByTestId('location-sheet-body')).not.toHaveAttribute('hidden');
    expect(screen.getByRole('button', { expanded: true })).toBeInTheDocument();
  });

  it('names the weekday and day of the month for a screen reader, and shows the event word and time', () => {
    setup();
    const toggle = screen.getByRole('button', { expanded: false });
    expect(within(toggle).getByText('Fri 14', { selector: '.sr-only' })).toBeInTheDocument();
    expect(within(toggle).getByText('Sunset')).toBeInTheDocument();
    expect(within(toggle).getByText('20:37')).toBeInTheDocument();
  });

  it('draws no time when the row has none', () => {
    setup({ time: null });
    expect(within(screen.getByRole('button', { expanded: false })).queryByText(/^\d\d:\d\d$/)).toBeNull();
  });

  it('draws the Met Office warnings of the row on their own line, outside the toggle', () => {
    setup({}, { warnings: [warning()] });
    const chips = screen.getByTestId('location-sheet-warnings');
    expect(chips).toBeInTheDocument();
    expect(screen.getByRole('button', { expanded: false })).not.toContainElement(chips);
  });
});

describe('LocationSheetRow — the rating slot', () => {
  it('shows the star badge of a rated row, with the digits spoken for a screen reader', () => {
    setup({ rating: 4 });
    const badge = screen.getByTestId('location-sheet-rating');
    expect(within(badge).getByText('4★')).toHaveAttribute('aria-hidden', 'true');
    expect(within(badge).getByText('4 stars')).toHaveClass('sr-only');
    expect(screen.queryByTestId('location-sheet-state')).toBeNull();
  });

  it('says the served unrated word for a forecast window once the ratings are in', () => {
    setup({ rating: null, unratedWord: 'Stood down', scoresKnown: true });
    expect(screen.getByTestId('location-sheet-state')).toHaveTextContent('Stood down');
    expect(screen.queryByTestId('location-sheet-rating')).toBeNull();
  });

  it('says "Loading ratings…" while the ratings request is in flight', () => {
    setup({ rating: null, scoresKnown: false });
    expect(screen.getByTestId('location-sheet-state')).toHaveTextContent('Loading ratings…');
  });

  it('says the state label of an away day', () => {
    setup({ away: true, stateLabel: 'Not forecast' });
    expect(screen.getByTestId('location-sheet-state')).toHaveTextContent('Not forecast');
  });

  it('draws no rating slot at all for a forecast window of a place outside the reader\'s sub-regions', () => {
    setup({ rating: null }, { reader: { ...READER, outsidePicks: true } });
    expect(screen.queryByTestId('location-sheet-state')).toBeNull();
    expect(screen.queryByTestId('location-sheet-rating')).toBeNull();
  });

  it('still says the state of an away day outside the sub-regions', () => {
    setup({ away: true, stateLabel: 'Not forecast' }, { reader: { ...READER, outsidePicks: true } });
    expect(screen.getByTestId('location-sheet-state')).toHaveTextContent('Not forecast');
  });

  it('tags the best row "Best here", with the glyph hidden from a screen reader', () => {
    setup({ rating: 5 }, { bestKey: '2026-08-14:SUNSET' });
    const tag = screen.getByTestId('location-sheet-best');
    expect(tag).toHaveTextContent('◎ Best here');
    expect(within(tag).getByText('◎')).toHaveAttribute('aria-hidden', 'true');
  });

  it('draws no best tag on a row that is not the best, or for a place outside the sub-regions', () => {
    const { unmount } = setup({ rating: 5 }, { bestKey: 'other' });
    expect(screen.queryByTestId('location-sheet-best')).toBeNull();
    unmount();
    setup({ rating: 5 }, { bestKey: '2026-08-14:SUNSET', reader: { ...READER, outsidePicks: true } });
    expect(screen.queryByTestId('location-sheet-best')).toBeNull();
  });

  it('marks a low-confidence row provisional, and leaves a high one unmarked', () => {
    const { unmount } = setup({ rating: 3, confidence: 'low' });
    expect(screen.getByTestId('provisional-mark')).toHaveAttribute('title', 'Low confidence · provisional');
    unmount();
    setup({ rating: 3, confidence: 'high' });
    expect(screen.queryByTestId('provisional-mark')).toBeNull();
  });

  it('says the sky in words beside the symbol when the sky is a known one', () => {
    setup({ sky: 'PARTLY_CLOUDY' });
    expect(screen.getByTestId('location-sheet-sky-word')).toHaveTextContent('Partly cloudy');
  });

  it('draws no sky word for a row with no sky, or one this build has no word for', () => {
    const { unmount } = setup({ sky: null });
    expect(screen.queryByTestId('location-sheet-sky-word')).toBeNull();
    unmount();
    setup({ sky: 'MYSTERY' });
    expect(screen.queryByTestId('location-sheet-sky-word')).toBeNull();
  });
});

describe('LocationSheetRow — the departure line', () => {
  it('names the departure, the day it falls on when that is not the event\'s, and the drive', () => {
    setup({ leave: { dayWord: 'Thu', time: '00:35' } }, { drive: '3h 45min' });
    const leave = screen.getByTestId('location-sheet-leave');
    expect(leave).toHaveTextContent('↰ leave Thu 00:35, 3h 45min');
    expect(screen.getByTestId('location-sheet-leave-day')).toHaveTextContent('Thu');
  });

  it('prints the bare time with no day marker and no drive when there is neither', () => {
    setup({ leave: { dayWord: null, time: '18:40' } }, { drive: null });
    const leave = screen.getByTestId('location-sheet-leave');
    expect(leave).toHaveTextContent('↰ leave 18:40');
    expect(leave.textContent.endsWith('18:40')).toBe(true);
    expect(screen.queryByTestId('location-sheet-leave-day')).toBeNull();
  });

  it('draws no departure line for a row with no departure', () => {
    setup({ leave: null });
    expect(screen.queryByTestId('location-sheet-leave')).toBeNull();
  });
});

describe('LocationSheetRow — the body', () => {
  it('draws both score bars, or one, or none', () => {
    const { unmount } = setup({ fierySky: 62, goldenHour: 58 });
    expect(screen.getByTestId('location-sheet-fiery')).toBeInTheDocument();
    expect(screen.getByTestId('location-sheet-golden')).toBeInTheDocument();
    unmount();
    const second = setup({ fierySky: 62, goldenHour: null });
    expect(screen.getByTestId('location-sheet-fiery')).toBeInTheDocument();
    expect(screen.queryByTestId('location-sheet-golden')).toBeNull();
    second.unmount();
    const third = setup({ fierySky: null, goldenHour: 58 });
    expect(screen.queryByTestId('location-sheet-fiery')).toBeNull();
    expect(screen.getByTestId('location-sheet-golden')).toBeInTheDocument();
    third.unmount();
    setup({ fierySky: null, goldenHour: null });
    expect(screen.queryByTestId('location-sheet-scores')).toBeNull();
  });

  it('scores of zero are scores: the bars draw for 0, never an empty track for null', () => {
    setup({ fierySky: 0, goldenHour: null });
    expect(screen.getByTestId('location-sheet-fiery')).toBeInTheDocument();
  });

  it('prints the light line in order, each range unbreakable, joined by a middle dot', () => {
    setup({ light: [{ label: 'blue', range: '03:52–04:38' }, { label: 'golden', range: '04:38–05:22' }] });
    const line = screen.getByTestId('location-sheet-light');
    expect(line).toHaveTextContent('blue 03:52–04:38, golden 04:38–05:22');
    const ranges = within(line).getAllByText(/\d{2}:\d{2}–\d{2}:\d{2}$/);
    expect(ranges.map((el) => el.textContent)).toStrictEqual(['blue 03:52–04:38', 'golden 04:38–05:22']);
    ranges.forEach((el) => expect(el).toHaveClass('whitespace-nowrap'));
  });

  it('draws no light line when the row carries none', () => {
    setup({ light: null });
    expect(screen.queryByTestId('location-sheet-light')).toBeNull();
  });

  it('prints the row\'s own prose with no owner prefix', () => {
    setup({ summary: 'Clear west.' });
    expect(screen.getByTestId('location-sheet-why')).toHaveTextContent('Clear west.');
    expect(screen.queryByTestId('location-sheet-why-region')).toBeNull();
  });

  it('names the region whose gloss a borrowed sentence is', () => {
    setup({ summary: 'Cloud breaks.', summaryRegion: 'Northumberland' });
    expect(screen.getByTestId('location-sheet-why-region')).toHaveTextContent('Northumberland overall ·');
    expect(screen.getByTestId('location-sheet-why')).toHaveTextContent('Northumberland overall · Cloud breaks.');
  });

  it('says "Nothing written about this one yet." when the ratings are in and no prose was served', () => {
    setup({ summary: null, scoresKnown: true });
    expect(screen.getByTestId('location-sheet-nowhy')).toHaveTextContent('Nothing written about this one yet.');
  });

  it('says "Ratings are still loading." until then', () => {
    setup({ summary: null, scoresKnown: false });
    expect(screen.getByTestId('location-sheet-nowhy')).toHaveTextContent('Ratings are still loading.');
  });

  it('says an away day was not forecast, impersonally', () => {
    setup({ summary: null, away: true });
    expect(screen.getByTestId('location-sheet-nowhy')).toHaveTextContent('Nothing was forecast for this day — away.');
  });

  it('says nothing about the missing why to a locked reader of a forecast window', () => {
    setup({ summary: null, scoresKnown: true }, { reader: { ...READER, scoresLocked: true } });
    expect(screen.queryByTestId('location-sheet-nowhy')).toBeNull();
  });

  it('says nothing about the missing why for a place outside the sub-regions', () => {
    setup({ summary: null }, { reader: { ...READER, outsidePicks: true } });
    expect(screen.queryByTestId('location-sheet-nowhy')).toBeNull();
  });

  it('still says an away day was not forecast to a locked reader', () => {
    setup({ summary: null, away: true }, { reader: { ...READER, scoresLocked: true } });
    expect(screen.getByTestId('location-sheet-nowhy')).toHaveTextContent('Nothing was forecast for this day — away.');
  });
});

describe('LocationSheetRow — the tide-fit jump and the forecast detail', () => {
  const later = baseRow({
    key: '2026-08-15:SUNRISE', date: '2026-08-15', targetType: 'SUNRISE', dow: 'Sat', dayNum: '15', eventWord: 'Sunrise',
    time: '05:38',
  });
  const day = (date, type, tideAligned) => ({
    date,
    eventSummaries: [{
      targetType: type,
      regions: [],
      window: {
        tideFacts: [{
          locationId: 7, locationName: 'Bamburgh', tideState: 'HIGH', tideAligned, tideFitPhrase: `fit ${date}`,
        }],
      },
    }],
  });

  it('the jump to the next fitting row hands the later row\'s key to onFocusRow', () => {
    const row = baseRow();
    const index = buildTideAlignmentIndex([day('2026-08-14', 'SUNSET', false), day('2026-08-15', 'SUNRISE', true)]);
    const { onFocusRow } = setup({}, {
      tide: { index, scanRows: scanRowsOf([row, later]), want: ['HIGH'], horizonWord: '2 days' },
    });
    const jump = screen.getByTestId('tide-fit-jump');
    expect(jump).toHaveTextContent('Next high water on the light · Sat sunrise 05:38');
    fireEvent.click(jump);
    expect(onFocusRow).toHaveBeenCalledTimes(1);
    expect(onFocusRow).toHaveBeenCalledWith('2026-08-15:SUNRISE');
  });

  it('with no later fit the block says nothing in the sheet\'s own horizon puts the water on the light', () => {
    const index = buildTideAlignmentIndex([day('2026-08-14', 'SUNSET', false)]);
    setup({}, { tide: { index, scanRows: scanRowsOf([baseRow(), later]), want: ['HIGH'], horizonWord: '2 days' } });
    expect(screen.getByTestId('tide-fit-denial'))
      .toHaveTextContent('Nothing in these 2 days puts high water on the light here.');
  });

  it('mounts the forecast detail only while the row is open and has a forecast row', () => {
    const forecast = { lowCloud: 10, targetDate: '2026-08-14', targetType: 'SUNSET', forecastRunAt: '2026-08-14T05:00:00' };
    const location = { id: 7, forecastsByDate: new Map([['2026-08-14', { sunset: forecast }]]) };
    const place = { spot: { id: 7, name: 'Bamburgh' }, location };
    const { rerender } = setup({}, { expanded: false, place });
    expect(screen.queryByTestId('location-sheet-facts')).toBeNull();
    rerender(
      <LocationSheetRow
        row={baseRow()}
        rowIndex={0}
        expanded
        onToggle={vi.fn()}
        onFocusRow={vi.fn()}
        bestKey={null}
        place={place}
        tide={{ index: null, scanRows: [], want: null, horizonWord: '1 day' }}
        eclipseIndex={null}
        reader={READER}
        drive={null}
        warnings={[]}
        warningsHref={null}
      />,
    );
    expect(screen.getByTestId('location-sheet-facts')).toBeInTheDocument();
  });
});
