/**
 * A 5 told and drawn on each surface, for the four kinds of window (night-words-plan.md, "Tests"): an aurora night, an astro
 * night (never a Standout, N10), a past sunset (stars) and a sunset to come. The place card, the Regions menu, the
 * window menu, the aurora banner and the pill have their pins in their own files.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BestRating } from '../components/AuroraBannerParts.jsx';
import FiltersPopover from '../components/map/FiltersPopover.jsx';
import MarkKey from '../components/map/MarkKey.jsx';
import { LocationChip } from '../components/map/MapLabelChips.jsx';
import { MapPeekWindowsSection, OtherWindowValue } from '../components/map/MapPeekSheet.jsx';
import RegionsJump from '../components/map/RegionsJump.jsx';
import { nightPillName } from '../components/map/windowControlModel.js';
import { findPickRelaxation } from '../utils/mapDoorPlans.js';
import { tipRatingLine } from '../utils/mapLabelLayout.js';
import { speaksWords } from '../utils/ratingFace.js';
import { auroraRampHex } from '../utils/auroraRamp.js';
import { rampForKind } from '../utils/kindRamp.js';
import { rampFor } from '../utils/scoreRamp.js';
import { STANDOUT_WORD, VERDICT_WORDS } from '../utils/verdictWords.js';

const { WORTH_IT } = VERDICT_WORDS;
const STANDOUT_SPOKEN = `${WORTH_IT}, ${STANDOUT_WORD}`;

const FIVES = [
  {
    name: 'an aurora night', eventType: 'AURORA', past: false, said: STANDOUT_SPOKEN, mark: 'standout',
  },
  {
    name: 'an astro night', eventType: 'ASTRO', past: false, said: WORTH_IT, mark: 'worth-it',
  },
  {
    name: 'a past sunset', eventType: 'SUNSET', past: true, said: '5 stars', mark: null,
  },
  {
    name: 'a sunset to come', eventType: 'SUNSET', past: false, said: STANDOUT_SPOKEN, mark: 'standout',
  },
];

/** Spread, so that a11y lint does not read the account's role as an ARIA one. */
const PRO = { role: 'PRO_USER' };

const markIn = (node) => node.querySelector('svg[data-mark]')?.getAttribute('data-mark') ?? null;
const colourIn = (node) => node.querySelector('svg[data-mark]').style.color;

/** A rating's colour on a window of this kind, as the DOM writes it: named from the ramps, never from rampForKind. */
function inkOf(eventType, rating) {
  const probe = document.createElement('i');
  probe.style.color = eventType === 'AURORA' ? auroraRampHex(rating) : rampFor('dark').hex(rating);
  return probe.style.color;
}

describe.each(FIVES)('a 5 on $name', ({
  eventType, past, said, mark,
}) => {
  const words = speaksWords({ eventType, past });

  it('is named so on a map label, with the mark that goes with it', () => {
    render(
      <LocationChip
        spot={{ name: 'Kielder', id: 1, rating: 5 }}
        refCallback={() => {}}
        style={{}}
        words={words}
        eventType={eventType}
        rampHex={rampForKind(eventType, 'dark').hex}
      />,
    );
    const chip = screen.getByTestId('map-label-chip');
    expect(chip).toHaveAccessibleName(past ? 'Kielder, 5 star' : `Kielder, ${said}`);
    expect(markIn(chip)).toBe(mark);
    if (mark) expect(colourIn(chip)).toBe(inkOf(eventType, 5));
    if (past) expect(chip).toHaveTextContent('5★');
    else expect(chip).not.toHaveTextContent('★');
  });

  it('is said so on the label\'s hover tip', () => {
    const line = tipRatingLine({ rating: 5 }, 'Tonight', words, eventType);
    expect(line).toBe(past ? `Tonight · 5★ ${WORTH_IT}` : `Tonight · ${said}`);
  });
});

describe.each(FIVES.filter((five) => five.eventType !== 'SUNSET'))('a 5 on $name, a night surface', ({
  eventType, said, mark,
}) => {
  const kind = eventType === 'AURORA' ? 'aur' : 'astro';
  const night = {
    id: kind, kind, eventType, dayLabel: 'Tonight', label: 'Tonight', time: '22:00', scored: true, bestRating: 5,
  };

  it('is the word in the pill\'s name', () => {
    expect(nightPillName(night, false)).toContain(`best ${said}`);
  });

  it('is the word and mark on the phone\'s other window', () => {
    render(<OtherWindowValue row={night} />);
    const value = screen.getByTestId('wf-map-peek-other-best');
    expect(value).toHaveTextContent(`best ${said}`);
    expect(value).not.toHaveTextContent('★');
    expect(markIn(value)).toBe(mark);
    expect(colourIn(value)).toBe(inkOf(eventType, 5));
  });

  it('is the word and mark in the phone sheet\'s window row', () => {
    render(<MapPeekWindowsSection heading="H" rows={[night]} verdicts={new Map()} onSelect={vi.fn()} />);
    const best = screen.getByTestId('wf-map-peek-wr-best-of-night');
    expect(best).toHaveTextContent(`best ${said}`);
    expect(markIn(best)).toBe(mark);
    expect(colourIn(best)).toBe(inkOf(eventType, 5));
  });

  it('is the word and mark in the Regions menu', () => {
    render(
      <RegionsJump
        open
        onOpenChange={vi.fn()}
        onSelectRegion={vi.fn()}
        words
        eventType={eventType}
        rows={[{ name: 'North East', driveMinutes: 35, beyondArea: false, bestRating: 5 }]}
      />,
    );
    const row = screen.getByTestId('wf-jump-row');
    expect(row).toHaveTextContent(`best ${said}`);
    expect(markIn(row)).toBe(mark);
    expect(colourIn(row)).toBe(inkOf(eventType, 5));
  });

  it('is kept by the "Worth it" filter, which Find names when it lifts it', () => {
    const relaxation = findPickRelaxation({ id: 1, name: 'Kielder', regionName: 'North East' }, {
      rating: 3,
      minStars: 4,
      words: speaksWords({ eventType }),
      activeTypeFilters: new Set(),
      darkSkyFilter: false,
      effectiveDriveTimeFilter: 0,
      driveMinutesFor: () => null,
      heatArea: false,
      heat: null,
    });
    expect(relaxation.relaxed).toEqual([`the ${WORTH_IT} filter`]);
  });
});

describe('the key and the filter on a night', () => {
  it.each([
    ['AURORA', [[STANDOUT_WORD, 5], [WORTH_IT, 4], [VERDICT_WORDS.MAYBE, 3], [VERDICT_WORDS.STAND_DOWN, 2]]],
    ['ASTRO', [[WORTH_IT, 4], [VERDICT_WORDS.MAYBE, 3], [VERDICT_WORDS.STAND_DOWN, 2]]],
    ['SUNSET', [[STANDOUT_WORD, 5], [WORTH_IT, 4], [VERDICT_WORDS.MAYBE, 3], [VERDICT_WORDS.STAND_DOWN, 2]]],
  ])('lists the marks a %s window can draw, each in that window\'s colour', (eventType, rows) => {
    render(<MarkKey eventType={eventType} />);
    const items = [...screen.getByTestId('wf-legend-marks').children];
    expect(items.map((item) => item.textContent)).toEqual(rows.map(([label]) => label));
    expect(items.map(colourIn)).toEqual(rows.map(([, rating]) => inkOf(eventType, rating)));
  });

  it.each(['AURORA', 'ASTRO'])('draws the floors\' marks in the colours of an %s window', (eventType) => {
    render(
      <FiltersPopover
        open
        onOpenChange={vi.fn()}
        words
        eventType={eventType}
        minStars={3}
        onSelectMinStars={vi.fn()}
        activeTypeFilters={new Set()}
        onToggleType={vi.fn()}
        subjectChips={[]}
        seasonalFeatures={[]}
        {...PRO}
        driveTimeFilter={0}
        onSelectDriveTime={vi.fn()}
        darkSkyFilter={false}
        onToggleDarkSky={vi.fn()}
        hasHome
        activeCount={0}
        filteredCount={4}
        scopeCount={4}
        onClearAll={vi.fn()}
      />,
    );
    expect(colourIn(screen.getByTestId('star-filter-3'))).toBe(inkOf(eventType, 3));
    expect(colourIn(screen.getByTestId('star-filter-4'))).toBe(inkOf(eventType, 4));
  });
});

describe('the aurora banner\'s best rating', () => {
  it.each([[5, 'standout'], [4, 'worth-it'], [2, 'poor']])('draws a %i in the aurora ramp', (rating, mark) => {
    const { container } = render(<BestRating rating={rating} />);
    expect(markIn(container)).toBe(mark);
    expect(colourIn(container)).toBe(inkOf('AURORA', rating));
  });
});
