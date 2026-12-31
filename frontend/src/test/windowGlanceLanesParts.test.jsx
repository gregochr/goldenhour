/**
 * What each part of {@code WindowGlanceLanes} (topic lane, warning lane, watched lane, source line) draws, asserted
 * through roles, accessible names and the lanes' own test-ids. What breaks if these fail: a lane's name, its
 * button-or-text choice, its grid placement, its dotted and faded edges or its tap arguments move, which the screen's
 * CSS and screen-reader names depend on. Dates: 2026-12-06 is a Sunday.
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import Lanes from '../components/WindowGlanceLanes.jsx';
import WindowWarningLanes from '../components/WindowWarningLanes.jsx';
import { WatchedPlan } from '../components/WindowGlanceLanesParts.jsx';

const COLUMNS = ['2026-12-05', '2026-12-06', '2026-12-07'];
const WindowGlanceLanes = (props) => <Lanes columns={COLUMNS} {...props} />;

afterEach(cleanup);

const PLAN = {
  event: 'sunset 15:40', best: { name: 'Bamburgh', rating: 4 }, tideOnLight: true, dow: 'Mon',
};

const topic = (over = {}) => ({
  key: 'L', type: 'AURORA', name: 'Aurora', colour: '#abc', startCol: 2, endCol: 3, row: 1, detail: 'Kp 5',
  detailDate: '2026-12-07', peak: '2026-12-07', startsBefore: true, endsAfter: false,
  dates: ['2026-12-06', '2026-12-07'], mapDoor: { date: '2026-12-07', eventType: 'SUNSET' },
  watched: { date: null, plan: PLAN }, ...over,
});

const warn = (over = {}) => ({
  key: 'W', startCol: 1, endCol: 2, row: 1, dates: ['2026-12-06'], tappable: true,
  warning: { level: 'AMBER', weatherTypes: ['SNOW'], updated: true, warningId: 'w' }, ...over,
});

const footer = {
  showAttribution: true, stale: false, lastCheckedAt: '2026-12-06T08:00:00Z', attribution: 'Met Office data',
  href: 'https://x.y/',
};

const watchedLane = (over = {}) => ({
  key: 'T', name: 'King tide', kind: 'window', date: '2026-12-06', dates: ['2026-12-06'], plan: null,
  tappable: false, ...over,
});

const NAME_DESKTOP = 'Aurora Kp 5 Mon sunset 15:40, best Bamburgh 4 stars, tide on the light, peak Monday, on Monday, '
  + 'Sunday to Monday, began earlier, watching, opens the Map that evening';
const NAME_PHONE = 'Aurora Kp 5 sunset 15:40, best Bamburgh 4 stars, tide on the light, peak Monday, on Monday, '
  + 'Monday, continues from Sunday, watching, opens the Map that evening';

describe('a topic lane on the desktop', () => {
  it('is a button named by its visible name, detail, plan and spoken tail', () => {
    render(<WindowGlanceLanes lanes={[topic()]} onTap={() => {}} />);
    expect(screen.getByRole('button', { name: NAME_DESKTOP })).toBeInTheDocument();
  });

  it('wears its type, span, colour, watched mark and dotted start, and no faded end', () => {
    render(<WindowGlanceLanes lanes={[topic()]} onTap={() => {}} />);
    const lane = screen.getByTestId('wf-glance-lane');
    expect(lane).toHaveAttribute('type', 'button');
    expect(lane).toHaveClass('wf-lane');
    expect(lane).toHaveAttribute('data-topic', 'AURORA');
    expect(lane).toHaveAttribute('data-span', 'multi');
    expect(lane).toHaveAttribute('style', '--c: #abc;');
    expect(lane).toHaveAttribute('data-starts-before', 'true');
    expect(lane).not.toHaveAttribute('data-ends-after');
    expect(lane).toHaveAttribute('data-watched', 'true');
    expect(within(lane).getByTestId('bookmark-mark')).toBeInTheDocument();
  });

  it('sits in the desktop grid on its columns and row inside the lanes list', () => {
    render(<WindowGlanceLanes lanes={[topic()]} onTap={() => {}} />);
    const list = screen.getByTestId('wf-glance-lanes');
    const item = within(list).getByRole('listitem');
    expect(item).toHaveClass('wf-lane-item');
    expect(item).toHaveAttribute('style', '--ls: 2; --le: 4; --lr: 1;');
  });

  it('prints the PEAK tag, the detail and the plan clause with its day name and arrow', () => {
    render(<WindowGlanceLanes lanes={[topic()]} onTap={() => {}} />);
    expect(screen.getByText('Peak')).toHaveClass('wf-lane-peak');
    expect(screen.getByText('Kp 5')).toHaveClass('wf-lane-val');
    expect(screen.getByTestId('wf-watched-plan')).toHaveTextContent(/^Mon sunset 15:40, best Bamburgh 4★4 stars, tide on the light ›$/);
  });

  it('names no day in the plan clause for a one-day lane', () => {
    render(<WindowGlanceLanes lanes={[topic({ dates: ['2026-12-06'], detailDate: '2026-12-06', peak: '2026-12-06', startsBefore: false })]} onTap={() => {}} />);
    expect(screen.getByRole('button', {
      name: 'Aurora Kp 5 sunset 15:40, best Bamburgh 4 stars, tide on the light, peak Sunday, Sunday, watching, '
        + 'opens the Map that evening',
    })).toBeInTheDocument();
    expect(screen.getByTestId('wf-watched-plan')).toHaveTextContent(/^sunset 15:40, /);
  });

  it('fades the end of a lane that goes on', () => {
    render(<WindowGlanceLanes lanes={[topic({ endsAfter: true, startsBefore: false })]} onTap={() => {}} />);
    const lane = screen.getByTestId('wf-glance-lane');
    expect(lane).toHaveAttribute('data-ends-after', 'true');
    expect(lane).not.toHaveAttribute('data-starts-before');
  });

  it('calls onTap with the lane, its button and null', () => {
    const onTap = vi.fn();
    const lane = topic();
    render(<WindowGlanceLanes lanes={[lane]} onTap={onTap} />);
    const button = screen.getByRole('button', { name: NAME_DESKTOP });
    fireEvent.click(button);
    expect(onTap).toHaveBeenCalledTimes(1);
    expect(onTap).toHaveBeenCalledWith(expect.objectContaining({ type: lane.type }), button, null);
  });

  it('asks canTap with the lane and null', () => {
    const canTap = vi.fn(() => true);
    const lane = topic();
    render(<WindowGlanceLanes lanes={[lane]} onTap={() => {}} canTap={canTap} />);
    expect(canTap).toHaveBeenCalledWith(expect.objectContaining({ type: lane.type }), null);
  });
});

describe('a topic lane on the phone', () => {
  it('is a button named relative to its own day, in a day cell with no grid placement', () => {
    render(<WindowGlanceLanes lanes={[topic()]} date="2026-12-07" onTap={() => {}} />);
    expect(screen.getByRole('button', { name: NAME_PHONE })).toBeInTheDocument();
    const cell = screen.getByTestId('wf-glance-lanes-day');
    expect(screen.queryByTestId('wf-glance-lanes')).toBeNull();
    expect(within(cell).getByRole('listitem')).not.toHaveAttribute('style');
    expect(screen.getByTestId('wf-watched-plan')).toHaveTextContent(/^sunset 15:40, /);
  });

  it('fades the start on a day after the first and not the end on a day before the last', () => {
    render(<WindowGlanceLanes lanes={[topic({ startsBefore: false, endsAfter: true })]} date="2026-12-07" onTap={() => {}} />);
    const lane = screen.getByTestId('wf-glance-lane');
    expect(lane).toHaveAttribute('data-starts-before', 'true');
    expect(lane).toHaveAttribute('data-ends-after', 'true');
  });

  it('leaves the start crisp on the first day of a lane that did not begin earlier', () => {
    render(<WindowGlanceLanes lanes={[topic({ startsBefore: false, endsAfter: true })]} date="2026-12-06" onTap={() => {}} />);
    const lane = screen.getByTestId('wf-glance-lane');
    expect(lane).not.toHaveAttribute('data-starts-before');
    expect(lane).not.toHaveAttribute('data-ends-after');
  });

  it('calls onTap with the phone day as the third argument', () => {
    const onTap = vi.fn();
    const lane = topic();
    render(<WindowGlanceLanes lanes={[lane]} date="2026-12-07" onTap={onTap} />);
    const button = screen.getByRole('button', { name: NAME_PHONE });
    fireEvent.click(button);
    expect(onTap).toHaveBeenCalledWith(expect.objectContaining({ key: 'L' }), button, '2026-12-07');
  });

  it('asks canTap with the phone day', () => {
    const canTap = vi.fn(() => true);
    const lane = topic();
    render(<WindowGlanceLanes lanes={[lane]} date="2026-12-06" onTap={() => {}} canTap={canTap} />);
    expect(canTap).toHaveBeenCalledWith(expect.objectContaining({ key: 'L' }), '2026-12-06');
  });

  it('renders nothing for a day no lane covers', () => {
    const { container } = render(<WindowGlanceLanes lanes={[topic()]} date="2026-12-09" onTap={() => {}} />);
    expect(container.innerHTML).toBe('');
  });
});

describe('a topic lane with no route or a different route', () => {
  const plain = () => topic({
    watched: null, peak: null, detail: null, mapDoor: null, startsBefore: false, dates: ['2026-12-06'],
  });

  it('is plain text, not a button, with no type and no watched mark', () => {
    render(<WindowGlanceLanes lanes={[plain()]} canTap={() => false} onTap={() => {}} />);
    expect(screen.queryByRole('button')).toBeNull();
    const lane = screen.getByTestId('wf-glance-lane');
    expect(lane).not.toHaveAttribute('type');
    expect(lane).not.toHaveAttribute('data-watched');
    expect(lane).toHaveTextContent(/^Aurora, Sunday$/);
    expect(screen.queryByText('Peak')).toBeNull();
  });

  it('does nothing when the plain text is clicked', () => {
    const onTap = vi.fn();
    render(<WindowGlanceLanes lanes={[plain()]} canTap={() => false} onTap={onTap} />);
    fireEvent.click(screen.getByTestId('wf-glance-lane'));
    expect(onTap).not.toHaveBeenCalled();
  });

  it('is a button by default when canTap is not given, and draws no watched lane', () => {
    render(<WindowGlanceLanes lanes={[plain()]} onTap={() => {}} />);
    expect(screen.getByRole('button', { name: 'Aurora, Sunday' })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.queryByTestId('wf-watched-lane-item')).toBeNull();
  });

  it('speaks the watched destination when canTap answers watched', () => {
    render(
      <WindowGlanceLanes
        lanes={[topic({ watched: { date: '2026-12-08', plan: PLAN }, mapDoor: null })]}
        canTap={() => 'watched'}
        onTap={() => {}}
      />,
    );
    expect(screen.getByRole('button', {
      name: 'Aurora Kp 5 Mon sunset 15:40, best Bamburgh 4 stars, tide on the light, peak Monday, on Monday, '
        + 'Sunday to Monday, began earlier, watching, opens the map on Tuesday sunset at Bamburgh',
    })).toBeInTheDocument();
  });

  it('speaks the plain window destination when canTap answers a route that is not watched', () => {
    render(
      <WindowGlanceLanes
        lanes={[topic({ watched: { date: '2026-12-08', plan: PLAN }, mapDoor: null, target: 't', peak: null })]}
        canTap={() => true}
        onTap={() => {}}
      />,
    );
    expect(screen.getByRole('button', {
      name: 'Aurora Kp 5 Mon sunset 15:40, best Bamburgh 4 stars, tide on the light, on Monday, '
        + 'Sunday to Monday, began earlier, watching, opens that window on the map',
    })).toBeInTheDocument();
  });
});

describe('a warning lane', () => {
  it('is a button named by its level words, updated tag and spoken tail when the strip can open it', () => {
    const onTap = vi.fn();
    const lane = warn();
    render(<WindowWarningLanes warningLanes={[lane]} onTap={onTap} />);
    const button = screen.getByRole('button', { name: 'Amber Warning: snow Updated, Sunday, opens that window on the map' });
    fireEvent.click(button);
    expect(onTap).toHaveBeenCalledTimes(1);
    expect(onTap).toHaveBeenCalledWith(lane);
  });

  it('wears the level colour classes and data-level, and the updated tag', () => {
    render(<WindowWarningLanes warningLanes={[warn()]} onTap={() => {}} />);
    const lane = screen.getByTestId('wf-warning-lane');
    expect(lane).toHaveClass('wf-wlane');
    expect(within(lane).getByTestId('wf-warning-lane-chip')).toHaveClass('wf-wchip', 'bg-[#ff9900]', 'text-black');
    expect(lane).toHaveAttribute('data-level', 'AMBER');
    expect(lane).toHaveAttribute('type', 'button');
    expect(screen.getByTestId('wf-warning-lane-updated')).toHaveTextContent(/^Updated$/);
    expect(screen.getByTestId('wf-warning-lane-updated')).toHaveClass('wf-wlane-upd');
  });

  it('sits in the desktop grid on its columns and row', () => {
    render(<WindowWarningLanes warningLanes={[warn()]} />);
    expect(screen.getByTestId('wf-warning-lane-item')).toHaveClass('wf-lane-item');
    expect(screen.getByTestId('wf-warning-lane-item')).toHaveAttribute('style', '--ls: 1; --le: 3; --lr: 1;');
  });

  it('is plain text when the strip gave no tap handler, and the phone names its day', () => {
    render(
      <WindowWarningLanes date="2026-12-06" warningLanes={[warn({ warning: { level: 'RED', weatherTypes: [] } })]} />,
    );
    expect(screen.queryByRole('button')).toBeNull();
    const lane = screen.getByTestId('wf-warning-lane');
    expect(lane).toHaveClass('wf-wlane');
    expect(within(lane).getByTestId('wf-warning-lane-chip')).toHaveClass('wf-wchip', 'bg-[#ca0a37]', 'text-white');
    expect(lane).toHaveAttribute('data-level', 'RED');
    expect(lane).toHaveTextContent(/^Red Warning, Sunday$/);
    expect(screen.getByTestId('wf-warning-lane-item')).not.toHaveAttribute('style');
  });

  it('is plain text when the lane is not marked tappable, even with a handler', () => {
    render(
      <WindowWarningLanes warningLanes={[warn({ tappable: false })]} onTap={() => {}} />,
    );
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByTestId('wf-warning-lane')).toHaveTextContent(/^Amber Warning: snow Updated, Sunday$/);
  });

  it('draws nothing for a warning with no level', () => {
    render(<WindowWarningLanes warningLanes={[warn({ warning: { level: null } })]} />);
    expect(screen.queryByTestId('wf-warning-lane-item')).toBeNull();
  });

  it('speaks a multi-day desktop warning as first to last', () => {
    render(
      <WindowWarningLanes warningLanes={[warn({ tappable: false, dates: ['2026-12-06', '2026-12-08'] })]} />,
    );
    expect(screen.getByTestId('wf-warning-lane')).toHaveTextContent(/^Amber Warning: snow Updated, Sunday to Tuesday$/);
  });
});

describe('the source line and the watched lane', () => {
  it('puts the credit beside the lane, outside its button, and draws no line of its own', () => {
    render(<WindowWarningLanes warningLanes={[warn()]} footer={footer} onTap={() => {}} />);
    const credit = screen.getByTestId('wf-warning-lane-credit');
    expect(within(credit).getByTestId('warning-attribution')).toHaveTextContent('Met Office data');
    expect(within(screen.getByTestId('wf-warning-lane')).queryByTestId('warning-attribution')).toBeNull();
    expect(screen.queryByTestId('wf-warning-lane-footer')).toBeNull();
  });

  it('keeps the stale line on its own row after the warnings, with the credit still once on the lane', () => {
    render(<WindowWarningLanes warningLanes={[warn()]} footer={{ ...footer, stale: true }} />);
    const line = screen.getByTestId('wf-warning-lane-footer');
    expect(line).toHaveClass('wf-lane-item', 'wf-warnfoot');
    expect(line).toHaveAttribute('style', '--ls: 1; --le: 3; --lr: 2;');
    expect(within(line).getByTestId('warning-stale')).toBeInTheDocument();
    expect(screen.getAllByTestId('warning-attribution')).toHaveLength(1);
  });

  it('gives a source line on the phone no placement', () => {
    render(<WindowWarningLanes warningLanes={[]} date="2026-12-06" footer={footer} />);
    const line = screen.getByTestId('wf-warning-lane-footer');
    expect(line).toHaveClass('wf-lane-item', 'wf-warnfoot');
    expect(line).not.toHaveAttribute('style');
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(within(line).getByTestId('warning-attribution')).toBeInTheDocument();
  });

  it('gives a stale-only desktop source line the full width on the first row, with its own credit', () => {
    render(<WindowWarningLanes warningLanes={[]} footer={{ ...footer, showAttribution: false, stale: true }} />);
    expect(screen.getByTestId('wf-warning-lane-footer')).toHaveAttribute('style', '--ls: 1; --le: -1; --lr: 1;');
    expect(screen.getByTestId('warning-attribution')).toBeInTheDocument();
  });

  it('draws a watched lane as plain text with its mark, plan line, spoken tail and first-row placement', () => {
    render(<WindowGlanceLanes lanes={[]} watchedLanes={[watchedLane()]} onTap={() => {}} />);
    const item = screen.getByTestId('wf-watched-lane-item');
    expect(item).toHaveClass('wf-lane-item');
    expect(item).toHaveAttribute('style', '--ls: 2; --le: 3; --lr: 1;');
    const lane = within(item).getByTestId('wf-watched-lane');
    expect(lane).toHaveClass('wf-lane', 'wf-wtlane');
    expect(lane).toHaveAttribute('data-kind', 'window');
    expect(lane).not.toHaveAttribute('type');
    expect(lane).toHaveTextContent(/^King tide clear-sky check on the night, watching, Sunday$/);
    expect(within(lane).getByTestId('bookmark-mark')).toBeInTheDocument();
    expect(screen.getByTestId('wf-watched-plan')).toHaveTextContent(/^clear-sky check on the night$/);
  });

  it('draws a tappable watched lane as a button that calls onWatchedTap with the lane and its button', () => {
    const onWatchedTap = vi.fn();
    const lane = watchedLane({ tappable: true, plan: { event: 'sunrise 07:54' } });
    render(<WindowGlanceLanes lanes={[]} watchedLanes={[lane]} onWatchedTap={onWatchedTap} onTap={() => {}} />);
    const button = screen.getByRole('button', { name: 'King tide sunrise 07:54, watching, Sunday, opens that window on the map' });
    expect(button).toHaveAttribute('type', 'button');
    fireEvent.click(button);
    expect(onWatchedTap).toHaveBeenCalledTimes(1);
    expect(onWatchedTap).toHaveBeenCalledWith(expect.objectContaining({ key: 'T', tappable: true }), button);
  });

  it('draws a watched lane marked tappable as plain text when there is no handler', () => {
    render(<WindowGlanceLanes lanes={[]} watchedLanes={[watchedLane({ tappable: true })]} onTap={() => {}} />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('puts a run on the top row and a watched date under it', () => {
    render(
      <WindowGlanceLanes
        lanes={[topic({ watched: null })]}
        watchedLanes={[watchedLane()]}
        onTap={() => {}}
      />,
    );
    expect(screen.getByTestId('wf-watched-lane-item')).toHaveAttribute('style', '--ls: 2; --le: 3; --lr: 2;');
    expect(screen.getByTestId('wf-glance-lane').closest('li')).toHaveAttribute('style', '--ls: 2; --le: 4; --lr: 1;');
  });
});

describe('the strip and the plan clause defaults', () => {
  it('renders nothing when there is nothing to draw', () => {
    const { container } = render(<WindowGlanceLanes lanes={[]} onTap={() => {}} />);
    expect(container.innerHTML).toBe('');
  });

  // Fresh load: the module-level defaults are static, so only a re-import exercises them.
  it('draws a lane as a button and no watched lane after a fresh module load, with no canTap or watched prop', async () => {
    vi.resetModules();
    const { default: Fresh } = await import('../components/WindowGlanceLanes.jsx');
    render(<Fresh columns={COLUMNS} lanes={[topic({ watched: null, peak: null, detail: null, mapDoor: null })]} onTap={() => {}} />);
    expect(screen.getByRole('button', { name: 'Aurora, Sunday to Monday, began earlier' })).toBeInTheDocument();
    expect(screen.queryByTestId('wf-watched-lane-item')).toBeNull();
  });

  it('prints the arrow after a watched plan, and no day name, by default', () => {
    const { container } = render(<WatchedPlan plan={{ event: 'sunrise 07:54', dow: 'Mon' }} />);
    expect(container).toHaveTextContent(/^sunrise 07:54 ›$/);
  });
});
