/**
 * The pull-down's block (Fell F5e, docs/engineering/screen-spec.md §6.4): the served blue and golden hour, "Also this
 * window" (the topic chips and the big-seas line with its High-water buttons) and, on the phone, the origin.
 *
 * <p><b>What breaks if these fail:</b> the light facts lose their words or their place line, a chip stops toggling
 * (`aria-pressed`), a High-water time stops jumping to its window with its announcement, or an empty block draws a
 * heading with nothing under it.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { setRewind } from '../utils/rewind.js';
import MapPulldownBlock, { pulldownHasContent } from '../components/map/MapPulldownBlock.jsx';
import {
  SATURDAY, SUNDAY, THURSDAY_MORNING, weekEvents,
} from './bigSeasFixtures.js';

const EVENTS = weekEvents();
const SUNRISE = EVENTS.find((r) => r.id === 'solar:2026-10-24:SUNRISE');
const LIGHT = {
  place: null,
  atBest: true,
  windows: [{ label: 'blue', range: '07:43–08:27' }, { label: 'golden', range: '08:27–09:38' }],
};
const KING = {
  type: 'KING_TIDE', name: 'King tide', glyph: '🌊', colour: '#6CC3E0',
  where: '66 coastal', label: 'King tide, 66 coastal places', wholeSky: false, bigSeas: false,
};
const NO_SEAS = {
  bigSeas: [], evRow: SUNRISE, events: EVENTS, onSelectEv: vi.fn(), hwTicks: [], onSelectHw: vi.fn(),
};
const SEAS = { ...NO_SEAS, bigSeas: [SATURDAY, SUNDAY] };
const TICKS = [
  {
    date: '2026-10-24', dow: 'Sat', time: '16:58', row: SUNRISE, current: false,
  },
  {
    date: '2026-10-25', dow: 'Sun', time: '17:40', row: SUNRISE, current: true,
  },
];
const topics = (extra = {}) => ({
  chips: [KING], selectedType: null, onToggle: vi.fn(), ...extra,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(THURSDAY_MORNING);
});
afterEach(() => {
  setRewind(null);
  vi.useRealTimers();
});

describe('MapPulldownBlock: the light', () => {
  it('names the served blue and golden hour, with the golden class on the second', () => {
    render(<MapPulldownBlock light={LIGHT} topics={topics({ chips: [] })} bigSeas={NO_SEAS} />);
    expect(screen.getByTestId('wf-pulldown-light-blue')).toHaveTextContent('Blue hour 07:43–08:27');
    expect(screen.getByTestId('wf-pulldown-light-golden')).toHaveTextContent('Golden hour 08:27–09:38');
    expect(screen.getByTestId('wf-pulldown-light-golden')).toHaveClass('wf-pd-golden');
    expect(screen.queryByTestId('wf-pulldown-light-place')).toBeNull();
    expect(screen.queryByTestId('wf-pulldown-also')).toBeNull();
  });

  it('says where the light is when it is not at the best place', () => {
    render(
      <MapPulldownBlock
        light={{ ...LIGHT, place: 'Bamburgh', atBest: false }}
        topics={topics({ chips: [] })}
        bigSeas={NO_SEAS}
      />,
    );
    expect(screen.getByTestId('wf-pulldown-light-place')).toHaveTextContent('At Bamburgh');
  });
});

describe('MapPulldownBlock: Also this window', () => {
  it('a chip toggles its topic: aria-pressed follows the selection and a press calls onToggle', () => {
    const t = topics();
    const { rerender } = render(<MapPulldownBlock light={null} topics={t} bigSeas={NO_SEAS} />);
    expect(screen.getByRole('heading', { name: 'Also this window' })).toBeInTheDocument();
    const chip = screen.getByTestId('wf-topic-chip-KING_TIDE');
    expect(chip).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(chip);
    expect(t.onToggle).toHaveBeenCalledWith('KING_TIDE');
    rerender(<MapPulldownBlock light={null} topics={{ ...t, selectedType: 'KING_TIDE' }} bigSeas={NO_SEAS} />);
    expect(screen.getByTestId('wf-topic-chip-KING_TIDE')).toHaveAttribute('aria-pressed', 'true');
  });

  it('a High-water time jumps to its window with the announcement; the current one does nothing', () => {
    const onSelectHw = vi.fn();
    render(<MapPulldownBlock light={null} topics={topics({ chips: [] })} bigSeas={{ ...SEAS, hwTicks: TICKS, onSelectHw }} />);
    fireEvent.click(screen.getByTestId('wf-big-seas-hw-2026-10-24'));
    expect(onSelectHw).toHaveBeenCalledWith(SUNRISE, 'Window moved to Sat high water 16:58');
    const current = screen.getByTestId('wf-big-seas-hw-2026-10-25');
    expect(current).toHaveAttribute('aria-current', 'true');
    expect(current).toHaveAttribute('data-current', 'true');
    fireEvent.click(current);
    expect(onSelectHw).toHaveBeenCalledTimes(1);
  });

  it('draws no High-water group when there are no ticks', () => {
    render(<MapPulldownBlock light={null} topics={topics({ chips: [] })} bigSeas={SEAS} />);
    expect(screen.getByTestId('wf-big-seas')).toBeInTheDocument();
    expect(screen.queryByTestId('wf-big-seas-hw')).toBeNull();
  });
});

describe('MapPulldownBlock: the origin and the empty block', () => {
  it('draws the origin row and reports a press inside it', () => {
    const onOriginPress = vi.fn();
    render(
      <MapPulldownBlock
        light={null}
        topics={topics({ chips: [] })}
        bigSeas={NO_SEAS}
        origin={<button type="button">From Home</button>}
        onOriginPress={onOriginPress}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'From Home' }));
    expect(onOriginPress).toHaveBeenCalledTimes(1);
  });

  it('draws nothing, and pulldownHasContent says so, when every part is empty', () => {
    const parts = {
      light: null, topics: topics({ chips: [] }), bigSeas: NO_SEAS, origin: null,
    };
    const { container } = render(<MapPulldownBlock {...parts} />);
    expect(container).toBeEmptyDOMElement();
    expect(pulldownHasContent(parts)).toBe(false);
  });

  it('pulldownHasContent is true for any one part', () => {
    const empty = {
      light: null, topics: topics({ chips: [] }), bigSeas: NO_SEAS, origin: null,
    };
    expect(pulldownHasContent({ ...empty, light: LIGHT })).toBe(true);
    expect(pulldownHasContent({ ...empty, topics: topics() })).toBe(true);
    expect(pulldownHasContent({ ...empty, bigSeas: SEAS })).toBe(true);
    expect(pulldownHasContent({ ...empty, origin: <span>x</span> })).toBe(true);
  });
});

describe('MapPulldownBlock: the tide-at-the-light line', () => {
  const DETAIL = {
    type: 'KING_TIDE', sunWord: 'Fri', eventTime: '08:22', align: 'HW', kindWord: 'High', time: '08:40', gap: '18 min after', height: '4.9 m', station: 'Whitby',
  };

  it('draws the served pieces under the chips, and counts as content on its own', () => {
    render(<MapPulldownBlock light={null} topics={topics({ chips: [] })} bigSeas={NO_SEAS} tideDetail={DETAIL} />);
    const line = screen.getByTestId('wf-pulldown-tide-detail');
    expect(line).toHaveTextContent('Fri 08:22 · High water 08:40, 18 min after · 4.9 m · Whitby');
    expect(line).toHaveAttribute('data-align', 'HW');
    expect(pulldownHasContent({
      light: null, topics: topics({ chips: [] }), bigSeas: NO_SEAS, origin: null, tideDetail: DETAIL,
    })).toBe(true);
  });

  it('a mid-tide window says so, with its kind and gap when served', () => {
    render(
      <MapPulldownBlock
        light={null}
        topics={topics({ chips: [] })}
        bigSeas={NO_SEAS}
        tideDetail={{ ...DETAIL, align: null, height: null, station: null }}
      />,
    );
    const line = screen.getByTestId('wf-pulldown-tide-detail');
    expect(line).toHaveTextContent('Fri 08:22 · mid tide · High water 08:40, 18 min after');
    expect(line).toHaveAttribute('data-align', 'mid');
  });
});
