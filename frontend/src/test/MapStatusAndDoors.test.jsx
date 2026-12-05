import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AskPlaceSlotContext, createCoverStore } from '../context/AskPlaceSlotContext.jsx';
import MapStatusAndDoors from '../components/map/MapStatusAndDoors.jsx';
import { NIGHT_RETRY_LINE } from '../utils/mapCallout.js';

/**
 * `components/map/MapStatusAndDoors.jsx` (code-quality-plan.md Phase 2f-7b): the status line's precedence and the
 * doors' wiring. The integrated behaviour is proven by the `MapView*` suites that read `map-status` (MapViewHeat,
 * MapViewNightScoresLoading, MapTideLocked, MapViewFind, MapViewTopicStrip, MapViewTopics, MapViewWarningLens,
 * hwEventSweep, MapViewMobileTideRule) and by MapViewAsk, MapPlacePanelStacked, AskShellPlaceSlot and AskPlaceDoors.
 */
const TIDE_FAILED = 'Could not save tide mode — kept the last saved choice.';

const offer = () => ({
  cover: createCoverStore(),
  pickRef: { current: null },
  backRef: { current: null },
  placeOpenRef: { current: false },
});

const baseStatus = () => ({
  tideModeSaveFailed: false,
  paneVisible: true,
  ratingRetrying: false,
  unscoredLineShown: false,
  selectedLoc: null,
  activeMapEvent: null,
  getRatingForLocation: vi.fn(() => null),
  topicAnnounce: '',
});

const baseDoors = () => ({
  pickOn: true, backOn: true, placeOpen: true, onPick: vi.fn(), onBack: vi.fn(),
});

function mount(status = {}, doors = {}, slot = offer()) {
  const s = { ...baseStatus(), ...status };
  const d = { ...baseDoors(), ...doors };
  const view = render(
    <AskPlaceSlotContext.Provider value={slot}>
      <MapStatusAndDoors status={s} doors={d} />
    </AskPlaceSlotContext.Provider>,
  );
  return { ...view, slot, status: s, doors: d };
}

const text = () => screen.getByTestId('map-status').textContent;

describe('MapStatusAndDoors status line', () => {
  it('always mounts the sr-only status region', () => {
    mount();
    const span = screen.getByTestId('map-status');
    expect(span).toHaveClass('sr-only');
    expect(span).toHaveAttribute('role', 'status');
    expect(text()).toBe('');
  });

  it('the tide-mode failure wins even with the pane hidden and the retry inputs true', () => {
    mount({
      tideModeSaveFailed: true, paneVisible: false, ratingRetrying: true, unscoredLineShown: true, topicAnnounce: 'x',
    });
    expect(text()).toBe(TIDE_FAILED);
  });

  it('says the retry line when the unscored line is shown', () => {
    mount({ ratingRetrying: true, unscoredLineShown: true, topicAnnounce: 'topic' });
    expect(text()).toBe(NIGHT_RETRY_LINE);
  });

  it('says the retry line for a selected place with an active event whose rating is null', () => {
    mount({ ratingRetrying: true, selectedLoc: { id: 1 }, activeMapEvent: { id: 'e' }, topicAnnounce: 'topic' });
    expect(text()).toBe(NIGHT_RETRY_LINE);
  });

  it('falls through to the topic sentence when the place already has a rating', () => {
    mount({
      ratingRetrying: true,
      selectedLoc: { id: 1 },
      activeMapEvent: { id: 'e' },
      getRatingForLocation: vi.fn(() => 4),
      topicAnnounce: 'topic',
    });
    expect(text()).toBe('topic');
  });

  it('falls through without a selected place', () => {
    mount({ ratingRetrying: true, activeMapEvent: { id: 'e' }, topicAnnounce: 'topic' });
    expect(text()).toBe('topic');
  });

  it('falls through without an active event', () => {
    mount({ ratingRetrying: true, selectedLoc: { id: 1 }, topicAnnounce: 'topic' });
    expect(text()).toBe('topic');
  });

  it('falls through when the rating is not being retried', () => {
    mount({
      unscoredLineShown: true, selectedLoc: { id: 1 }, activeMapEvent: { id: 'e' }, topicAnnounce: 'topic',
    });
    expect(text()).toBe('topic');
  });

  it('is empty with the pane hidden, even with retry and a topic sentence', () => {
    mount({
      paneVisible: false, ratingRetrying: true, unscoredLineShown: true, topicAnnounce: 'topic',
    });
    expect(text()).toBe('');
  });

  it('says the topic sentence with the pane visible and no retry', () => {
    mount({ topicAnnounce: 'Spring tide on Friday' });
    expect(text()).toBe('Spring tide on Friday');
  });
});

describe('MapStatusAndDoors doors', () => {
  it('registers the doors from pickOn, backOn and placeOpen', () => {
    const { slot } = mount();
    expect(typeof slot.pickRef.current).toBe('function');
    expect(typeof slot.backRef.current).toBe('function');
    expect(slot.placeOpenRef.current).toBe(true);
  });

  it('registers none when all three are off', () => {
    const { slot } = mount({}, { pickOn: false, backOn: false, placeOpen: false });
    expect(slot.pickRef.current).toBeNull();
    expect(slot.backRef.current).toBeNull();
    expect(slot.placeOpenRef.current).toBe(false);
  });

  it('turns a null options into undefined for the pick handler', () => {
    const { slot, doors } = mount();
    slot.pickRef.current(2, null);
    expect(doors.onPick).toHaveBeenCalledWith(2, undefined);
  });

  it('passes options through to the pick handler', () => {
    const { slot, doors } = mount();
    const opener = document.createElement('button');
    slot.pickRef.current(2, { opener });
    expect(doors.onPick).toHaveBeenCalledWith(2, { opener });
  });

  it('calls onBack from the back door', () => {
    const { slot, doors } = mount();
    slot.backRef.current();
    expect(doors.onBack).toHaveBeenCalledTimes(1);
  });

  it('renders only the span outside the provider', () => {
    const { container } = render(<MapStatusAndDoors status={baseStatus()} doors={baseDoors()} />);
    expect(container.children).toHaveLength(1);
    expect(container.firstChild).toHaveAttribute('data-testid', 'map-status');
  });
});
