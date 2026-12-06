import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import {
  HourlySection, SheetFooter, SheetHead, SheetNotes, outsideText,
} from '../components/LocationSheetSections.jsx';
import { useFavouriteUpsell } from '../components/shared/FavouriteToggle.jsx';
import { withFavourites } from './favouritesKit.jsx';

/**
 * The location sheet's head, notes, hourly section and footer (`components/LocationSheetSections.jsx`), rendered on
 * their own with a served-shaped sheet, one case per branch.
 *
 * <p><b>What breaks if these fail:</b> the sheet names the wrong scope badge, tells a reader of a wildlife hide that a
 * place "has no ratings for you", shows the scores door to a reader who is not locked, loses the order of the footer's
 * close-then-move, or a hide with no hourly rows stops saying so.
 */

const sheet = (over = {}) => ({
  name: 'Bamburgh', regionName: 'Northumberland', meta: [], lead: null, rows: [{ key: 'a' }], outsideScope: false,
  outsideLabel: 'Outside your plan', ...over,
});
const READER = { outsidePicks: false, scoresLocked: false };
const HIDE = { hourlyBody: false, hidePending: false };

describe('outsideText', () => {
  it('names the sub-region and the region\'s light when both are served', () => {
    expect(outsideText({ subRegionName: 'Malhamdale', place: 'Malham Cove', regionName: 'The Yorkshire Dales' }))
      .toBe('Malhamdale isn\'t one of your sub-regions, so Malham Cove has no ratings for you. '
        + 'Light times and the forecast for the Yorkshire Dales still show.');
  });

  it('names the place instead when no sub-region is served', () => {
    expect(outsideText({ subRegionName: null, place: 'Malham Cove', regionName: 'Northumberland' }))
      .toBe('Malham Cove isn\'t in one of your sub-regions, so it has no ratings for you. '
        + 'Light times and the forecast for Northumberland still show.');
  });

  it('says only the light with no region', () => {
    expect(outsideText({ subRegionName: 'Malhamdale', place: 'Malham Cove', regionName: null }))
      .toBe('Malhamdale isn\'t one of your sub-regions, so Malham Cove has no ratings for you. Light times still show.');
  });

  it('treats an empty sub-region name as none', () => {
    expect(outsideText({ subRegionName: '', place: 'P', regionName: '' }))
      .toBe('P isn\'t in one of your sub-regions, so it has no ratings for you. Light times still show.');
  });
});

describe('SheetHead', () => {
  function Host(props) {
    const upsell = useFavouriteUpsell();
    return (
      <SheetHead
        sheet={sheet()}
        meta={[]}
        outsidePicks={false}
        favouriteId={7}
        favouriteUpsell={upsell}
        onClose={() => {}}
        {...props}
      />
    );
  }
  const draw = (props = {}) => render(withFavourites(<Host {...props} />));

  it('names the place', () => {
    draw();
    expect(screen.getByTestId('location-sheet-title')).toHaveTextContent('Bamburgh');
  });

  it('prints the meta parts joined by a middle dot, and nothing when there are none', () => {
    const { unmount } = draw({ meta: ['Northumberland', '1h 6min from Newcastle'] });
    expect(screen.getByTestId('location-sheet-meta').textContent).toBe('Northumberland · 1h 6min from Newcastle');
    unmount();
    draw({ meta: [] });
    expect(screen.queryByTestId('location-sheet-meta')).toBeNull();
  });

  it('badges a place outside the sub-regions with its own wording, which wins over the scope badge', () => {
    draw({ outsidePicks: true, sheet: sheet({ outsideScope: true }) });
    const badge = screen.getByTestId('location-sheet-outside');
    expect(badge).toHaveTextContent('Outside your sub-regions');
    expect(badge).toHaveAttribute('data-scope', 'picks');
    expect(screen.getAllByTestId('location-sheet-outside')).toHaveLength(1);
  });

  it('names the scope in the badge for a place outside the planning area', () => {
    draw({ sheet: sheet({ outsideScope: true, outsideLabel: 'Outside your plan' }) });
    const badge = screen.getByTestId('location-sheet-outside');
    expect(badge).toHaveTextContent('Outside your plan');
    expect(badge).not.toHaveAttribute('data-scope');
  });

  it('draws no badge for a place inside the plan', () => {
    draw();
    expect(screen.queryByTestId('location-sheet-outside')).toBeNull();
  });

  it('draws the favourite toggle and a named close button that calls onClose', () => {
    const onClose = vi.fn();
    draw({ onClose });
    expect(screen.getByTestId('location-sheet-favourite')).toBeInTheDocument();
    const close = screen.getByTestId('location-sheet-close');
    expect(close).toHaveAttribute('aria-label', 'Close Bamburgh');
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('SheetNotes', () => {
  const draw = (props = {}) => render(
    <SheetNotes
      sheet={sheet()}
      reader={READER}
      hide={HIDE}
      placeSubRegion={null}
      onOpenSubRegions={null}
      {...props}
    />,
  );

  it('draws the facts row of the place, one span per fact, in order', () => {
    draw({ sheet: sheet({ meta: [{ key: 'a', text: 'Landscape' }, { key: 'b', text: 'Bortle 4' }] }) });
    const row = screen.getByTestId('location-sheet-meta-row');
    expect(within(row).getAllByText(/./).map((el) => el.textContent)).toStrictEqual(['Landscape', 'Bortle 4']);
  });

  it('draws no facts row when none was joined', () => {
    draw();
    expect(screen.queryByTestId('location-sheet-meta-row')).toBeNull();
  });

  it('draws the lead line when the sheet has one', () => {
    draw({ sheet: sheet({ lead: '2 windows at 4★+ in the next 4 days here' }) });
    expect(screen.getByTestId('location-sheet-lead')).toHaveTextContent('2 windows at 4★+ in the next 4 days here');
  });

  it('draws no lead line for a hide, for a place outside the sub-regions, or with none served', () => {
    const lead = sheet({ lead: 'x' });
    const { unmount } = draw({ sheet: lead, hide: { hourlyBody: true, hidePending: false } });
    expect(screen.queryByTestId('location-sheet-lead')).toBeNull();
    unmount();
    const second = draw({ sheet: lead, reader: { outsidePicks: true, scoresLocked: false } });
    expect(screen.queryByTestId('location-sheet-lead')).toBeNull();
    second.unmount();
    draw({ sheet: sheet({ lead: null }) });
    expect(screen.queryByTestId('location-sheet-lead')).toBeNull();
  });

  it('says no forecast has loaded for a sheet with no rows', () => {
    draw({ sheet: sheet({ rows: [] }) });
    expect(screen.getByTestId('location-sheet-empty')).toHaveTextContent('No forecast loaded yet.');
  });

  it('does not say it while the sheet has rows', () => {
    draw();
    expect(screen.queryByTestId('location-sheet-empty')).toBeNull();
  });

  it('does not say it for a hide, which has its own body', () => {
    draw({ sheet: sheet({ rows: [] }), hide: { hourlyBody: true, hidePending: false } });
    expect(screen.queryByTestId('location-sheet-empty')).toBeNull();
  });

  it('says a hide that has not joined its record is loading', () => {
    draw({ hide: { hourlyBody: true, hidePending: true } });
    expect(screen.getByTestId('location-sheet-hide-pending')).toHaveTextContent('Loading this place…');
  });

  it('draws the scores door for a locked reader of a sky sheet with rows', () => {
    draw({ reader: { outsidePicks: false, scoresLocked: true } });
    expect(screen.getByTestId('location-sheet-scores-door')).toBeInTheDocument();
  });

  it('draws no scores door for an open reader, an empty sheet, a hide or a place outside the sub-regions', () => {
    const { unmount } = draw();
    expect(screen.queryByTestId('location-sheet-scores-door')).toBeNull();
    unmount();
    const locked = { outsidePicks: false, scoresLocked: true };
    const a = draw({ reader: locked, sheet: sheet({ rows: [] }) });
    expect(screen.queryByTestId('location-sheet-scores-door')).toBeNull();
    a.unmount();
    const b = draw({ reader: locked, hide: { hourlyBody: true, hidePending: false } });
    expect(screen.queryByTestId('location-sheet-scores-door')).toBeNull();
    b.unmount();
    draw({ reader: { outsidePicks: true, scoresLocked: true } });
    expect(screen.queryByTestId('location-sheet-scores-door')).toBeNull();
  });

  it('draws the outside block with its sentence for a place outside the sub-regions', () => {
    draw({
      reader: { outsidePicks: true, scoresLocked: false },
      placeSubRegion: 'Malhamdale',
      sheet: sheet({ name: 'Malham Cove', regionName: 'The Yorkshire Dales' }),
    });
    expect(screen.getByTestId('location-sheet-outside-block')).toBeInTheDocument();
    expect(screen.getByTestId('location-sheet-outside-text').textContent).toBe(
      'Malhamdale isn\'t one of your sub-regions, so Malham Cove has no ratings for you. '
      + 'Light times and the forecast for the Yorkshire Dales still show.',
    );
  });

  it('drops only the sentence of the outside block for a hide', () => {
    draw({ reader: { outsidePicks: true, scoresLocked: false }, hide: { hourlyBody: true, hidePending: false } });
    expect(screen.getByTestId('location-sheet-outside-block')).toBeInTheDocument();
    expect(screen.queryByTestId('location-sheet-outside-text')).toBeNull();
  });

  it('draws no outside block for a reader whose picks hold the place', () => {
    draw();
    expect(screen.queryByTestId('location-sheet-outside-block')).toBeNull();
  });
});

describe('HourlySection', () => {
  const hourly = (date, time) => ({
    solarEventTime: `${date}T${time}:00`, temperatureCelsius: 12, apparentTemperatureCelsius: 10, windSpeed: 4,
    windDirection: 270, precipitationProbabilityPercent: 10,
  });
  const hide = (entries) => ({ forecastsByDate: new Map(entries) });

  it('says what the place is, and that there is no hourly forecast yet when nothing is served', () => {
    render(<HourlySection sheet={sheet({ rows: [] })} location={hide([])} todayStr="2026-08-14" />);
    expect(screen.getByTestId('location-sheet-hide-note'))
      .toHaveTextContent('Wildlife hide: never scored for sky colour. Its hourly comfort forecast, by day, in UK time.');
    expect(screen.getByTestId('location-sheet-hourly-none')).toHaveTextContent('No hourly forecast yet.');
    expect(screen.queryAllByTestId('location-sheet-hourly-day')).toHaveLength(0);
  });

  it('draws a table for a day with rows and a note for a day the sheet spans with none', () => {
    render(
      <HourlySection
        sheet={sheet({ name: 'Hide', rows: [{ date: '2026-08-15' }] })}
        location={hide([['2026-08-14', { hourly: [hourly('2026-08-14', '08:00')] }]])}
        todayStr="2026-08-14"
      />,
    );
    const days = screen.getAllByTestId('location-sheet-hourly-day');
    expect(days.map((d) => d.dataset.date)).toStrictEqual(['2026-08-14', '2026-08-15']);
    expect(screen.getByRole('table', { name: 'Hourly comfort at Hide, Fri 14 Aug' })).toBeInTheDocument();
    expect(screen.getByTestId('location-sheet-hourly-day-none')).toHaveTextContent('No hourly forecast for this day yet.');
    expect(screen.queryByTestId('location-sheet-hourly-none')).toBeNull();
  });

  it('re-reads the days when the record moves on (a poll brought the hourly rows in)', () => {
    const empty = hide([]);
    const filled = hide([['2026-08-14', { hourly: [hourly('2026-08-14', '08:00')] }]]);
    const { rerender } = render(<HourlySection sheet={sheet({ rows: [] })} location={empty} todayStr="2026-08-14" />);
    expect(screen.queryAllByTestId('location-sheet-hourly-day')).toHaveLength(0);
    rerender(<HourlySection sheet={sheet({ rows: [] })} location={filled} todayStr="2026-08-14" />);
    expect(screen.getAllByTestId('location-sheet-hourly-day').map((d) => d.dataset.date)).toStrictEqual(['2026-08-14']);
  });

  it('draws no table for a record with no per-date map', () => {
    render(<HourlySection sheet={sheet({ rows: [] })} location={null} todayStr="2026-08-14" />);
    expect(screen.getByTestId('location-sheet-hourly-none')).toBeInTheDocument();
  });
});

describe('SheetFooter', () => {
  const handoff = { date: '2026-08-15', targetType: 'SUNRISE', label: 'Tomorrow Sunrise' };
  const draw = (props = {}) => {
    const handlers = { onClose: vi.fn(), onPlanFrom: vi.fn(), onShowOnMap: vi.fn() };
    render(
      <SheetFooter
        name="Bamburgh"
        planFrom={null}
        handoff={handoff}
        {...handlers}
        {...props}
      />,
    );
    return handlers;
  };

  it('offers "Plan from" with its glyphs hidden, and closes the sheet BEFORE moving the origin', () => {
    const order = [];
    const onClose = vi.fn(() => order.push('close'));
    const onPlanFrom = vi.fn(() => order.push('plan'));
    draw({ planFrom: { name: 'Northumberland', reason: 'unused' }, onClose, onPlanFrom });
    const button = screen.getByTestId('location-sheet-plan');
    expect(button).toHaveTextContent('◎ Plan from Northumberland ›');
    expect(button.textContent).toBe('◎ Plan from Northumberland ›');
    expect(within(button).getByText('◎')).toHaveAttribute('aria-hidden', 'true');
    expect(within(button).getByText('›')).toHaveAttribute('aria-hidden', 'true');
    fireEvent.click(button);
    expect(order).toStrictEqual(['close', 'plan']);
    expect(onPlanFrom).toHaveBeenCalledWith();
  });

  it('states the reason as a sentence, never a dead control, when the shell gave no way to move the origin', () => {
    draw({ planFrom: { name: 'Northumberland', reason: 'Already your base' }, onPlanFrom: null });
    expect(screen.getByTestId('location-sheet-plan-note')).toHaveTextContent('Already your base');
    expect(screen.queryByTestId('location-sheet-plan')).toBeNull();
  });

  it('draws nothing about the origin when the place has no region record', () => {
    draw({ planFrom: null });
    expect(screen.queryByTestId('location-sheet-plan')).toBeNull();
    expect(screen.queryByTestId('location-sheet-plan-note')).toBeNull();
  });

  it('names the window the map opens on, and opens it on (date, event type, place name)', () => {
    const { onShowOnMap } = draw();
    const button = screen.getByTestId('location-sheet-map');
    expect(button).toHaveTextContent('Show on map: Tomorrow Sunrise ›');
    expect(button.textContent).toBe('Show on map: Tomorrow Sunrise ›');
    expect(within(button).getByText('›')).toHaveAttribute('aria-hidden', 'true');
    fireEvent.click(button);
    expect(onShowOnMap).toHaveBeenCalledTimes(1);
    expect(onShowOnMap).toHaveBeenCalledWith('2026-08-15', 'SUNRISE', 'Bamburgh');
  });

  it('says the map opens once the forecast loads when there is no window to open', () => {
    draw({ handoff: null });
    expect(screen.getByTestId('location-sheet-nomap')).toHaveTextContent('The map opens once the forecast loads.');
    expect(screen.queryByTestId('location-sheet-map')).toBeNull();
  });

  it('says the same when the shell holds no map door, rather than a button that calls nothing', () => {
    draw({ onShowOnMap: undefined });
    expect(screen.getByTestId('location-sheet-nomap')).toBeInTheDocument();
    expect(screen.queryByTestId('location-sheet-map')).toBeNull();
  });
});
