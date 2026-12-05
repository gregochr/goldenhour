import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import HeatTopicChips from '../components/heatstrip/HeatTopicChips.jsx';

afterEach(cleanup);

describe('HeatTopicChips', () => {
  it('is a reserved, empty row with no topics', () => {
    render(<HeatTopicChips topics={[]} />);
    const row = screen.getByTestId('wf-heat-topics');
    expect(row).toBeEmptyDOMElement();
    expect(row).toHaveClass('wf-hc-tps');
  });

  it('prints one chip per topic with its label and clock as separate nodes', () => {
    render(
      <HeatTopicChips
        topics={[{ badge: { type: 'LUNAR_ECLIPSE', label: 'Lunar eclipse', eventTime: '05:13' } }]}
      />,
    );
    const chip = screen.getByTestId('wf-heat-topic');
    expect(chip).toHaveClass('wf-hc-tw', 'wf-hc-clocked');
    expect(screen.getByTestId('wf-heat-topic-label')).toHaveTextContent('Lunar eclipse');
    const clock = screen.getByTestId('wf-heat-topic-clock');
    expect(clock).toHaveTextContent('05:13');
    expect(clock.tagName).toBe('EM');
    expect(chip).toHaveAttribute('title', 'Lunar eclipse');
  });

  it('puts the badge detail after the label in the title', () => {
    render(
      <HeatTopicChips
        topics={[{ badge: {
          type: 'LUNAR_ECLIPSE', label: 'Lunar eclipse', detail: 'Total from 05:13', eventTime: '05:13',
        } }]}
      />,
    );
    expect(screen.getByTestId('wf-heat-topic')).toHaveAttribute('title', 'Lunar eclipse — Total from 05:13');
  });

  it('prints the chips in the order given, each with its channel', () => {
    render(
      <HeatTopicChips
        topics={[
          { badge: { type: 'LUNAR_ECLIPSE', label: 'First', eventTime: '05:13' } },
          { badge: { type: 'LUNAR_ECLIPSE', label: 'Second', eventTime: '05:40' } },
        ]}
      />,
    );
    const chips = screen.getAllByTestId('wf-heat-topic');
    expect(chips).toHaveLength(2);
    expect(chips[0]).toHaveTextContent('First');
    expect(chips[1]).toHaveTextContent('Second');
    expect(chips[0]).toHaveAttribute('data-channel');
  });
});
