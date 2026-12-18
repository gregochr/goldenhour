import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import MapTopicSymbols, { TopicBadges, TopicBadgesAlone } from '../components/map/MapTopicSymbols.jsx';
import MapPlaceTopics from '../components/map/MapPlaceTopics.jsx';
import { topicIconKey } from '../components/map/TopicIcon.jsx';

/**
 * The hot-topic symbols (map-topics-back-plan.md T2): one round ink badge per marked topic. Replaces the ring layer's
 * test. What the stylesheet draws (the size, the border) is index.css's; here the markup the CSS keys on.
 */

const SNOW = { type: 'SNOW_FRESH', name: 'Fresh snow', detail: 'HW 15:42 · 4.4 m' };
const MIST = { type: 'MIST', name: 'Mist', detail: null };

describe('MapTopicSymbols', () => {
  it('draws one badge per mark, in order, each with its own icon', () => {
    const { container } = render(<MapTopicSymbols marks={[SNOW, MIST]} />);
    const badges = [...container.querySelectorAll('.wf-topic-badge')];
    expect(badges.map((b) => b.dataset.topic)).toEqual(['SNOW_FRESH', 'MIST']);
    expect(badges.map((b) => b.querySelector('svg').dataset.icon)).toEqual([
      topicIconKey('SNOW_FRESH'), topicIconKey('MIST'),
    ]);
  });

  it('is the 18px chip size unless it is told it is alone, and the 22px size when it is', () => {
    const { container, rerender } = render(<MapTopicSymbols marks={[MIST]} />);
    expect(container.querySelector('.wf-topic-badge')).toHaveAttribute('data-size', 'chip');
    rerender(<MapTopicSymbols marks={[MIST]} size="alone" />);
    expect(container.querySelector('.wf-topic-badge')).toHaveAttribute('data-size', 'alone');
  });
});

describe('TopicBadges (inside a label)', () => {
  it('is one decorative span holding the badges', () => {
    render(<TopicBadges marks={[SNOW, MIST]} />);
    const group = screen.getByTestId('map-topic-badges');
    expect(group).toHaveAttribute('aria-hidden', 'true');
    expect(group.querySelectorAll('.wf-topic-badge')).toHaveLength(2);
  });

  it('draws nothing for an unmarked place', () => {
    const { container } = render(<TopicBadges />);
    expect(container).toBeEmptyDOMElement();
    const { container: empty } = render(<TopicBadges marks={[]} />);
    expect(empty).toBeEmptyDOMElement();
  });

  it('leaves out the type it is told to (the big-seas chip\'s own bolt is its Big seas mark)', () => {
    const seas = { type: 'BIG_SEAS', name: 'Big seas' };
    const { container } = render(<TopicBadges marks={[seas, MIST]} omit="BIG_SEAS" />);
    expect([...container.querySelectorAll('.wf-topic-badge')].map((b) => b.dataset.topic)).toEqual(['MIST']);
    const { container: onlySeas } = render(<TopicBadges marks={[seas]} omit="BIG_SEAS" />);
    expect(onlySeas).toBeEmptyDOMElement();
  });
});

describe('TopicBadgesAlone', () => {
  const props = (over = {}) => ({
    marks: [SNOW, MIST],
    placeName: 'Castlerigg',
    ariaLabel: 'Castlerigg, Fresh snow, Mist',
    style: { left: '10px', top: '20px' },
    onPress: vi.fn(),
    ...over,
  });

  it('is a button named for the place and its topics, titled the same, at the placed box', () => {
    render(<TopicBadgesAlone {...props()} />);
    const button = screen.getByRole('button', { name: 'Castlerigg, Fresh snow, Mist' });
    expect(button).toHaveAttribute('type', 'button');
    expect(button).toHaveAttribute('title', 'Castlerigg, Fresh snow, Mist');
    expect(button).toHaveClass('wf-topic-alone');
    expect(button).not.toHaveClass('wf-maplab-chip');
    expect(button).toHaveAttribute('data-testid', 'map-topic-alone');
    expect(button.style.left).toBe('10px');
    expect(button.style.top).toBe('20px');
    expect([...button.querySelectorAll('.wf-topic-badge')].map((b) => [b.dataset.topic, b.dataset.size])).toEqual([
      ['SNOW_FRESH', 'alone'], ['MIST', 'alone'],
    ]);
  });

  it('presses through onPress with the press event', () => {
    const p = props();
    render(<TopicBadgesAlone {...p} />);
    fireEvent.click(screen.getByRole('button'));
    expect(p.onPress).toHaveBeenCalledTimes(1);
    expect(p.onPress.mock.calls[0][0].type).toBe('click');
  });

  it('carries the chips\' fade, warning and selection attributes when given, and none otherwise', () => {
    const { rerender } = render(<TopicBadgesAlone {...props()} />);
    const button = screen.getByRole('button');
    expect(button).not.toHaveAttribute('data-ask');
    expect(button).not.toHaveAttribute('data-warn');
    expect(button).not.toHaveAttribute('data-selected');
    rerender(<TopicBadgesAlone {...props({ dataAsk: 'fade', dataWarn: 'out', dataSelected: 'true' })} />);
    expect(button).toHaveAttribute('data-ask', 'fade');
    expect(button).toHaveAttribute('data-warn', 'out');
    expect(button).toHaveAttribute('data-selected', 'true');
  });
});

describe('MapPlaceTopics (the callout\'s topic line)', () => {
  it('draws one line per topic: its symbol, its name, then its served short line when it has one', () => {
    render(<MapPlaceTopics marks={[SNOW, MIST]} />);
    const lines = screen.getAllByRole('listitem');
    expect(lines.map((li) => li.textContent)).toEqual(['Fresh snow · HW 15:42 · 4.4 m', 'Mist']);
    expect(lines.map((li) => li.querySelector('svg').dataset.icon)).toEqual(['SNOW_FRESH', 'MIST']);
    expect(screen.getByTestId('map-place-marks')).toBeInTheDocument();
  });

  it('draws nothing when no selected topic marks the place', () => {
    const { container } = render(<MapPlaceTopics marks={[]} />);
    expect(container).toBeEmptyDOMElement();
    const { container: unset } = render(<MapPlaceTopics />);
    expect(unset).toBeEmptyDOMElement();
  });
});
