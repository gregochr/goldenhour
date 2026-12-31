import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import WindowControl from '../components/map/WindowControl.jsx';

const TODAY = '2026-09-02';

const night = (date, extra = {}) => ({
  id: `night:${date}`, kind: 'astro', eventType: 'ASTRO', date, dayLabel: date === TODAY ? 'Tonight' : 'Later',
  time: '22:00', scored: true, verdict: 'MAYBE', badges: [], ...extra,
});
const NIGHT_ROWS = [night(TODAY), night('2026-09-03', { scored: false })];

function nightNav(overrides = {}) {
  return {
    mode: 'night',
    nightOffered: true,
    nights: [{ date: TODAY }, { date: '2026-09-03' }],
    activeRow: NIGHT_ROWS[0],
    setMode: vi.fn(),
    ...overrides,
  };
}

function control(props = {}) {
  const onSelect = vi.fn();
  render(
    <WindowControl events={NIGHT_ROWS} activeIndex={0} onSelect={onSelect} todayStr={TODAY} nightNav={nightNav()} {...props} />,
  );
  return { onSelect };
}

const next = () => screen.getByTestId('wf-win-next');
const radios = () => screen.getAllByTestId('sun-night-option');

describe('the Sun | Night switch in the window control', () => {
  it('is a radio group before the steppers, checked on the mode', () => {
    control();
    const group = screen.getByRole('radiogroup', { name: 'Sun or night' });
    expect(radios().map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'true']);
    expect(group.compareDocumentPosition(screen.getByTestId('wf-win-prev')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('asks for the mode pressed', () => {
    const nav = nightNav();
    control({ nightNav: nav });
    fireEvent.click(radios()[0]);
    expect(nav.setMode).toHaveBeenCalledWith('sun');
  });

  it('keeps its arrow keys to itself: they move the choice and never step the window', () => {
    const nav = nightNav();
    const { onSelect } = control({ nightNav: nav });
    fireEvent.keyDown(radios()[1], { key: 'ArrowLeft' });
    expect(nav.setMode).toHaveBeenCalledWith('sun');
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('stays when there is no window at all, with no steppers or pill', () => {
    control({ events: [], activeIndex: -1 });
    expect(screen.getByRole('radiogroup', { name: 'Sun or night' })).toBeInTheDocument();
    expect(screen.queryByTestId('wf-win-prev')).not.toBeInTheDocument();
    expect(screen.queryByTestId('wf-win-pill')).not.toBeInTheDocument();
  });

  it('draws nothing at all with no window and no night offered', () => {
    const { container } = render(<WindowControl events={[]} activeIndex={-1} onSelect={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('the last night', () => {
  it('disables › and says how far ahead nights are forecast', () => {
    control({ activeIndex: 1 });
    expect(next()).toBeDisabled();
    expect(next()).toHaveAccessibleDescription('Nights are forecast four days ahead');
    expect(next()).toHaveAttribute('title', 'Nights are forecast four days ahead');
  });

  it('says nothing of the kind before the last night, or in Sun', () => {
    control();
    expect(next()).toBeEnabled();
    expect(screen.queryByTestId('wf-win-last-night')).not.toBeInTheDocument();
  });

  it('says nothing about older stored days, which are Sun windows', () => {
    control({ emptyOlderDayLabel: 'Sun 30' });
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(screen.queryByText(/No stored forecast/)).not.toBeInTheDocument();
  });
});

describe('the night list', () => {
  it('names each night by date, event and served verdict', () => {
    control();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(within(screen.getByTestId('wf-win-listbox')).getAllByRole('option').map((o) => o.textContent))
      .toEqual(['Tonight · Dark sky · Maybe', 'Thu 3 · Not scored yet']);
  });

  it('draws no kind chip on the pill or a night row', () => {
    control();
    fireEvent.click(screen.getByTestId('wf-win-pill'));
    expect(document.querySelector('.wf-hc-sun')).toBeNull();
  });
});
