/**
 * `MapCountsFooter` in isolation (code-quality-plan.md §4.1, Phase 2f-1). The MapView-integration
 * suites pin the footer through a real map; this file covers each branch of the component itself.
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import MapCountsFooter from '../components/map/MapCountsFooter.jsx';
import { EVENT_KIND } from '../utils/mapEvents.js';

const COUNTS = {
  noPicks: false, scopedOwnCount: 5, scopeOwnCount: 8, scopedRatedCount: 5, standFooterCount: 0,
};

function props(overrides = {}) {
  return {
    heatOffered: true,
    footerLift: null,
    activeMapEvent: { kind: 'SUNRISE' },
    bigSeasCount: 0,
    filterActiveCount: 0,
    counts: COUNTS,
    secondLine: null,
    ...overrides,
  };
}

describe('MapCountsFooter', () => {
  it('renders nothing without a catalogue', () => {
    const { container } = render(<MapCountsFooter {...props({ heatOffered: false })} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('says "N of M shown" with no extra clauses by default', () => {
    render(<MapCountsFooter {...props()} />);
    expect(screen.getByTestId('wf-map-counts-footer')).toHaveTextContent('5 of 8 shown');
    expect(screen.queryByTestId('wf-map-counts-rated')).toBeNull();
    expect(screen.queryByTestId('wf-map-counts-standdown')).toBeNull();
    expect(screen.queryByTestId('wf-map-counts-filtered')).toBeNull();
    expect(screen.queryByTestId('wf-map-counts-second')).toBeNull();
    expect(screen.queryByTestId('wf-map-counts-hw')).toBeNull();
  });

  it('adds the rated clause only when fewer are rated than drawn', () => {
    render(<MapCountsFooter {...props({ counts: { ...COUNTS, scopedRatedCount: 3 } })} />);
    expect(screen.getByTestId('wf-map-counts-rated')).toHaveTextContent('3 rated');
  });

  it('adds the stood-down clause above zero and the filtered flag when a filter is active', () => {
    render(<MapCountsFooter {...props({ counts: { ...COUNTS, standFooterCount: 2 }, filterActiveCount: 1 })} />);
    expect(screen.getByTestId('wf-map-counts-standdown')).toHaveTextContent('2 stood down');
    expect(screen.getByTestId('wf-map-counts-filtered')).toHaveTextContent('filtered');
  });

  it('keeps the footer but drops the main span when there are no picks', () => {
    render(<MapCountsFooter {...props({ counts: { ...COUNTS, noPicks: true } })} />);
    expect(screen.getByTestId('wf-map-counts-footer')).toBeInTheDocument();
    expect(screen.getByTestId('wf-map-counts-footer')).not.toHaveTextContent('shown');
  });

  it('renders the second line only when given', () => {
    render(<MapCountsFooter {...props({ secondLine: 'Glance: 30 min' })} />);
    expect(screen.getByTestId('wf-map-counts-second')).toHaveTextContent('Glance: 30 min');
  });

  it('speaks of big-seas structures on the High-water row, singular and plural, with the filtered flag', () => {
    const hw = { kind: EVENT_KIND.HW };
    const { rerender } = render(<MapCountsFooter {...props({ activeMapEvent: hw, bigSeasCount: 1 })} />);
    expect(screen.getByTestId('wf-map-counts-hw')).toHaveTextContent('1 big-seas structure ·');
    expect(screen.queryByTestId('wf-map-counts-filtered')).toBeNull();
    rerender(<MapCountsFooter {...props({ activeMapEvent: hw, bigSeasCount: 3, filterActiveCount: 2 })} />);
    expect(screen.getByTestId('wf-map-counts-hw'))
      .toHaveTextContent('3 big-seas structures · high water has no light score');
    expect(screen.getByTestId('wf-map-counts-filtered')).toBeInTheDocument();
  });

  it('lifts the footer with an inline bottom style, and carries none otherwise', () => {
    const { rerender } = render(<MapCountsFooter {...props({ footerLift: 120 })} />);
    expect(screen.getByTestId('wf-map-counts-footer').style.bottom).toBe('120px');
    rerender(<MapCountsFooter {...props({ footerLift: null })} />);
    expect(screen.getByTestId('wf-map-counts-footer').style.bottom).toBe('');
  });
});
