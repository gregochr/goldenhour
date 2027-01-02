/** "Highlights" on the place card (place-highlights-plan.md S3). Places and seasons are invented. */
import {
  describe, it, expect, vi, beforeEach,
} from 'vitest';
import {
  act, fireEvent, render, screen, within,
} from '@testing-library/react';
import { SeasonsProvider } from '../context/SeasonsContext.jsx';
import PlaceHighlights from '../components/map/place/PlaceHighlights.jsx';
import { fetchSeasons } from '../api/seasons.js';

vi.mock('../api/seasons.js', () => ({ fetchSeasons: vi.fn() }));

/** A code and an icon the client has never seen. */
const SEASON = {
  code: 'MOSSFORTNIGHT', label: 'Moss fortnight', icon: 'toadstool', when: 'Mid-April to early May', reported: null,
  windows: [{ start: '2026-04-10', end: '2026-05-05' }],
};
const PLACE = {
  seasons: [{ code: 'MOSSFORTNIGHT', note: 'Best by the north gate' }], knownFor: 'Still water at dawn',
};
const EVENT = { kind: 'solar', past: false, date: '2026-04-15' };

beforeEach(() => {
  fetchSeasons.mockResolvedValue([SEASON]);
});

async function mount(props = {}) {
  await act(async () => {
    render(<SeasonsProvider><PlaceHighlights location={PLACE} event={EVENT} {...props} /></SeasonsProvider>);
  });
}
const block = () => screen.queryByTestId('map-callout-highlights');

describe('PlaceHighlights', () => {
  it('draws a season the client has never seen, its dates, note and what the place is known for', async () => {
    await mount();

    expect(block()).toHaveAccessibleName('Highlights');
    const row = within(block()).getByTestId('map-callout-highlight');
    expect(row).toHaveTextContent('Moss fortnightMid-April to early MayBest by the north gate');
    expect(row.querySelector('[data-icon]')).toHaveAttribute('data-icon', 'flower');
    expect(screen.getByTestId('map-callout-known-for')).toHaveTextContent('Known for: Still water at dawn');
  });

  it('says the usual dates, and the served report on a line of its own under them', async () => {
    fetchSeasons.mockResolvedValue([{ ...SEASON, reported: 'Began on 12 April this year' }]);
    await mount();

    const lines = within(screen.getByTestId('map-callout-highlight')).getAllByRole('paragraph')
      .map((line) => line.textContent);
    expect(lines).toEqual([
      'Moss fortnight', 'Mid-April to early May', 'Began on 12 April this year', 'Best by the north gate',
    ]);
  });

  it('leaves out a season that is not on at the window\'s date, keeping Known for', async () => {
    await mount({ event: { ...EVENT, date: '2026-05-06' } });

    expect(screen.queryByTestId('map-callout-highlight')).toBeNull();
    expect(screen.getByTestId('map-callout-known-for')).toBeInTheDocument();
  });

  it('uses the UK date of the clock when there is no window', async () => {
    await mount({ event: null, now: new Date('2026-04-20T12:00:00Z') });

    expect(screen.getByTestId('map-callout-highlight')).toBeInTheDocument();
  });

  it.each([
    ['a past window', { event: { ...EVENT, past: true } }],
    ['an aurora night', { event: { ...EVENT, kind: 'aur' } }],
    ['a place with nothing to say', { location: {} }],
    ['blank words and no season', { location: { seasons: [], knownFor: '   ' } }],
  ])('draws nothing on %s', async (_name, props) => {
    await mount(props);

    expect(block()).toBeNull();
  });

  it('shows no season, and still Known for, when the list cannot be read', async () => {
    fetchSeasons.mockRejectedValue(new Error('down'));
    await mount();

    expect(screen.queryByTestId('map-callout-highlight')).toBeNull();
    expect(screen.getByTestId('map-callout-known-for')).toBeInTheDocument();
  });
});

/** A Lite reader's row: the server has emptied both and marked it. */
const LOCKED = { seasons: [], knownFor: null, highlightsLocked: true };

describe('PlaceHighlights for a reader without Pro', () => {
  it('draws one Pro door and none of the block', async () => {
    await mount({ location: LOCKED });

    expect(block()).toBeNull();
    const trigger = screen.getByTestId('wf-highlights-upsell-trigger');
    expect(trigger).toHaveAccessibleName('Highlights Pro');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('wf-highlights-upsell-popover')).toBeNull();
  });

  it('says what Pro shows when opened, with no upgrade control', async () => {
    await mount({ location: LOCKED });
    fireEvent.click(screen.getByTestId('wf-highlights-upsell-trigger'));

    const popover = screen.getByTestId('wf-highlights-upsell-popover');
    expect(popover).toHaveAccessibleName('Highlights');
    expect(popover).toHaveAccessibleDescription(
      'See what a place is known for, and when something special is in season there, '
      + 'such as bluebells or autumn colour.',
    );
    expect(within(popover).queryByRole('link')).toBeNull();
    expect(within(popover).getAllByRole('button').map((b) => b.textContent)).toEqual(['Not now']);
  });

  it.each([
    ['a past window', { event: { ...EVENT, past: true } }],
    ['an aurora night', { event: { ...EVENT, kind: 'aur' } }],
    ['a place without the flag and nothing to say', { location: { seasons: [], knownFor: null } }],
  ])('draws no door on %s', async (_name, props) => {
    await mount({ location: LOCKED, ...props });

    expect(screen.queryByTestId('map-callout-highlights-door')).toBeNull();
    expect(block()).toBeNull();
  });
});
