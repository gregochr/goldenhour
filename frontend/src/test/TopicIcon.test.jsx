import React from 'react';
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import TopicIcon, { TOPIC_ICON_TYPES, topicIconKey } from '../components/map/TopicIcon.jsx';

// The backend's 20 topic types, plus BIG_SEAS (a client-side chip). Held as a literal on
// purpose, as windowFirstTopics.test.js does: a new backend type must be added here by hand.
const TOPIC_TYPES = [
  'ECLIPSE', 'LUNAR_ECLIPSE', 'SUPERMOON', 'EQUINOX', 'KING_TIDE', 'AURORA', 'METEOR',
  'STORM_SURGE', 'INVERSION', 'SNOW_TOPS', 'SNOW_MIST', 'SNOW_FRESH', 'DUST', 'CLEARANCE',
  'BLUEBELL', 'NLC', 'SPRING_TIDE', 'MIST', 'SEA_MIST',
  'FROST_MIST', 'BIG_SEAS',
];

// The two licensed fills: BIG_SEAS's bolt and ECLIPSE's half disc.
const LICENSED_FILLS = ['BIG_SEAS', 'ECLIPSE'];

function iconOf(type) {
  const { container } = render(<TopicIcon type={type} />);
  return container.querySelector('svg');
}

describe('TopicIcon', () => {
  it.each(TOPIC_TYPES)('draws %s as its own svg, not the fallback dot', (type) => {
    const svg = iconOf(type);
    expect(svg).not.toBeNull();
    expect(svg.getAttribute('data-icon')).not.toBe('dot');
    expect(TOPIC_ICON_TYPES).toContain(type);
  });

  it.each(TOPIC_TYPES)('%s draws at least one shape', (type) => {
    const svg = iconOf(type);
    expect(svg.querySelectorAll('path, circle').length).toBeGreaterThan(0);
    expect(svg.innerHTML).not.toBe('');
  });

  it('draws KING_TIDE and SPRING_TIDE as the same non-empty wave', () => {
    const king = iconOf('KING_TIDE').innerHTML;
    expect(king).not.toBe('');
    expect(iconOf('SPRING_TIDE').innerHTML).toBe(king);
  });

  it('covers exactly the shipped types', () => {
    expect([...TOPIC_ICON_TYPES].sort()).toEqual([...TOPIC_TYPES].sort());
  });

  it.each(TOPIC_TYPES)('%s carries the shared stroke attributes', (type) => {
    const svg = iconOf(type);
    expect(svg.getAttribute('viewBox')).toBe('0 0 16 16');
    expect(svg.getAttribute('fill')).toBe('none');
    expect(svg.getAttribute('stroke')).toBe('currentColor');
    expect(svg.getAttribute('stroke-width')).toBe('1.7');
    expect(svg.getAttribute('stroke-linecap')).toBe('round');
    expect(svg.getAttribute('stroke-linejoin')).toBe('round');
  });

  it.each(TOPIC_TYPES)('%s fills only if it is a licensed fill', (type) => {
    const filled = iconOf(type).querySelectorAll('[fill="currentColor"]').length;
    expect(filled > 0).toBe(LICENSED_FILLS.includes(type));
  });

  it('draws an unknown type as the plain dot', () => {
    const svg = iconOf('NOT_A_TOPIC');
    expect(svg.getAttribute('data-icon')).toBe('dot');
    expect(svg.querySelector('circle')).not.toBeNull();
    expect(topicIconKey('NOT_A_TOPIC')).toBe('dot');
  });

  it('gives no two types the same icon except KING_TIDE and SPRING_TIDE', () => {
    // The one licensed pair: both are day-scoped tide topics and never sit on one window
    // together. SpringTideHotTopicStrategy.java drops king days per date ("at most one tide
    // topic of either kind exists for any one date"), and windowFirstTopics.js buckets a
    // day-scoped topic onto that date's windows, so the two cannot meet on one window.
    const byKey = new Map();
    TOPIC_TYPES.forEach((type) => {
      const key = topicIconKey(type);
      byKey.set(key, [...(byKey.get(key) ?? []), type]);
    });
    const shared = [...byKey.values()].filter((types) => types.length > 1);
    expect(shared).toEqual([['KING_TIDE', 'SPRING_TIDE']]);
    expect(topicIconKey('KING_TIDE')).toBe('wave');
  });

  it.each(TOPIC_TYPES)('%s is decorative: aria-hidden and not focusable', (type) => {
    const svg = iconOf(type);
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.getAttribute('focusable')).toBe('false');
  });

  it('passes className through', () => {
    const { container } = render(<TopicIcon type="MIST" className="size-3" />);
    expect(container.querySelector('svg').getAttribute('class')).toBe('size-3');
  });
});
