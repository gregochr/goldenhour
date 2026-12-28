/** The ✓ of a planned place (plan-a-shoot-plan.md §4): on the card's window row and the map's labels, with words. */
import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, renderHook, screen } from '@testing-library/react';
import TripPlanStrip from '../components/plan/TripPlanStrip.jsx';
import PlaceWindowRow from '../components/map/place/PlaceWindowRow.jsx';
import { LocationChip } from '../components/map/MapLabelChips.jsx';
import { StoodLabel } from '../components/map/MapLabelItems.jsx';
import { OFF_TRIP_PLANS, TripPlanContext } from '../context/TripPlanContext.jsx';
import usePlannedNames from '../hooks/usePlannedNames.js';
import { SCORES_UPSELL_BODY } from '../components/shared/ProUpsell.jsx';
import { askWindow } from '../utils/tripPlanTime.js';
import { howWasWords } from '../utils/tripPlanWords.js';
import { checkBackWords } from '../utils/tripPlanPageWords.js';

const cell = (date, eventType, current = false) => ({
  row: { id: `solar:${date}:${eventType}`, kind: 'solar', date, eventType },
  state: 'rating',
  text: '4★',
  spoken: '4 stars',
  current,
  best: false,
});

const plans = {
  ...OFF_TRIP_PLANS,
  plans: [{ date: '2026-05-10', type: 'SUNRISE', locationIds: [1] }],
  isPlanned: (date, type, id) => date === '2026-05-10' && type === 'SUNRISE' && id === 1,
};
const Planned = ({ children }) => <TripPlanContext.Provider value={plans}>{children}</TripPlanContext.Provider>;

describe('the strip that asks how it was', () => {
  it.each([
    ['trip-plan-strip', 'trip-plan-not-now'],
    ['map-trip-plan-strip', 'map-trip-plan-not-now'],
  ])('%s carries its own "Not now"', (testId, notNow) => {
    render(<TripPlanStrip line1="Question" line2="Hint" onOpen={() => {}} onNotNow={() => {}} testId={testId} />);
    expect(screen.getByTestId(testId)).toHaveTextContent('Question');
    expect(screen.getByTestId(notNow)).toHaveAccessibleName('Not now');
  });
});

describe('the card window row', () => {
  it('marks the planned window only, and says so', () => {
    render(
      <PlaceWindowRow
        cells={[cell('2026-05-10', 'SUNRISE', true), cell('2026-05-10', 'SUNSET')]}
        locationId={1}
        onPick={() => {}}
      />,
      { wrapper: Planned },
    );
    const [planned, other] = screen.getAllByTestId('map-callout-window');
    expect(planned).toHaveAccessibleName(/4 stars, in your plan$/);
    expect(planned.querySelector('[data-testid="map-callout-planned"]')).toHaveTextContent('✓');
    // On the day's own line, so the row is no taller for it (screen-spec.md).
    expect(planned.querySelector('.wf-pw-day [data-testid="map-callout-planned"]')).not.toBeNull();
    expect(other).not.toHaveAccessibleName(/in your plan/);
    expect(screen.getAllByTestId('map-callout-planned')).toHaveLength(1);
  });

  it('marks nothing for another place', () => {
    render(<PlaceWindowRow cells={[cell('2026-05-10', 'SUNRISE', true)]} locationId={2} onPick={() => {}} />, {
      wrapper: Planned,
    });
    expect(screen.queryByTestId('map-callout-planned')).not.toBeInTheDocument();
  });
});

describe('the map labels', () => {
  const spot = { id: 1, name: 'Sample Tor', rating: 4 };
  const chip = (planned) => (
    <LocationChip spot={spot} refCallback={() => {}} style={{}} rampHex={() => '#000000'} planned={planned} />
  );

  it('carries ✓ and the words on a planned place', () => {
    render(chip(true));
    expect(screen.getByTestId('map-label-chip')).toHaveAccessibleName('Sample Tor, 4 star, in your plan');
    expect(screen.getByTestId('planned-mark')).toHaveTextContent('✓');
  });

  it('carries neither on another', () => {
    render(chip(false));
    expect(screen.getByTestId('map-label-chip')).toHaveAccessibleName('Sample Tor, 4 star');
    expect(screen.queryByTestId('planned-mark')).not.toBeInTheDocument();
  });

  it('carries both on a planned place that is stood down', () => {
    render(
      <StoodLabel
        place={{ key: 'k', name: 'Sample Tor', reason: 'Low cloud' }}
        refCallback={() => {}}
        style={{}}
        planned
        onPress={() => {}}
      />,
    );
    expect(screen.getByTestId('map-label-stood')).toHaveAccessibleName(/, in your plan$/);
    expect(screen.getByTestId('planned-mark')).toBeInTheDocument();
  });

  const names = (event) => renderHook(() => usePlannedNames(
    [{ id: 1, name: 'Sample Tor' }, { id: 2, name: 'Invented Pool' }], event,
  ), { wrapper: Planned }).result.current;

  it('names the planned places of the window on screen', () => {
    expect([...names({ kind: 'solar', date: '2026-05-10', eventType: 'SUNRISE' })]).toEqual(['Sample Tor']);
  });

  it('names none for another window or a night', () => {
    expect(names({ kind: 'solar', date: '2026-05-10', eventType: 'SUNSET' })).toBeNull();
    expect(names({ kind: 'aur', date: '2026-05-10', eventType: 'SUNRISE' })).toBeNull();
    expect(names(null)).toBeNull();
  });
});

describe('the words and times', () => {
  it.each([
    ['today', '2026-05-10T12:45:00Z', '2026-05-10T08:00:00Z', '13:45 today'],
    ['tomorrow', '2026-05-10T04:10:00Z', '2026-05-09T12:00:00Z', '05:10 tomorrow'],
    ['a later day', '2026-05-13T12:45:00Z', '2026-05-10T08:00:00Z', '13:45 on Wed'],
    ['the evening before the event', '2026-05-09T19:40:00Z', '2026-05-07T12:00:00Z', '20:40 on Sat'],
    ['BST past midnight, still the day before in UTC', '2026-05-10T23:30:00Z', '2026-05-10T12:00:00Z', '00:30 tomorrow'],
    ['now past UK midnight in BST', '2026-05-10T04:10:00Z', '2026-05-09T23:30:00Z', '05:10 today'],
  ])('says when to check back, naming %s', (_, at, now, when) => {
    expect(checkBackWords(Date.parse(at), new Date(now)))
      .toBe(`Check back from about ${when} for the latest forecast before you set off.`);
  });

  it('asks in the words of the event', () => {
    expect(howWasWords('SUNRISE')).toStrictEqual({
      question: "How was this morning's sunrise?",
      hint: 'If you went, rate the place you chose',
      which: 'Which one did you go to?',
    });
    expect(howWasWords('SUNSET').question).toBe("How was this evening's sunset?");
  });

  it('adds comparing places to what Pro offers on the card', () => {
    expect(SCORES_UPSELL_BODY).toBe('See how promising the colour and light look at each location, with an explanation '
      + 'of why. You can also see how the forecast has changed and compare a few places before heading out.');
  });

  const at = (iso) => Date.parse(iso);
  const window = (type, ...events) => askWindow(
    { date: '2026-05-10', type }, events.map((iso) => ({ eventMs: iso && at(iso) })),
  );

  it('asks from 30 minutes after the latest event until noon, or 22:00', () => {
    expect(window('SUNRISE', '2026-05-10T04:00:00Z', '2026-05-10T04:02:00Z')).toStrictEqual({
      fromMs: at('2026-05-10T04:32:00.001Z'), untilMs: at('2026-05-10T11:00:00Z'),
    });
    expect(window('SUNSET', '2026-05-10T19:30:00Z').untilMs).toBe(at('2026-05-10T21:00:00Z'));
  });

  it('reads the hour on the UK clock in winter too', () => {
    const winter = askWindow({ date: '2026-12-10', type: 'SUNRISE' }, [{ eventMs: at('2026-12-10T08:00:00Z') }]);
    expect(winter.untilMs).toBe(at('2026-12-10T12:00:00Z'));
  });

  it('asks nothing with no event time, or after too late a sunset', () => {
    expect(window('SUNRISE', null)).toBeNull();
    expect(window('SUNSET', '2026-05-10T20:45:00Z')).toBeNull();
  });
});
