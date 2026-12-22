import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { buildMapPane, buildOperationsPane } from '../components/app/appPanes.jsx';

/**
 * The two pane elements `App` hands the shell (shell-app-split-plan.md, step A9). The pane and the Operations view
 * are stand-ins that print the props they were given; every input is a distinct sentinel, so a prop wired to the
 * wrong input, or to none, is read off the stand-in by identity.
 */

const seen = vi.hoisted(() => ({ pane: null, manage: null }));

vi.mock('../components/WindowFirstMapPane.jsx', () => ({
  default: (props) => {
    seen.pane = props;
    return <div data-testid="map-pane-stub" />;
  },
}));
vi.mock('../components/ManageView.jsx', () => ({
  default: (props) => {
    seen.manage = props;
    return <div data-testid="manage-stub" />;
  },
}));

const FALLBACK_HTML = '<div class="flex justify-center py-16"><p class="text-ink-2 animate-pulse">Loading…</p></div>';

const sentinel = (name) => ({ name });

/** One distinct object (or function) per input, so a wrong wire cannot pass by equality. */
const inputs = () => ({
  dateDomain: {
    visibleLocations: sentinel('visibleLocations'),
    allDates: sentinel('allDates'),
    effectiveDate: sentinel('effectiveDate'),
    selectDate: vi.fn(),
    autoSelection: { date: '2026-08-14', eventType: 'SUNSET' },
  },
  handoffs: {
    mapTabHandoff: sentinel('mapTabHandoff'),
    mapFindPick: sentinel('mapFindPick'),
    mapFindOpen: sentinel('mapFindOpen'),
    openLocationSheet: vi.fn(),
  },
  forecasts: {
    loadOlderDay: vi.fn(),
    olderDayLoading: sentinel('olderDayLoading'),
    loadedPastDays: sentinel('loadedPastDays'),
    emptyPastDays: sentinel('emptyPastDays'),
    refresh: vi.fn(),
  },
  reader: {
    homeCoords: sentinel('homeCoords'),
    mapTideMode: sentinel('mapTideMode'),
    saveTideMode: vi.fn(),
  },
  briefingScores: sentinel('briefingScores'),
  seasonalFeatures: sentinel('seasonalFeatures'),
  onOpenSettings: vi.fn(),
});

/** Builds the pane from `inputs()` and renders it until the lazy chunk has arrived. */
const mountedPane = async (change = (given) => given) => {
  const given = change(inputs());
  render(buildMapPane(given));
  await screen.findByTestId('map-pane-stub');
  return { given, props: seen.pane };
};

describe('buildMapPane', () => {
  beforeEach(() => {
    seen.pane = null;
    seen.manage = null;
  });

  it('returns one Suspense element', () => {
    expect(buildMapPane(inputs()).type).toBe(React.Suspense);
  });

  it('shows the "Loading…" box as its fallback', () => {
    const { container } = render(buildMapPane(inputs()).props.fallback);

    expect(container.innerHTML).toBe(FALLBACK_HTML);
  });

  it('hands the pane exactly the nineteen props it has always had', async () => {
    const { props } = await mountedPane();

    expect(Object.keys(props).sort()).toEqual([
      'autoEventType', 'briefingScores', 'dates', 'emptyPastDays', 'findOpen', 'findPick', 'handoff', 'homeCoords',
      'loadedPastDays', 'locations', 'mapTideMode', 'olderDayLoading', 'onLoadOlderDay', 'onOpenLocationSheet',
      'onOpenSettings', 'onSelectDate', 'saveTideMode', 'seasonalFeatures', 'selectedDate',
    ]);
  });

  it.each([
    ['locations', (g) => g.dateDomain.visibleLocations],
    ['dates', (g) => g.dateDomain.allDates],
    ['selectedDate', (g) => g.dateDomain.effectiveDate],
    ['onSelectDate', (g) => g.dateDomain.selectDate],
    ['handoff', (g) => g.handoffs.mapTabHandoff],
    ['findPick', (g) => g.handoffs.mapFindPick],
    ['findOpen', (g) => g.handoffs.mapFindOpen],
    ['onOpenLocationSheet', (g) => g.handoffs.openLocationSheet],
    ['onLoadOlderDay', (g) => g.forecasts.loadOlderDay],
    ['olderDayLoading', (g) => g.forecasts.olderDayLoading],
    ['loadedPastDays', (g) => g.forecasts.loadedPastDays],
    ['emptyPastDays', (g) => g.forecasts.emptyPastDays],
    ['homeCoords', (g) => g.reader.homeCoords],
    ['mapTideMode', (g) => g.reader.mapTideMode],
    ['saveTideMode', (g) => g.reader.saveTideMode],
    ['briefingScores', (g) => g.briefingScores],
    ['seasonalFeatures', (g) => g.seasonalFeatures],
    ['onOpenSettings', (g) => g.onOpenSettings],
  ])('hands the pane its %s from the matching input, by identity', async (prop, source) => {
    const { given, props } = await mountedPane();

    expect(props[prop]).toBe(source(given));
  });

  it('hands the pane the next event type of the automatic pick', async () => {
    const { props } = await mountedPane();

    expect(props.autoEventType).toBe('SUNSET');
  });

  it('hands the pane null for the event type when there is no automatic pick', async () => {
    const { props } = await mountedPane((given) => ({
      ...given, dateDomain: { ...given.dateDomain, autoSelection: null },
    }));

    expect(props.autoEventType).toBeNull();
  });

  it('hands the pane null for the event type when the pick names none', async () => {
    const { props } = await mountedPane((given) => ({
      ...given, dateDomain: { ...given.dateDomain, autoSelection: { date: '2026-08-14' } },
    }));

    expect(props.autoEventType).toBeNull();
  });
});

describe('buildOperationsPane', () => {
  beforeEach(() => {
    seen.manage = null;
  });

  it('returns one Suspense element', () => {
    expect(buildOperationsPane({ forecasts: { refresh: vi.fn() } }).type).toBe(React.Suspense);
  });

  it('shows the same "Loading…" box as its fallback', () => {
    const { container } = render(buildOperationsPane({ forecasts: { refresh: vi.fn() } }).props.fallback);

    expect(container.innerHTML).toBe(FALLBACK_HTML);
  });

  it('hands the view exactly one prop, onComplete, and it is the forecast refresh', async () => {
    const refresh = vi.fn();

    render(buildOperationsPane({ forecasts: { refresh } }));
    await screen.findByTestId('manage-stub');

    expect(Object.keys(seen.manage)).toEqual(['onComplete']);
    expect(seen.manage.onComplete).toBe(refresh);
  });
});
