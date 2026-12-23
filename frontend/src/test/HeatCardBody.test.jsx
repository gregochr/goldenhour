import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import HeatCardBody from '../components/heatstrip/HeatCardBody.jsx';

afterEach(cleanup);

const card = (over = {}) => ({
  key: '2026-08-04:SUNSET',
  sunrise: false,
  away: false,
  time: '21:11',
  verdict: 'WORTH_IT',
  verdictLabel: 'Worth it',
  blankedReason: null,
  pickKind: null,
  ...over,
});

const view = (over = {}) => ({
  facts: { best: null, sky: null, clearLine: false, topics: [] },
  askRank: null,
  regionMean: null,
  blankedWords: null,
  bestStood: false,
  bestStarred: false,
  stoodUnrated: false,
  warningsHere: [],
  accessibleName: 'Open Tonight Sunset on the map',
  nameId: 'card-name',
  ...over,
});

const best = {
  spoken: 'best Crimdon, 4 stars', rating: 4, value: 'Crimdon', label: null, muted: false, sky: null, locationId: 7,
  title: null, tideAligned: false, tideState: null,
};

describe('HeatCardBody', () => {
  it('draws the sun word, the time and the verdict row of a live card, all hidden from the tree', () => {
    render(<HeatCardBody card={card()} view={view()} anySky={false} />);
    expect(screen.getByTestId('wf-heat-sun')).toHaveTextContent('Sunset');
    expect(screen.getByTestId('wf-heat-value-grid')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByTestId('wf-heat-value-grid')).toHaveClass('wf-hc-pls');
    expect(screen.getByTestId('wf-heat-time').textContent).toBe('21:11');
    expect(screen.getByTestId('wf-heat-time')).toHaveClass('wf-hc-t');
    expect(screen.getByTestId('wf-heat-verdict')).toHaveTextContent('Worth it');
  });

  it('holds a blank time\'s line with a non-breaking space, so nothing shifts while the light loads', () => {
    render(<HeatCardBody card={card({ time: '' })} view={view()} anySky={false} />);
    expect(screen.getByTestId('wf-heat-time').textContent).toBe('\u00a0');
  });

  it('puts the card top, then the well, then the value grid, in that order', () => {
    const { container } = render(
      <HeatCardBody card={card()} view={view()} anySky={false} well={<span data-testid="the-well" />} />,
    );
    expect([...container.children].map((el) => el.getAttribute('data-testid') ?? el.className)).toEqual([
      'wf-hc-top', 'the-well', 'wf-heat-value-grid',
    ]);
  });

  it('draws no well when none is given', () => {
    render(<HeatCardBody card={card()} view={view()} anySky={false} well={false} />);
    expect(screen.queryByTestId('wf-heat-well')).toBeNull();
  });

  it('keeps the spoken sentence in the body of an away card, under its id', () => {
    render(<HeatCardBody card={card({ away: true })} view={view()} anySky />);
    const sentence = document.getElementById('card-name');
    expect(sentence).toHaveClass('sr-only');
    expect(sentence.textContent).toBe('Open Tonight Sunset on the map');
  });

  it('leaves the sentence to the control card\'s own button', () => {
    render(<HeatCardBody card={card()} view={view()} anySky={false} />);
    expect(document.getElementById('card-name')).toBeNull();
  });

  it('draws none of the derived rows for an away card, whatever the facts say', () => {
    render(
      <HeatCardBody
        card={card({ away: true })}
        view={view({ facts: { best, sky: { sky: 'CLEAR', share: '1 of 1 place', short: '1 of 1' }, clearLine: true, topics: [] } })}
        anySky
      />,
    );
    expect(screen.queryByTestId('wf-heat-sky')).toBeNull();
    expect(screen.queryByTestId('wf-heat-best')).toBeNull();
    expect(screen.queryByTestId('wf-heat-clear-line')).toBeNull();
    expect(screen.queryByTestId('wf-heat-topics')).toBeNull();
  });

  it('draws the sky row only while some card in the strip has a sky', () => {
    const facts = { best: null, sky: { sky: 'CLEAR', share: '1 of 1 place', short: '1 of 1' }, clearLine: false, topics: [] };
    const { rerender } = render(<HeatCardBody card={card()} view={view({ facts })} anySky={false} />);
    expect(screen.queryByTestId('wf-heat-sky')).toBeNull();
    rerender(<HeatCardBody card={card()} view={view({ facts })} anySky />);
    expect(screen.getByTestId('wf-heat-sky')).toBeInTheDocument();
  });

  it('draws the best row when the card has a best place, and not when it has none', () => {
    const { rerender } = render(<HeatCardBody card={card()} view={view({ facts: { best, sky: null, clearLine: false, topics: [] } })} anySky={false} />);
    expect(screen.getByTestId('wf-heat-best')).toHaveTextContent('Crimdon');
    rerender(<HeatCardBody card={card()} view={view()} anySky={false} />);
    expect(screen.queryByTestId('wf-heat-best')).toBeNull();
  });

  it('draws the friendly clear line in the card\'s own event words', () => {
    const facts = { best: null, sky: null, clearLine: true, topics: [] };
    const { rerender } = render(<HeatCardBody card={card({ sunrise: false })} view={view({ facts })} anySky={false} />);
    expect(screen.getByTestId('wf-heat-clear-line').textContent).toBe('Not one for the camera, but a lovely clear evening.');
    expect(screen.getByTestId('wf-heat-clear-line')).toHaveAttribute('aria-hidden', 'true');
    rerender(<HeatCardBody card={card({ sunrise: true })} view={view({ facts })} anySky={false} />);
    expect(screen.getByTestId('wf-heat-clear-line').textContent).toBe('Not one for the camera, but a lovely clear morning.');
  });

  it('draws the pick legend for a pick, and none without one', () => {
    const { rerender } = render(<HeatCardBody card={card({ pickKind: 'best' })} view={view()} anySky={false} />);
    expect(screen.getByTestId('wf-heat-legend')).toHaveAttribute('data-pick', 'best');
    rerender(<HeatCardBody card={card({ pickKind: null })} view={view()} anySky={false} />);
    expect(screen.queryByTestId('wf-heat-legend')).toBeNull();
  });

  it('draws the Ask rank and the warning marker on the card top', () => {
    render(
      <HeatCardBody
        card={card()}
        view={view({ askRank: 2, warningsHere: [{ level: 'AMBER', weatherTypes: ['SNOW'] }] })}
        anySky={false}
      />,
    );
    expect(screen.getByTestId('wf-heat-ask-rank')).toHaveTextContent('2');
    expect(screen.getByTestId('wf-heat-warning')).toHaveAttribute('data-level', 'AMBER');
  });
});
