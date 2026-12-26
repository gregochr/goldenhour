/**
 * What only `MapView` can prove about its place card: the briefing's slot index, the reader's role and the outcome
 * ratings reach it, a phone mounts no tide strip, and the phone's counts footer stays in the accessibility tree. The
 * file keeps its name from the strip-height wiring it also held, which went with the marker-anchored phone card.
 */
import './mapViewQuietMocks.jsx';
import {
  screenFindProbe, renderSpotMap, spotState,
} from './mapViewSpotMocks.jsx';
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { fireEvent, screen } from '@testing-library/react';

/** The selection probe — `MapViewSelectionOrdering.test.jsx`'s own pattern: a button that selects
 * the fixture spot, so `selectedLoc && (activeMapEvent || hideDayCard)` goes true and the real
 * `MapCallout` mount (below, itself replaced with a probe) actually renders. */
vi.mock('../components/map/MapLabels.jsx', () => ({
  default: (props) => (
    <button type="button" data-testid="probe-chip" onClick={() => props.onSelect('Bamburgh-0')}>
      chip
    </button>
  ),
}));

/** Every `slotIndex` `MapCallout` was handed (unrated-verdict-plan.md U2, Codex #1140 round 2). */
const calloutSlotIndexes = [];
/** Every `{userRole, ratings}` pair `MapCallout` was handed (outcome-rating-plan.md §2 #5). */
const calloutRatingProps = [];
vi.mock('../components/map/MapCallout.jsx', () => ({
  default: (props) => {
    calloutSlotIndexes.push(props.slotIndex);
    calloutRatingProps.push({ userRole: props.userRole, ratings: props.ratings });
    return <div data-testid="probe-callout" />;
  },
}));
// MapView mounts the docked place panel on every width but the phone: it takes the card's probe above.
vi.mock('../components/map/MapPlacePanel.jsx', () => import('../components/map/MapCallout.jsx'));

/** Stands in for the toolbar, whose Tide button is the strip's only mount. */
vi.mock('../components/map/MapToolbar.jsx', () => ({
  default: () => {
    return (
      <button
        type="button"
        data-testid="probe-tide-strip"
      >
        tide strip
      </button>
    );
  },
}));

vi.mock('../components/BottomSheet.jsx', () => ({ default: ({ children }) => <div>{children}</div> }));

import MapView from '../components/MapView.jsx';

const renderMap = (props) => renderSpotMap(MapView, props);

async function selectTheSpot() {
  fireEvent.click(await screenFindProbe('probe-chip'));
}

beforeEach(() => {
  localStorage.clear();
  spotState.isMobile = false;
  calloutSlotIndexes.length = 0;
  calloutRatingProps.length = 0;
});

afterEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe('MapView — slotIndex reaches MapCallout (unrated-verdict-plan.md U2, Codex #1140 round 2)', () => {
  it('hands the callout the SAME briefing slot index it was given, by identity', async () => {
    // The callout reads a slot's own served verdict from it where the scores endpoint has no row.
    // `MapCallout.test.jsx` hands the prop in directly, so only this proves MapView forwards it.
    const slotIndex = { byId: new Map(), byName: new Map() };
    await renderMap({ slotIndex });
    await selectTheSpot();
    expect(screen.getByTestId('probe-callout')).toBeInTheDocument();
    expect(calloutSlotIndexes.at(-1)).toBe(slotIndex);
  });
});

describe('MapView — the rating block\'s inputs reach MapCallout (outcome-rating-plan.md §2 #5)', () => {
  it('hands the callout the reader\'s role and the pane\'s outcomeRatings object, by identity', async () => {
    // `MapCallout.test.jsx` hands both in directly, and `WindowFirstMapPaneRatings.test.jsx` proves
    // the pane hands `MapView` the object; only this proves `MapView` forwards them, role from its
    // own `useAuth` (mocked above as PRO_USER).
    const outcomeRatings = {
      loaded: true, mine: new Map(), saving: new Set(), saveError: new Set(), rate: () => {}, clearSaveError: () => {},
    };
    await renderMap({ outcomeRatings });
    await selectTheSpot();
    expect(calloutRatingProps.at(-1)).toEqual({ userRole: 'PRO_USER', ratings: outcomeRatings });
    expect(calloutRatingProps.at(-1).ratings).toBe(outcomeRatings);
  });

  it('hands the callout NO ratings when the pane offers none (a rewind)', async () => {
    await renderMap();
    await selectTheSpot();
    expect(calloutRatingProps.at(-1).ratings).toBeNull();
  });
});

describe('MapView — the MapTideStrip mount', () => {
  it('⚠️ M3: no MapTideStrip mounts on the phone at all any more — the peek sheet\'s Tide section replaced it', async () => {
    spotState.isMobile = true;
    await renderMap();
    await selectTheSpot();

    expect(document.querySelectorAll('[data-testid="probe-tide-strip"]')).toHaveLength(0);
  });

  it('exactly ONE MapTideStrip mount exists on the desktop/tablet viewport — the phone caller is gone, not merely inert', async () => {
    await renderMap();
    expect(document.querySelectorAll('[data-testid="probe-tide-strip"]')).toHaveLength(1);
  });
});

/**
 * §6 Q8 (tide-window-plan.md, decided 2026-09-18, option 2): the phone counts footer used to be
 * `display: none` while the strip was on, which also removed it from the accessibility tree —
 * fixed by an `sr-only`-shaped CSS clip instead (pinned at the cascade level by
 * `mapPhoneChromeCascade.test.jsx`). jsdom does not resolve `index.css`'s real cascade (no
 * component test here renders a `<style>` tag full of it), so what THIS file can and must prove is
 * the React/DOM half of the fix: nothing in `MapView`'s own markup hides the footer from assistive
 * tech, or stops rendering it, once `wf-tide-strip-on` is the class in force — regardless of that
 * class, which is a pure CSS hook the real `MapTideStrip` toggles via `pane.classList.add`
 * (`MapTideStrip.jsx`), simulated here directly the same way `MapCallout.test.jsx`'s own tide-strip
 * band tests build a bare DOM sibling rather than wiring up a real served tide fact.
 */
describe('MapView — phone counts footer stays in the accessibility tree while the tide strip is on (tide-window-plan.md §6 Q8, decided)', () => {
  it('is present, carries no aria-hidden on itself or an ancestor, and its count text is still reachable', async () => {
    spotState.isMobile = true;
    await renderMap();

    const pane = document.querySelector('.wf-map-tab');
    expect(pane).toBeTruthy();
    pane.classList.add('wf-tide-strip-on');

    const footer = screen.getByTestId('wf-map-counts-footer');
    expect(footer).not.toHaveAttribute('aria-hidden');
    for (let node = footer.parentElement; node; node = node.parentElement) {
      expect(node).not.toHaveAttribute('aria-hidden', 'true');
    }
    // `toHaveTextContent` reads accessibility-relevant text off real DOM nodes rather than
    // trusting a static stub — exact string (not merely the denominator) so a numerator
    // regression fails here too. This file's own scope is the React/DOM half of the fix (see the
    // doc comment above); the CSS half — that the footer paints nowhere while this class is set —
    // is `mapPhoneChromeCascade.test.jsx`'s job, since jsdom never applies `index.css` here.
    expect(footer).toHaveTextContent('1 of 1 shown');
  });
});
