import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { renderShellWithCtx } from './renderShellWithCtx.jsx';
import { FIRST_DRAW_CAP_MS } from '../hooks/useFirstDrawHold.js';
import { markComingUpSeen } from '../api/settingsApi.js';

vi.mock('../api/settingsApi.js', () => ({ markComingUpSeen: vi.fn() }));
vi.mock('../components/WindowFirstHeatStrip.jsx', () => ({
  default: ({ cards }) => <div role="group" aria-label="Strip stub">{`${cards.length} cards`}</div>,
}));

/** An observer that, like a browser's, never reports an element inside a `hidden` ancestor. */
let observers;
class DisplayObserver {
  constructor(callback) { this.callback = callback; this.nodes = []; observers.push(this); }

  observe(node) { this.nodes.push(node); this.report(); }

  report() {
    this.callback(this.nodes.map((node) => ({ target: node, isIntersecting: !node.closest('[hidden]') })));
  }

  disconnect() { this.nodes = []; }
}

const furtherAhead = () => screen.getByTestId('further-ahead');
const heading = () => document.getElementById('wf-further-ahead-h');
/** `usePendingSlow`'s threshold, past which a stalled screen is shown below the fold. */
const SLOW_MS = 10_000;
const pastTheCap = async () => {
  await act(async () => { vi.advanceTimersByTime(FIRST_DRAW_CAP_MS); });
};

beforeEach(() => {
  observers = [];
  vi.stubGlobal('IntersectionObserver', DisplayObserver);
  markComingUpSeen.mockResolvedValue({ comingUpLastSeenDate: '2026-10-05' });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const drawable = {
  loading: false, heatStripCards: [{ key: 'k' }], paneItems: [{ key: 'k' }], heatSpots: [{ id: 1 }],
};

describe('This week\'s first drawing, through the shell', () => {
  it('shows the loading line and hands the strip no cards while the reader\'s settings are out', async () => {
    await renderShellWithCtx(drawable, { settingsPending: true });

    expect(await screen.findByRole('group', { name: 'Strip stub' })).toHaveTextContent('0 cards');
    expect(screen.getByTestId('window-first-pane-status')).toHaveTextContent('Loading the forecast…');
  });

  it('draws the cards with no loading line once nothing is outstanding', async () => {
    await renderShellWithCtx(drawable, { settingsPending: false });

    expect(await screen.findByRole('group', { name: 'Strip stub' })).toHaveTextContent('1 cards');
    expect(screen.queryByText('Loading the forecast…')).toBeNull();
  });

  it('does not display Further ahead, or count its heading as seen, until the cards are drawn', async () => {
    vi.useFakeTimers();
    await renderShellWithCtx({ ...drawable, comingUpLastSeenDate: null }, { settingsPending: true });

    expect(furtherAhead()).not.toBeVisible();
    expect(markComingUpSeen).not.toHaveBeenCalled();

    await pastTheCap();
    await act(async () => { observers.forEach((each) => each.report()); });

    expect(furtherAhead()).toBeVisible();
    expect(markComingUpSeen).toHaveBeenCalledTimes(1);
  });

  it('shows Further ahead and answers a jump at once, pressed before the cards are drawn', async () => {
    vi.useFakeTimers();
    await renderShellWithCtx(drawable, { settingsPending: true });
    expect(furtherAhead()).not.toBeVisible();

    await act(async () => { fireEvent.click(screen.getByTestId('further-ahead-jump')); });

    expect(furtherAhead()).toBeVisible();
    expect(heading()).toHaveFocus();
    expect(screen.getByTestId('draw-reserve')).toBeInTheDocument();
    expect(screen.getByTestId('window-first-pane-status')).not.toHaveTextContent('taking longer');
  });

  it.each([
    ['puts the reader back at Further ahead when the cards land above', () => {}, 1],
    ['leaves a reader who has scrolled since where they are', () => { fireEvent.wheel(window); }, 0],
    ['leaves the page alone when focus has moved on', () => { heading().blur(); }, 0],
    ['leaves the page alone under a dialog', () => {
      const dialog = document.body.appendChild(document.createElement('div'));
      dialog.setAttribute('aria-modal', 'true');
    }, 0],
  ])('after an early jump, %s', async (_, between, realigns) => {
    vi.useFakeTimers();
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    await renderShellWithCtx(drawable, { settingsPending: true });
    await act(async () => { fireEvent.click(screen.getByTestId('further-ahead-jump')); });
    between();
    scroll.mockClear();

    await pastTheCap();

    expect(screen.queryByTestId('draw-reserve')).toBeNull();
    expect(scroll).toHaveBeenCalledTimes(realigns);
    delete Element.prototype.scrollIntoView;
    document.querySelectorAll('body > [aria-modal="true"]').forEach((node) => node.remove());
  });

  it('hides Further ahead behind the reserve while a first visit\'s briefing loads, and shows it once slow', async () => {
    vi.useFakeTimers();
    await renderShellWithCtx({ loading: true, paneItems: [] }, { settingsPending: true });

    expect(furtherAhead()).not.toBeVisible();
    expect(screen.getByTestId('draw-reserve')).toBeInTheDocument();
    expect(markComingUpSeen).not.toHaveBeenCalled();

    await act(async () => { vi.advanceTimersByTime(SLOW_MS); });

    expect(furtherAhead()).toBeVisible();
    expect(screen.getByTestId('window-first-pane-status')).toHaveTextContent('taking longer than usual');
    expect(screen.getByTestId('draw-reserve')).toBeInTheDocument();
  });

  it('keeps Further ahead hidden over cards with no places until the places arrive', async () => {
    const view = await renderShellWithCtx(
      { ...drawable, heatSpots: [] }, { settingsPending: false, placesPending: true },
    );

    expect(furtherAhead()).not.toBeVisible();
    expect(screen.getByTestId('window-first-pane-status')).toHaveTextContent('Loading the forecast…');

    await view.rerender({ ...drawable, heatSpots: [{ id: 1 }] }, { settingsPending: false, placesPending: false });

    expect(furtherAhead()).toBeVisible();
    expect(screen.queryByTestId('draw-reserve')).toBeNull();
    expect(screen.queryByText('Loading the forecast…')).toBeNull();
  });

  it('shows Further ahead once the places have answered with none', async () => {
    const view = await renderShellWithCtx(
      { ...drawable, heatSpots: [] }, { settingsPending: false, placesPending: true },
    );

    await view.rerender({ ...drawable, heatSpots: [] }, { settingsPending: false, placesPending: false });

    expect(furtherAhead()).toBeVisible();
    expect(screen.queryByTestId('draw-reserve')).toBeNull();
  });

  it('says there is no forecast, not that one is loading, over an empty briefing', async () => {
    await renderShellWithCtx({ loading: false, paneItems: [] }, { settingsPending: true });

    expect(screen.getByTestId('window-first-pane-status')).toHaveTextContent('No forecast to show.');
    expect(furtherAhead()).toBeVisible();
  });
});
