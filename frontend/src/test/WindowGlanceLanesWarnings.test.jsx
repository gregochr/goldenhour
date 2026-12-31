/**
 * The warning lanes, {@code WindowWarningLanes} (weather-warnings-plan.md W3).
 *
 * <p>What breaks if these fail: the credit is printed twice, lost or nested in the lane's button, the level word is missing from a lane, a lane has no accessible destination, the source
 * line is lost, the stale admission is lost, or the phone copy repeats a lane on a day it does not cover.
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import WindowGlanceLanes from '../components/WindowGlanceLanes.jsx';
import WindowWarningLanes from '../components/WindowWarningLanes.jsx';
import { ATTRIBUTION, METOFFICE_URL, warning } from './warningsFixture.js';

const wLane = (over = {}) => ({
  key: 'w1@2026-10-24',
  warning: warning({ warningId: 'w1', level: 'AMBER', weatherTypes: ['SNOW'] }),
  startCol: 1,
  endCol: 2,
  row: 1,
  dates: ['2026-10-24', '2026-10-25'],
  firstCardKey: '2026-10-24:SUNSET',
  tappable: true,
  ...over,
});

const footer = (over = {}) => ({
  showAttribution: true, stale: false, lastCheckedAt: '2026-10-24T10:00:00Z', attribution: ATTRIBUTION,
  href: METOFFICE_URL, ...over,
});

afterEach(cleanup);

/** The lanes and their source line. */
const lanes = (props) => render(<WindowWarningLanes warningLanes={[]} {...props} />);

describe('warning lanes on the desktop grid', () => {
  it('draws each warning on its own row and columns, with the credit once on the last lane', () => {
    lanes({
      warningLanes: [wLane(), wLane({ key: 'w2@2026-10-25', row: 2, startCol: 2, endCol: 2, dates: ['2026-10-25'],
        warning: warning({ warningId: 'w2', level: 'YELLOW' }) })],
      footer: footer(),
    });
    const items = screen.getByTestId('wf-warning-lanes').children;
    expect([...items].map((li) => li.getAttribute('data-testid'))).toEqual([
      'wf-warning-lane-item', 'wf-warning-lane-item',
    ]);
    expect([...items].map((li) => li.style.getPropertyValue('--lr'))).toEqual(['1', '2']);
    expect(items[0].style.getPropertyValue('--ls')).toBe('1');
    expect(items[0].style.getPropertyValue('--le')).toBe('3');
    expect(screen.getAllByTestId('warning-attribution')).toHaveLength(1);
    expect(within(items[1]).getByTestId('wf-warning-lane-credit')).toBeInTheDocument();
    expect(within(items[0]).queryByTestId('wf-warning-lane-credit')).toBeNull();
  });
  it('prints the level word, the weather type and the Updated label, with no icon', () => {
    render(<WindowWarningLanes
      warningLanes={[wLane({ warning: warning({ warningId: 'w1', level: 'RED', weatherTypes: ['RAIN'], updated: true }) })]}
    />);
    const lane = screen.getByTestId('wf-warning-lane');
    expect(lane).toHaveTextContent('Red Warning: rain');
    expect(within(lane).getByTestId('wf-warning-lane-updated')).toHaveTextContent('Updated');
    expect(lane.querySelector('svg, img')).toBeNull();
    // The level colour is the chip's, not the lane's: the lane carries no fill.
    expect(within(lane).getByTestId('wf-warning-lane-chip').className).toContain('bg-[#ca0a37]');
    expect(lane.className).not.toContain('bg-');
  });

  it.each([
    ['YELLOW', 'Yellow', 'bg-[#ffe923]', 'text-black'],
    ['AMBER', 'Amber', 'bg-[#ff9900]', 'text-black'],
    ['RED', 'Red', 'bg-[#ca0a37]', 'text-white'],
  ])('draws a %s warning as a filled level chip, then the hazard in plain ink', (level, word, fill, ink) => {
    render(<WindowWarningLanes
      warningLanes={[wLane({ warning: warning({ warningId: 'w1', level, weatherTypes: ['RAIN', 'WIND'] }) })]}
    />);
    const lane = screen.getByTestId('wf-warning-lane');
    const chip = within(lane).getByTestId('wf-warning-lane-chip');
    expect(chip).toHaveTextContent(new RegExp(`^${word}$`));
    expect(chip.className).toContain(fill);
    expect(chip.className).toContain(ink);
    // The hazard is outside the chip and carries no fill of its own.
    const hazard = lane.querySelector('.wf-wlane-text');
    expect(hazard).toHaveTextContent('Warning: rain and wind');
    expect(chip).not.toContainElement(hazard);
    expect(hazard.className).not.toMatch(/bg-|text-(black|white)/);
  });

  it('prints just "Warning" after the chip for a warning with no hazard type', () => {
    render(<WindowWarningLanes warningLanes={[wLane({ warning: warning({ warningId: 'w1', level: 'AMBER', weatherTypes: [] }) })]} />);
    expect(screen.getByTestId('wf-warning-lane').querySelector('.wf-wlane-text')).toHaveTextContent(/^Warning$/);
  });

  it('names the lane from its content, with the span and the destination, so the visible words are in the name', () => {
    render(<WindowWarningLanes warningLanes={[wLane()]} onTap={() => {}} />);
    const button = screen.getByRole('button', { name: /^Amber Warning: snow, .*Saturday to Sunday, opens that window on the map$/ });
    expect(button).toBeInTheDocument();
  });

  it('opens the first window when pressed', () => {
    const onWarningTap = vi.fn();
    const lane = wLane();
    render(<WindowWarningLanes warningLanes={[lane]} onTap={onWarningTap} />);
    fireEvent.click(screen.getByTestId('wf-warning-lane'));
    expect(onWarningTap).toHaveBeenCalledWith(lane);
  });

  it('is plain text, not a button, when the strip cannot open the window or gives no handler', () => {
    const { unmount } = render(
      <WindowWarningLanes warningLanes={[wLane({ tappable: false })]} onTap={() => {}} />,
    );
    expect(screen.getByTestId('wf-warning-lane').tagName).toBe('DIV');
    expect(screen.queryByRole('button')).toBeNull();
    unmount();
    render(<WindowWarningLanes warningLanes={[wLane()]} />);
    expect(screen.getByTestId('wf-warning-lane').tagName).toBe('DIV');
    expect(screen.getByTestId('wf-warning-lane')).not.toHaveTextContent('opens the');
  });

  it('prints an unknown level neutral with its own word, and draws nothing for a lane with no level', () => {
    render(<WindowWarningLanes
      warningLanes={[
        wLane({ warning: warning({ warningId: 'u', level: 'PURPLE', weatherTypes: [] }) }),
        wLane({ key: 'n', row: 2, warning: warning({ warningId: 'n', level: '' }) }),
      ]}
    />);
    const lanes = screen.getAllByTestId('wf-warning-lane');
    expect(lanes).toHaveLength(1);
    expect(lanes[0]).toHaveTextContent('Purple Warning');
    expect(within(lanes[0]).getByTestId('wf-warning-lane-chip').className).toContain('bg-chip');
  });

  it('carries the attribution and the Met Office link under the lanes', () => {
    render(<WindowWarningLanes warningLanes={[wLane()]} footer={footer()} />);
    expect(screen.getByTestId('warning-attribution')).toHaveTextContent(ATTRIBUTION);
    expect(screen.getByTestId('warning-source-link')).toHaveAttribute('href', METOFFICE_URL);
  });

  it('prints the stale admission with no lanes at all, never an all-clear', () => {
    render(<WindowWarningLanes
      warningLanes={[]}
      footer={footer({ showAttribution: false, stale: true })}
    />);
    expect(screen.getByTestId('warning-stale')).toHaveTextContent('Last checked');
    expect(screen.getByTestId('warning-source-link')).toHaveAttribute('href', METOFFICE_URL);
    expect(document.body.textContent).not.toMatch(/no warnings/i);
  });

  it('renders nothing with no lanes, no warnings and a footer with nothing to say', () => {
    const { container } = render(
      <WindowWarningLanes warningLanes={[]} footer={footer({ showAttribution: false })} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe('the stale line sits in the warnings\' own columns', () => {
  const span = (warningLanes, sourceFooter = footer({ stale: true })) => {
    lanes({ warningLanes, footer: sourceFooter });
    const li = screen.getByTestId('wf-warning-lane-footer');
    return [li.style.getPropertyValue('--ls'), li.style.getPropertyValue('--le'), li.style.getPropertyValue('--lr')];
  };

  it('spans one warning exactly', () => {
    expect(span([wLane({ startCol: 2, endCol: 3 })])).toEqual(['2', '4', '2']);
  });

  it('spans two adjacent warnings', () => {
    expect(span([wLane(), wLane({ key: 'w2', row: 2, startCol: 3, endCol: 3 })])).toEqual(['1', '4', '3']);
  });

  it('spans two warnings that are apart, from the first start to the last end', () => {
    expect(span([wLane({ startCol: 1, endCol: 1 }), wLane({ key: 'w2', startCol: 3, endCol: 3 })])).toEqual(['1', '4', '2']);
  });

  it('keeps the full width for a stale-only line', () => {
    expect(span([], footer({ showAttribution: false, stale: true }))).toEqual(['1', '-1', '1']);
  });
});

describe('warning lanes on the phone', () => {
  it('draws only the lanes that cover the day, in its own cell, with no inline grid placement', () => {
    lanes({
      date: '2026-10-24',
      warningLanes: [wLane(), wLane({ key: 'w3', dates: ['2026-10-26'], warning: warning({ warningId: 'w3' }) })],
    });
    const cell = screen.getByTestId('wf-warning-lanes-day');
    const items = within(cell).getAllByRole('listitem');
    expect(items[0]).toHaveAttribute('data-testid', 'wf-warning-lane-item');
    expect(within(cell).getAllByTestId('wf-warning-lane')).toHaveLength(1);
    expect(items[0].getAttribute('style')).toBeNull();
    expect(within(cell).getByTestId('wf-warning-lane')).toHaveTextContent('Amber Warning: snow');
  });

  it('lists a day\'s lanes most severe first whatever row they hold on the grid, with the credit on the last', () => {
    lanes({
      date: '2026-10-24',
      footer: footer(),
      warningLanes: [
        wLane({ key: 'y', row: 1, warning: warning({ warningId: 'y', level: 'YELLOW' }) }),
        wLane({ key: 'r', row: 2, warning: warning({ warningId: 'r', level: 'RED', weatherTypes: ['RAIN'] }) }),
      ],
    });
    expect(screen.getAllByTestId('wf-warning-lane').map((l) => l.dataset.level)).toEqual(['RED', 'YELLOW']);
    const last = screen.getAllByTestId('wf-warning-lane-item')[1];
    expect(within(last).getByTestId('wf-warning-lane-credit')).toBeInTheDocument();
    expect(screen.getAllByTestId('warning-attribution')).toHaveLength(1);
  });

  it('speaks the day it is on', () => {
    lanes({ date: '2026-10-25', warningLanes: [wLane()], onTap: () => {} });
    expect(screen.getByRole('button', { name: /Amber Warning: snow, Sunday, opens that window on the map/ })).toBeInTheDocument();
  });

  it('renders nothing for a day with no warning lane and no footer', () => {
    const { container } = render(<WindowWarningLanes date="2026-10-27" warningLanes={[wLane()]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the stale line in a day cell that has nothing else', () => {
    lanes({ date: '2026-10-27', footer: footer({ showAttribution: false, stale: true }) });
    expect(screen.getByTestId('warning-stale')).toBeInTheDocument();
  });
});

describe('warning lanes and the credit under the cards', () => {
  it('prints only the stale line when a lane under the cards carries the credit', () => {
    lanes({ footer: footer({ showAttribution: false, stale: true }), creditElsewhere: true });
    expect(screen.getByTestId('warning-stale')).toBeInTheDocument();
    expect(screen.queryByTestId('warning-attribution')).toBeNull();
  });

  it('leads the day block with the Yellow lane, then the watched date, then the topic', () => {
    const yellow = wLane({ startCol: 1, endCol: 1, dates: ['2026-10-24'], warning: warning({ warningId: 'y', level: 'YELLOW' }) });
    render(<WindowGlanceLanes
      lanes={[{
        key: 'tide', type: 'SPRING_TIDE', name: 'Spring tide', colour: '#000', startCol: 1, endCol: 1,
        dates: ['2026-10-24'], startsBefore: false, endsAfter: false,
      }]}
      watchedLanes={[{
        key: 'w', name: 'Meteors', kind: 'static', date: '2026-10-24', dates: ['2026-10-24'], startCol: 1, endCol: 1,
      }]}
      columns={['2026-10-24', '2026-10-25']}
      warningLanes={[yellow]}
      warningFooter={footer()}
      onTap={() => {}}
      canTap={() => null}
    />);
    const items = [...screen.getByTestId('wf-glance-lanes').children];
    expect(items.map((li) => li.textContent.match(/Yellow|Meteors|Spring tide/)?.[0]))
      .toEqual(['Yellow', 'Meteors', 'Spring tide']);
    expect(items.map((li) => li.dataset.besideWarning)).toEqual([undefined, undefined, undefined]);
    expect(within(items[0]).getByTestId('wf-warning-lane-credit')).toBeInTheDocument();
  });

  it('marks a lane sharing the warning\'s row, so it keeps its own height', () => {
    render(<WindowGlanceLanes
      lanes={[{
        key: 'tide', type: 'SPRING_TIDE', name: 'Spring tide', colour: '#000', startCol: 2, endCol: 2,
        dates: ['2026-10-25'], startsBefore: false, endsAfter: false,
      }]}
      columns={['2026-10-24', '2026-10-25']}
      warningLanes={[wLane({ startCol: 1, endCol: 1, dates: ['2026-10-24'] })]}
      onTap={() => {}}
      canTap={() => null}
    />);
    const items = [...screen.getByTestId('wf-glance-lanes').children];
    expect(items.map((li) => li.dataset.besideWarning)).toEqual([undefined, 'true']);
    expect(screen.queryByTestId('wf-warning-lane-credit')).toBeNull();
  });

  it('marks a watched lane sharing the warning\'s row too', () => {
    render(<WindowGlanceLanes
      lanes={[]}
      watchedLanes={[{
        key: 'w', name: 'Meteors', kind: 'static', date: '2026-10-25', dates: ['2026-10-25'], startCol: 2, endCol: 2,
      }]}
      columns={['2026-10-24', '2026-10-25']}
      warningLanes={[wLane({ startCol: 1, endCol: 1, dates: ['2026-10-24'] })]}
      onTap={() => {}}
    />);
    expect(screen.getByTestId('wf-watched-lane-item')).toHaveAttribute('data-beside-warning', 'true');
  });
});
