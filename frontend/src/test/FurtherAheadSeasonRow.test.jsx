import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import FamilyTile from '../components/shared/FamilyTile.jsx';
import WindowComingUpEntry from '../components/WindowComingUpEntry.jsx';
import { buildEntryView, chipCounts, buildChronology } from '../utils/comingUpFeed.js';

const TODAY = '2026-08-09';

/** A season's row as `GET /api/almanac` serves it: an invented season the client has never heard of. */
const season = (over = {}) => ({
  id: 'season:example-bloom:2026-08-04:2026-09-15',
  type: 'season',
  startDate: '2026-08-04',
  endDate: '2026-09-15',
  enteredWindow: '2026-08-08',
  kind: 'ALMANAC',
  family: 'season',
  title: 'Example Bloom',
  detail: 'Began on 4 August this year. Usually at its best from mid-August to mid-September.',
  prose: 'Began on 4 August this year. Usually at its best from mid-August to mid-September.',
  meta: { icon: 'sprig', season: 'example-bloom', reported: 'true' },
  facts: [],
  action: null,
  bits: 6.9,
  ...over,
});

const draw = (over) => render(
  <WindowComingUpEntry
    entry={buildEntryView(season(over), TODAY, '2026-08-01', ['2026-08-09'])}
    onGoToPlan={() => {}}
    onShowOnMap={() => {}}
    todayStr={TODAY}
    open
  />,
);

describe("a season's row in Further ahead", () => {
  it('draws the served name, words and icon, in the season family', () => {
    draw();
    expect(screen.getByTestId('coming-up-title')).toHaveTextContent('Example Bloom');
    expect(screen.getByTestId('coming-up-prose')).toHaveTextContent('Began on 4 August this year. Usually at its best from mid-August to mid-September.');
    const tile = screen.getByTestId('coming-up-tile');
    expect(tile).toHaveAttribute('data-family', 'season');
    expect(tile.querySelector('svg')).toHaveAttribute('data-icon', 'sprig');
  });

  it('says "now" on a season under way only when it was reported', () => {
    const { unmount } = draw();
    expect(screen.getByTestId('coming-up-countdown')).toHaveTextContent('now');
    unmount();
    for (const startDate of ['2026-08-04', TODAY]) {
      const usual = draw({ startDate, meta: { icon: 'sprig', season: 'example-bloom' } });
      expect(screen.queryByTestId('coming-up-countdown')).toBeNull();
      usual.unmount();
    }
  });

  it('counts down to a season still to start, reported or not', () => {
    draw({ startDate: '2026-08-12', meta: { icon: 'sprig', season: 'example-bloom' } });
    expect(screen.getByTestId('coming-up-countdown')).toHaveTextContent('in 3 days');
  });

  it('draws the flower for an icon key it does not know, or none', () => {
    for (const icon of ['cactus', undefined]) {
      const { container, unmount } = render(<FamilyTile family="season" icon={icon} />);
      expect(container.querySelector('svg')).toHaveAttribute('data-icon', 'flower');
      unmount();
    }
  });

  it('has no New tag, no "In next 4 days", no door and no watch control', () => {
    draw();
    expect(screen.queryByTestId('coming-up-new-flag')).toBeNull();
    expect(screen.queryByTestId('coming-up-tag-next4')).toBeNull();
    expect(screen.queryByTestId('coming-up-action')).toBeNull();
    expect(screen.queryByTestId('coming-up-day-chips')).toBeNull();
    expect(screen.queryByRole('button', { name: /watch/i })).toBeNull();
  });

  it('is listed under All, with no filter chip of its own', () => {
    const chips = chipCounts({ fixed: 1, forecast: 0, byFamily: { season: 1 } });
    expect(chips.map((c) => c.id)).toEqual(['all', 'coastal', 'night-sky', 'sun-moon', 'air-dust']);
    expect(chips.filter((c) => c.count > 0).map((c) => c.id)).toEqual(['all']);
    expect(buildChronology([season()], TODAY, 'all', null, null)).toHaveLength(1);
    expect(buildChronology([season()], TODAY, 'coastal', null, null)).toHaveLength(0);
  });
});
