/**
 * The window button says sunrise or sunset: a glyph against the time, and the word beside the day. Both are decoration
 * to assistive technology, which hears the kind once at the head of the pill's name, as before.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import WindowControl from '../components/map/WindowControl.jsx';

const SUN_UP = 'M8.5 6L12 2.5L15.5 6';
const SUN_DOWN = 'M8.5 6L12 9.5L15.5 6';

const row = (extra = {}) => ({
  id: 'solar:2026-09-02:SUNRISE', kind: 'solar', eventType: 'SUNRISE', date: '2026-09-02', label: 'Tomorrow',
  dayLabel: 'Tomorrow', time: '08:29', scored: true, bestRating: 3, badges: [], ...extra,
});
const sunset = (extra = {}) => row({ id: 'solar:2026-09-02:SUNSET', eventType: 'SUNSET', time: '15:57', ...extra });

const draw = (events, props = {}) => render(
  <WindowControl events={events} activeIndex={0} onSelect={vi.fn()} {...props} />,
);
const pill = () => screen.getByTestId('wf-win-pill');
const glyph = () => pill().querySelector('svg.wf-win-sun');
const word = () => pill().querySelector('.wf-win-kind');
const line = () => pill().querySelector('.wf-win-kindline');

describe('WindowControl: sunrise or sunset on the pill', () => {
  it.each([
    ['sunrise', row(), SUN_UP],
    ['sunset', sunset(), SUN_DOWN],
    ['past sunrise', row({ past: true }), SUN_UP],
    ['past sunset', sunset({ past: true }), SUN_DOWN],
  ])('draws the %s glyph, hidden from assistive technology', (_, event, shape) => {
    draw([event]);
    expect(glyph().querySelector('path').getAttribute('d')).toContain(shape);
    expect(glyph()).toHaveAttribute('aria-hidden', 'true');
  });

  it.each([['sunrise', row()], ['sunset', sunset()]])('writes "%s" after the day, unspoken', (kind, event) => {
    draw([event]);
    expect(word()).toHaveTextContent(kind);
    expect(word()).toHaveAttribute('aria-hidden', 'true');
    expect(pill().querySelector('.wf-win-label')).toHaveTextContent(`Tomorrow ${kind}`);
  });

  it.each([['Sunrise', row()], ['Sunset', sunset()], ['Sunrise', row({ past: true })]])(
    'gives the phone its own "%s" line, unspoken and outside the label', (kind, event) => {
      draw([event]);
      expect(line()).toHaveTextContent(kind);
      expect(line()).toHaveAttribute('aria-hidden', 'true');
      expect(line().parentElement).toBe(pill());
    },
  );

  it('draws no phone line while the time is still pending', () => {
    draw([row({ time: null, timePending: true })]);
    expect(line()).toBeNull();
    expect(glyph()).not.toBeNull();
  });

  it('puts the glyph directly before the time', () => {
    draw([row()]);
    expect(glyph().nextElementSibling).toBe(pill().querySelector('.wf-win-time'));
  });

  it.each([
    ['sunrise', row(), /^Sunrise\s*Tomorrow\s*08:29$/],
    ['sunset', sunset(), /^Sunset\s*Tomorrow\s*15:57$/],
  ])('keeps the pill\'s name, saying %s once and first', (_, event, name) => {
    draw([event]);
    expect(pill()).toHaveAccessibleName(name);
  });

  it.each([
    ['a night row', [{ ...row(), id: 'n', kind: 'astro', eventType: 'ASTRO' }], {}],
    ['the High-water row', [row({ id: 'hw', kind: 'hw', eventType: 'HIGH_WATER' })], {}],
    ['a fetch in flight', [row()], { olderDayLoadingLabel: 'Tue 1' }],
    ['no matching window', [row()], { activeIndex: -1 }],
  ])('draws neither glyph nor word for %s', (_, events, props) => {
    draw(events, props);
    expect(glyph()).toBeNull();
    expect(word()).toBeNull();
    expect(line()).toBeNull();
  });
});
