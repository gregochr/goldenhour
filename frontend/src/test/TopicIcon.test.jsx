import React from 'react';
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import TopicIcon, { TOPIC_ICON_TYPES, topicIconKey } from '../components/map/TopicIcon.jsx';

// The backend's 21 topic types, plus BIG_SEAS (a client-side chip). Held as a literal on
// purpose, as windowFirstTopics.test.js does: a new backend type must be added here by hand.
const TOPIC_TYPES = [
  'ECLIPSE', 'LUNAR_ECLIPSE', 'SUPERMOON', 'EQUINOX', 'KING_TIDE', 'AURORA', 'METEOR',
  'STORM_SURGE', 'INVERSION', 'SNOW_TOPS', 'SNOW_MIST', 'SNOW_FRESH', 'SNOW_POSSIBLE', 'DUST', 'CLEARANCE',
  'BLUEBELL', 'NLC', 'SPRING_TIDE', 'MIST', 'SEA_MIST',
  'FROST_MIST', 'BIG_SEAS',
  // This week's client-side dark-sky card.
  'DARK_SKY',
];

// The two licensed fills: KING_TIDE's full moon and ECLIPSE's dark disc.
const LICENSED_FILLS = ['KING_TIDE', 'ECLIPSE'];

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

  it('draws KING_TIDE and SPRING_TIDE differently: an open moon for spring, a full moon for king', () => {
    const king = iconOf('KING_TIDE');
    const spring = iconOf('SPRING_TIDE');
    expect(king.innerHTML).not.toBe(spring.innerHTML);
    expect(king.querySelector('circle[fill="currentColor"]')).not.toBeNull();
    expect(spring.querySelector('circle[fill="currentColor"]')).toBeNull();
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

  it('gives every type its own drawing', () => {
    const drawings = TOPIC_TYPES.map((type) => iconOf(type).innerHTML);
    expect(new Set(drawings).size).toBe(TOPIC_TYPES.length);
    TOPIC_TYPES.forEach((type) => expect(topicIconKey(type)).toBe(type));
  });

  // The review's "clashes" (docs/design/topic-icons-v2/): the app already means something else by these shapes.
  it('draws mist as straight fog lines, not the wavy ≈ the app uses for tides', () => {
    const d = iconOf('MIST').querySelector('path').getAttribute('d');
    expect(d).not.toMatch(/[cs]/i);
  });

  it('does not draw aurora or noctilucent clouds as the Ask sparkle', () => {
    const SPARKLE = 'M8 1.5 9.4 6.6 14.5 8 9.4 9.4 8 14.5 6.6 9.4 1.5 8 6.6 6.6Z';
    expect(iconOf('AURORA').innerHTML).not.toContain(SPARKLE);
    expect(iconOf('NLC').innerHTML).not.toMatch(/M8 2 9 5\.5/);
  });

  it('draws big seas as a wave, with no lightning bolt left anywhere', () => {
    expect(iconOf('BIG_SEAS').querySelector('[fill="currentColor"]')).toBeNull();
  });

  it.each(TOPIC_TYPES)('%s is decorative: aria-hidden and not focusable', (type) => {
    const svg = iconOf(type);
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.getAttribute('focusable')).toBe('false');
  });

  it('draws snow possible as a flake over a dashed, empty ground line: three separate dashes', () => {
    const d = iconOf('SNOW_POSSIBLE').querySelector('path').getAttribute('d');
    expect(d.match(/M\d+ 14h2/g)).toHaveLength(3);
    expect(iconOf('SNOW_FRESH').querySelector('path').getAttribute('d')).not.toMatch(/ 14h/);
  });

  it('passes className through', () => {
    const { container } = render(<TopicIcon type="MIST" className="size-3" />);
    expect(container.querySelector('svg').getAttribute('class')).toBe('size-3');
  });
});
