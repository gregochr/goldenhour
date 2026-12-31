/**
 * This week's day, families and blocks: one chip per family per day with only served words, at most three lanes before
 * "+N more", the night apart from the day, and labels only where something sits under them. TODAY is Sat 24 Oct 2026.
 */
import React, { useState } from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import WindowGlanceLanes from '../components/WindowGlanceLanes.jsx';
import useFurtherAheadShellState from '../hooks/useFurtherAheadShellState.js';
import { buildGlanceLanes } from '../utils/fourDayTiles.js';
import { blockLabel } from '../utils/dayBlockLabel.js';
import { buildFourDayTiles } from './topicHost.js';

const TODAY = '2026-10-24';
const SUN = '2026-10-25';
const MON = '2026-10-26';
const TUE = '2026-10-27';
const YESTERDAY = '2026-10-23';
const DATES = [TODAY, SUN, MON, TUE];

const topic = (type, date, eventType, over = {}) => ({
  type, label: type, date, eventType, night: false, ...over,
});
const snow = (type, inFamily, eventType = 'SUNRISE', over = {}) => topic(type, SUN, eventType, {
  family: 'SNOW', familyLabel: 'Snow', glance: { weather: true, value: `${type} value`, inFamily }, ...over,
});
const night = (type, date = SUN, over = {}) => topic(type, date, 'NIGHT', { night: true, ...over });

function lanesFor(hotTopics, { away = [], builderArgs = {} } = {}) {
  const { days } = buildFourDayTiles({ todayStr: TODAY, hotTopics, ...builderArgs });
  return buildGlanceLanes(days, DATES.map((date) => ({ date, live: !away.includes(date) })), hotTopics);
}

function Harness({ hotTopics, date = null, onTap = () => {}, ...rest }) {
  const [open, setOpen] = useState(() => new Set());
  const toggle = (key) => setOpen((prev) => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  });
  return (
    <WindowGlanceLanes
      lanes={lanesFor(hotTopics, rest)}
      columns={DATES}
      date={date}
      today={TODAY}
      openKeys={open}
      onToggle={toggle}
      onTap={onTap}
    />
  );
}

afterEach(cleanup);

describe('one chip per family per day', () => {
  it('draws the served family name and the served inFamily parts in served order, each once', () => {
    const [lane, ...rest] = lanesFor([
      snow('SNOW_FRESH', 'lying, fresh ~5 cm'), snow('SNOW_FRESH', null, 'SUNSET'),
      snow('SNOW_POSSIBLE', 'possible'), snow('SNOW_TOPS', 'tops: Helvellyn'), snow('SNOW_MIST', 'possible'),
    ]);
    expect(rest).toEqual([]);
    expect(lane).toMatchObject({ name: 'Snow', detail: 'lying, fresh ~5 cm · possible · tops: Helvellyn' });
    expect(lane.dates).toEqual([SUN]);
  });

  it('names a one-member family by its label, and prints no detail a member never served', () => {
    const [lane] = lanesFor([snow('SNOW_TOPS', null)]);
    expect(lane).toMatchObject({ name: 'Snow', detail: null });
  });

  it('says the members in the spoken name when there is more than one', () => {
    render(<Harness hotTopics={[snow('SNOW_FRESH', 'lying'), snow('SNOW_TOPS', 'tops: Helvellyn')]} />);
    const lane = screen.getByTestId('wf-glance-lane');
    expect(lane).toHaveAccessibleName(/^Snow lying · tops: Helvellyn, includes .+, .+, Sunday/);
  });

  it('keeps a topic with no family as itself, with its own glance value (an old cached payload)', () => {
    const lanes = lanesFor([
      topic('SNOW_FRESH', SUN, 'SUNRISE', { glance: { weather: true, value: 'fresh' } }),
      topic('SNOW_TOPS', SUN, 'SUNRISE', { glance: { weather: true, value: 'tops' } }),
    ]);
    expect(lanes.map((l) => l.detail)).toEqual(['fresh', 'tops']);
  });

  it('sits the family at its first member\'s place in the served list', () => {
    const lanes = lanesFor([topic('DUST', SUN, 'SUNSET'), snow('SNOW_FRESH', 'lying'),
      topic('EQUINOX', SUN, null), snow('SNOW_TOPS', 'tops')]);
    expect(lanes.map((l) => l.name)).toEqual(['Dust', 'Snow', 'Equinox']);
  });

  it('takes type, event and door from the first member whose window can still be opened', () => {
    const morning = snow('SNOW_FRESH', 'lying', 'SUNRISE');
    const evening = snow('SNOW_TOPS', 'tops', 'SUNSET');
    const [lane] = lanesFor([morning, evening], { builderArgs: { openableKeys: new Set([`${SUN}:SUNSET`]) } });
    expect(lane).toMatchObject({
      type: 'SNOW_FRESH', tapType: 'SNOW_TOPS', target: `${SUN}:SUNSET`,
      mapDoor: { date: SUN, eventType: 'SUNSET' },
    });
  });

  it('takes the first member when none can be opened', () => {
    const [lane] = lanesFor([snow('SNOW_FRESH', 'lying'), snow('SNOW_TOPS', 'tops', 'SUNSET')]);
    expect(lane).toMatchObject({ tapType: 'SNOW_FRESH', mapDoor: { date: SUN, eventType: 'SUNRISE' } });
  });
});

describe('the night apart', () => {
  it('puts a night topic that covers its day in the night block, after the day block', () => {
    render(<Harness hotTopics={[night('AURORA'), topic('DUST', SUN, 'SUNSET')]} />);
    const lists = screen.getAllByRole('list');
    expect(lists.map((l) => l.getAttribute('data-block'))).toEqual(['day', 'night']);
    expect(screen.getAllByTestId('wf-lane-label').map((l) => l.textContent))
      .toEqual(['Also tomorrow', 'Tomorrow night']);
    expect(within(screen.getByTestId('wf-night-lanes')).getByTestId('wf-glance-lane'))
      .toHaveAttribute('data-topic', 'AURORA');
  });

  it('keeps last night\'s aurora, seen only as this morning\'s tail, out of "Tonight"', () => {
    const [lane] = lanesFor([night('AURORA', YESTERDAY)]);
    expect(lane).toMatchObject({ night: false, dates: [TODAY] });
  });

  it('does the same for the morning after an away day', () => {
    const [lane] = lanesFor([night('AURORA', SUN)], { away: [SUN] });
    expect(lane).toMatchObject({ night: false, dates: [MON] });
  });

  it('keeps a topic without the night flag in the day block', () => {
    expect(lanesFor([topic('AURORA', SUN, 'NIGHT', { night: false })])[0].night).toBe(false);
  });
});

describe('the desktop grid: two named lists, each night a stack', () => {
  const day = ['DUST', 'INVERSION', 'EQUINOX', 'BLUEBELL'].map((t) => topic(t, SUN, 'SUNSET'));
  const nights = [night('AURORA'), night('NLC'), night('METEOR', MON)];
  const testIds = (el) => [...el.children].map((child) => child.getAttribute('data-testid') ?? child.getAttribute('role'));

  it('orders the grid: day labels, the day list, day buttons, then each night in date order', () => {
    render(<Harness hotTopics={[...day, ...nights]} />);
    expect(testIds(screen.getByTestId('wf-lane-grid')))
      .toEqual(['wf-lane-label', 'wf-glance-lanes', 'wf-lane-more', 'wf-night-lanes']);
    const stacks = screen.getAllByTestId('wf-night-stack');
    expect(stacks.map((s) => within(s).getByTestId('wf-lane-label').textContent))
      .toEqual(['Tomorrow night', 'Monday night']);
    expect([...stacks[0].children].map((c) => c.tagName)).toEqual(['DIV', 'UL']);
  });

  it('keeps "At night" a list of its own items, the stacks presentational', () => {
    render(<Harness hotTopics={[...day, ...nights]} />);
    const list = screen.getByRole('list', { name: 'At night' });
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent.match(/^[A-Z]+/i)[0]))
      .toEqual(['Aurora', 'NLC', 'Meteors']);
    expect(within(screen.getByRole('list', { name: 'Also this week' })).getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getAllByTestId('wf-night-stack').every((s) => s.getAttribute('role') === 'none')).toBe(true);
  });

  it('opens a night\'s "+N more" in place, a list item, pointing at the night list', () => {
    render(<Harness hotTopics={['AURORA', 'NLC', 'METEOR'].map((t) => night(t))} />);
    const list = screen.getByRole('list', { name: 'At night' });
    const button = screen.getByRole('button', { name: '+1 more, Tomorrow night' });
    expect(button).toHaveAttribute('aria-controls', list.id);
    expect(button.parentElement).toHaveAttribute('role', 'listitem');
    button.focus();
    fireEvent.click(button);
    expect(within(list).getAllByTestId('wf-glance-lane')).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Show fewer, Tomorrow night' })).toBe(button);
    expect(button).toHaveFocus();
  });
});

describe('at most three, then "+N more"', () => {
  const five = ['DUST', 'INVERSION', 'EQUINOX', 'CLEARANCE', 'MIST'].map((t) => topic(t, SUN, 'SUNSET'));

  it('shows three in served order and a button naming its day, which opens the rest in place', () => {
    render(<Harness hotTopics={five} />);
    const types = () => screen.getAllByTestId('wf-glance-lane').map((l) => l.getAttribute('data-topic'));
    expect(types()).toEqual(['DUST', 'INVERSION', 'EQUINOX']);
    const button = screen.getByRole('button', { name: '+2 more, Also tomorrow' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveAttribute('aria-controls', screen.getByTestId('wf-glance-lanes').id);
    button.focus();
    fireEvent.click(button);
    expect(types()).toEqual(['DUST', 'INVERSION', 'EQUINOX', 'CLEARANCE', 'MIST']);
    expect(button).toHaveAccessibleName('Show fewer, Also tomorrow');
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(button).toHaveFocus();
    fireEvent.click(button);
    expect(types()).toHaveLength(3);
  });

  it('caps a night at two', () => {
    render(<Harness hotTopics={['AURORA', 'NLC', 'METEOR'].map((t) => night(t))} />);
    expect(screen.getAllByTestId('wf-glance-lane')).toHaveLength(2);
    expect(screen.getByRole('button', { name: '+1 more, Tomorrow night' })).toBeInTheDocument();
  });

  it('caps a phone day alone, and draws no button under the cap', () => {
    render(<Harness hotTopics={five.slice(0, 3)} date={SUN} />);
    expect(screen.queryByTestId('wf-lane-more')).toBeNull();
    cleanup();
    render(<Harness hotTopics={five} date={SUN} />);
    expect(screen.getByRole('button', { name: '+2 more, Also tomorrow' })).toBeInTheDocument();
  });
});

describe('labels only over lanes', () => {
  it('draws no label and nothing else for a week with no topic', () => {
    const { container } = render(<Harness hotTopics={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('draws no night label on a phone day whose lanes are all the day\'s', () => {
    render(<Harness hotTopics={[topic('DUST', SUN, 'SUNSET')]} date={SUN} />);
    expect(screen.getAllByTestId('wf-lane-label').map((l) => l.textContent)).toEqual(['Also tomorrow']);
  });

  it('names each day, and the night, in words', () => {
    expect([TODAY, SUN, TUE].map((d) => blockLabel(d, TODAY, 'day')))
      .toEqual(['Also today', 'Also tomorrow', 'Also on Tuesday']);
    expect([TODAY, SUN, TUE].map((d) => blockLabel(d, TODAY, 'night')))
      .toEqual(['Tonight', 'Tomorrow night', 'Tuesday night']);
  });
});

describe('the opened blocks live in the shell', () => {
  it('toggles a key on and off, and keeps the toggle stable', () => {
    const { result } = renderHook(() => useFurtherAheadShellState());
    const { toggle } = result.current.laneBlocks;
    act(() => toggle(`${SUN}:day`));
    expect(result.current.laneBlocks.open.has(`${SUN}:day`)).toBe(true);
    expect(result.current.laneBlocks.toggle).toBe(toggle);
    act(() => toggle(`${SUN}:day`));
    expect(result.current.laneBlocks.open.size).toBe(0);
  });
});

describe('a day never loses a lane to another day\'s cap', () => {
  const fill = (date) => ['DUST', 'INVERSION', 'EQUINOX'].map((t) => topic(t, date, 'SUNSET'));
  const tideRun = [SUN, MON, TUE].map((date, i) => topic('SPRING_TIDE', date, 'SUNSET', {
    tideRun: { runStart: SUN, runEnd: TUE, day: i + 1, count: 3 },
  }));

  it('draws a run broken by a full day as two lanes, and keeps "Show fewer" in place with focus', () => {
    render(<Harness hotTopics={[...fill(MON), ...tideRun]} />);
    const tides = () => screen.getAllByTestId('wf-glance-lane').filter((l) => l.dataset.topic === 'SPRING_TIDE');
    expect(tides().map((l) => l.closest('li').style.getPropertyValue('--ls'))).toEqual(['2', '4']);
    expect(tides()[0]).toHaveAttribute('data-ends-after', 'true');
    expect(tides()[1]).toHaveAttribute('data-starts-before', 'true');
    const button = screen.getByTestId('wf-lane-more');
    button.focus();
    fireEvent.click(button);
    expect(tides()).toHaveLength(1);
    fireEvent.click(button);
    expect(tides()).toHaveLength(2);
    expect(screen.getByTestId('wf-lane-more')).toBe(button);
    expect(button).toHaveFocus();
  });

  it('names each list', () => {
    render(<Harness hotTopics={[topic('DUST', SUN, 'SUNSET'), night('AURORA')]} />);
    expect(screen.getByRole('list', { name: 'Also this week' })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'At night' })).toBeInTheDocument();
    cleanup();
    render(<Harness hotTopics={[topic('DUST', SUN, 'SUNSET'), night('AURORA')]} date={SUN} />);
    expect(screen.getByRole('list', { name: 'Also tomorrow' })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Tomorrow night' })).toBeInTheDocument();
  });
});
