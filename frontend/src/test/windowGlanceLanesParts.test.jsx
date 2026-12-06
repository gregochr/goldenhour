/**
 * The exact structure each part of {@code WindowGlanceLanes} draws (topic lane, warning lane, watched lane, source
 * line), through the public component. What breaks if these fail: a lane's classes, data attributes, grid placement,
 * spoken tail or tap arguments move, which the screen's CSS and screen-reader names depend on.
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import WindowGlanceLanes from '../components/WindowGlanceLanes.jsx';

afterEach(cleanup);

const BOOKMARK = '<svg class="wf-bookmark wf-wt-mark" viewBox="0 0 12 16" width="10" height="13" aria-hidden="true" '
  + 'focusable="false" data-testid="bookmark-mark" data-form="filled"><path d="M1.5 .5h9v15l-4.5-3.7-4.5 3.7z" '
  + 'fill="currentColor"></path></svg>';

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
  key: 'T', name: 'King tide', kind: 'window', date: '2026-12-06', startCol: 1, endCol: 1, row: 1, plan: null,
  tappable: false, ...over,
});

const PLAN_HTML = 'sunset 15:40<span aria-hidden="true"> · </span><span class="sr-only">,</span> best Bamburgh 4'
  + '<span aria-hidden="true">★</span> <span class="sr-only">stars</span><span aria-hidden="true"> · </span>'
  + '<span class="sr-only">,</span> tide on the light<span aria-hidden="true"> ›</span>';

describe('a topic lane', () => {
  it('draws the desktop button, grid placement, swatch, mark, name, peak, detail, plan and spoken tail exactly', () => {
    const { container } = render(<WindowGlanceLanes lanes={[topic()]} onTap={() => {}} />);
    expect(container.innerHTML).toBe(
      '<ul class="wf-lanes" data-testid="wf-glance-lanes"><li class="wf-lane-item" style="--ls: 2; --le: 4; --lr: 1;">'
      + '<button type="button" class="wf-lane" style="--c: #abc;" data-topic="AURORA" data-span="multi" '
      + 'data-starts-before="true" data-testid="wf-glance-lane" data-watched="true">'
      + `<span class="wf-lane-sw" aria-hidden="true"></span>${BOOKMARK}<span class="wf-lane-name">Aurora</span>`
      + '<span class="wf-lane-peak" aria-hidden="true">PEAK</span> <span class="wf-lane-val">Kp 5</span> '
      + `<span class="wf-lane-val wf-wt-plan" data-testid="wf-watched-plan">Mon ${PLAN_HTML}</span>`
      + '<span class="sr-only">, peak Monday, on Monday, Sunday to Monday, began earlier, watching, '
      + 'opens the Map that evening</span></button></li></ul>',
    );
  });

  it('draws the phone cell for a day with no grid placement, no day name in the plan and day-relative speech', () => {
    const { container } = render(<WindowGlanceLanes lanes={[topic()]} date="2026-12-07" onTap={() => {}} />);
    expect(container.innerHTML).toBe(
      '<div class="wf-lanecell" data-testid="wf-glance-lanes-day"><ul class="wf-lanes"><li class="wf-lane-item">'
      + '<button type="button" class="wf-lane" style="--c: #abc;" data-topic="AURORA" data-span="multi" '
      + 'data-starts-before="true" data-testid="wf-glance-lane" data-watched="true">'
      + `<span class="wf-lane-sw" aria-hidden="true"></span>${BOOKMARK}<span class="wf-lane-name">Aurora</span>`
      + '<span class="wf-lane-peak" aria-hidden="true">PEAK</span> <span class="wf-lane-val">Kp 5</span> '
      + `<span class="wf-lane-val wf-wt-plan" data-testid="wf-watched-plan">${PLAN_HTML}</span>`
      + '<span class="sr-only">, peak Monday, on Monday, Monday, continues from Sunday, watching, '
      + 'opens the Map that evening</span></button></li></ul></div>',
    );
  });

  it('draws a lane with no route as a div with no type or click and no data-watched', () => {
    const { container } = render(
      <WindowGlanceLanes
        lanes={[topic({ watched: null, peak: null, detail: null, mapDoor: null, startsBefore: false, dates: ['2026-12-06'] })]}
        canTap={() => false}
        onTap={() => {}}
      />,
    );
    expect(container.innerHTML).toBe(
      '<ul class="wf-lanes" data-testid="wf-glance-lanes"><li class="wf-lane-item" style="--ls: 2; --le: 4; --lr: 1;">'
      + '<div class="wf-lane" style="--c: #abc;" data-topic="AURORA" data-testid="wf-glance-lane">'
      + '<span class="wf-lane-sw" aria-hidden="true"></span><span class="wf-lane-name">Aurora</span>'
      + '<span class="sr-only">, Sunday</span></div></li></ul>',
    );
  });

  it('calls onTap with the lane, its button and null on the desktop', () => {
    const onTap = vi.fn();
    const lane = topic();
    render(<WindowGlanceLanes lanes={[lane]} onTap={onTap} />);
    fireEvent.click(screen.getByTestId('wf-glance-lane'));
    expect(onTap).toHaveBeenCalledTimes(1);
    expect(onTap).toHaveBeenCalledWith(lane, screen.getByTestId('wf-glance-lane'), null);
  });

  it('calls onTap with the phone day as the third argument', () => {
    const onTap = vi.fn();
    const lane = topic();
    render(<WindowGlanceLanes lanes={[lane]} date="2026-12-07" onTap={onTap} />);
    fireEvent.click(screen.getByTestId('wf-glance-lane'));
    expect(onTap).toHaveBeenCalledWith(lane, screen.getByTestId('wf-glance-lane'), '2026-12-07');
  });

  it('asks canTap with the lane and the phone day, and with null on the desktop', () => {
    const canTap = vi.fn(() => true);
    const lane = topic();
    render(<WindowGlanceLanes lanes={[lane]} onTap={() => {}} canTap={canTap} />);
    expect(canTap).toHaveBeenCalledWith(lane, null);
    cleanup();
    const canTapPhone = vi.fn(() => true);
    render(<WindowGlanceLanes lanes={[lane]} date="2026-12-06" onTap={() => {}} canTap={canTapPhone} />);
    expect(canTapPhone).toHaveBeenCalledWith(lane, '2026-12-06');
  });

  it('uses the watched destination in the tail only when canTap answers watched', () => {
    render(
      <WindowGlanceLanes
        lanes={[topic({ watched: { date: '2026-12-08', plan: PLAN }, mapDoor: null })]}
        canTap={() => 'watched'}
        onTap={() => {}}
      />,
    );
    expect(document.querySelector('.sr-only:last-child').textContent)
      .toBe(', peak Monday, on Monday, Sunday to Monday, began earlier, watching, '
        + 'opens the map on Tuesday sunset at Bamburgh');
  });
});

describe('a warning lane', () => {
  it('draws a tappable lane as a button with level classes, the updated tag, placement and tail', () => {
    const onTap = vi.fn();
    const lane = warn();
    const { container } = render(
      <WindowGlanceLanes lanes={[]} warningLanes={[lane]} onWarningTap={onTap} onTap={() => {}} />,
    );
    expect(container.innerHTML).toBe(
      '<ul class="wf-lanes" data-testid="wf-glance-lanes"><li class="wf-lane-item" '
      + 'data-testid="wf-warning-lane-item" style="--ls: 1; --le: 3; --lr: 1;">'
      + '<button type="button" class="wf-wlane bg-[#ff9900] text-black" data-testid="wf-warning-lane" '
      + 'data-level="AMBER"><span>Amber warning of snow</span> '
      + '<span data-testid="wf-warning-lane-updated" class="wf-wlane-upd">Updated</span>'
      + '<span class="sr-only">, Sunday, opens that window on the map</span></button></li></ul>',
    );
    fireEvent.click(screen.getByTestId('wf-warning-lane'));
    expect(onTap).toHaveBeenCalledTimes(1);
    expect(onTap).toHaveBeenCalledWith(lane);
  });

  it('draws a lane with no tap handler as a div, on the phone with no placement and the day spoken', () => {
    const { container } = render(
      <WindowGlanceLanes
        lanes={[]}
        date="2026-12-06"
        warningLanes={[warn({ warning: { level: 'RED', weatherTypes: [] } })]}
        onTap={() => {}}
      />,
    );
    expect(container.innerHTML).toBe(
      '<div class="wf-lanecell" data-testid="wf-glance-lanes-day"><ul class="wf-lanes">'
      + '<li class="wf-lane-item" data-testid="wf-warning-lane-item">'
      + '<div class="wf-wlane bg-[#ca0a37] text-white" data-testid="wf-warning-lane" data-level="RED">'
      + '<span>Red warning</span><span class="sr-only">, Sunday</span></div></li></ul></div>',
    );
  });

  it('draws a lane that is not marked tappable as a div even with a handler', () => {
    render(
      <WindowGlanceLanes lanes={[]} warningLanes={[warn({ tappable: false })]} onWarningTap={() => {}} onTap={() => {}} />,
    );
    expect(screen.getByTestId('wf-warning-lane').tagName).toBe('DIV');
  });

  it('draws nothing for a warning with no level', () => {
    const { container } = render(
      <WindowGlanceLanes lanes={[]} warningLanes={[warn({ warning: { level: null } })]} onTap={() => {}} />,
    );
    expect(container.innerHTML).toBe('<ul class="wf-lanes" data-testid="wf-glance-lanes"></ul>');
  });

  it('speaks a multi-day desktop warning as first to last', () => {
    render(
      <WindowGlanceLanes
        lanes={[]}
        warningLanes={[warn({ tappable: false, dates: ['2026-12-06', '2026-12-08'] })]}
        onTap={() => {}}
      />,
    );
    expect(screen.getByTestId('wf-warning-lane').lastChild.textContent).toBe(', Sunday to Tuesday');
  });
});

describe('the source line and the watched lane', () => {
  it('places the source line on the row after the warnings, in their columns, and the watched lane after it', () => {
    const { container } = render(
      <WindowGlanceLanes
        lanes={[]}
        warningLanes={[warn()]}
        warningFooter={footer}
        watchedLanes={[watchedLane()]}
        onTap={() => {}}
      />,
    );
    const items = container.querySelector('ul').children;
    expect(items).toHaveLength(3);
    expect(items[1].getAttribute('class')).toBe('wf-lane-item wf-warnfoot');
    expect(items[1].getAttribute('data-testid')).toBe('wf-warning-lane-footer');
    expect(items[1].getAttribute('style')).toBe('--ls: 1; --le: 3; --lr: 2;');
    expect(items[1].firstChild.getAttribute('data-testid')).toBe('warning-footer');
    expect(items[2].outerHTML).toBe(
      '<li class="wf-lane-item" data-testid="wf-watched-lane-item" style="--ls: 1; --le: 2; --lr: 3;">'
      + '<div class="wf-lane wf-wtlane" data-testid="wf-watched-lane" data-kind="window">'
      + `<span class="wf-wtlane-name">${BOOKMARK}<span class="wf-lane-name">King tide</span></span> `
      + '<span class="wf-lane-val wf-wt-plan" data-testid="wf-watched-plan">clear-sky check on the night</span>'
      + '<span class="sr-only">, watching, Sunday</span></div></li>',
    );
  });

  it('gives a stale-only source line on the phone no placement and no warnings above it', () => {
    const { container } = render(
      <WindowGlanceLanes lanes={[]} date="2026-12-06" warningFooter={footer} onTap={() => {}} />,
    );
    const item = container.querySelector('li');
    expect(item.getAttribute('style')).toBeNull();
    expect(item.getAttribute('class')).toBe('wf-lane-item wf-warnfoot');
    expect(container.querySelectorAll('li')).toHaveLength(1);
  });

  it('gives a desktop source line with no warnings the full width on the first row', () => {
    const { container } = render(
      <WindowGlanceLanes lanes={[]} warningFooter={{ ...footer, showAttribution: false, stale: true }} onTap={() => {}} />,
    );
    expect(container.querySelector('li').getAttribute('style')).toBe('--ls: 1; --le: -1; --lr: 1;');
  });

  it('draws a tappable watched lane as a button that calls onWatchedTap with the lane and its button', () => {
    const onWatchedTap = vi.fn();
    const lane = watchedLane({ tappable: true, plan: { event: 'sunrise 07:54' } });
    render(<WindowGlanceLanes lanes={[]} watchedLanes={[lane]} onWatchedTap={onWatchedTap} onTap={() => {}} />);
    const button = screen.getByTestId('wf-watched-lane');
    expect(button.tagName).toBe('BUTTON');
    expect(button.getAttribute('type')).toBe('button');
    expect(button.lastChild.textContent).toBe(', watching, Sunday, opens that window on the map');
    fireEvent.click(button);
    expect(onWatchedTap).toHaveBeenCalledTimes(1);
    expect(onWatchedTap).toHaveBeenCalledWith(lane, button);
  });

  it('draws a watched lane marked tappable as a div when there is no handler', () => {
    render(<WindowGlanceLanes lanes={[]} watchedLanes={[watchedLane({ tappable: true })]} onTap={() => {}} />);
    expect(screen.getByTestId('wf-watched-lane').tagName).toBe('DIV');
  });

  it('offsets the watched lanes by the warning rows plus the source line', () => {
    const { container } = render(
      <WindowGlanceLanes
        lanes={[topic({ watched: null })]}
        warningLanes={[warn({ row: 2 })]}
        warningFooter={footer}
        watchedLanes={[watchedLane({ row: 2 })]}
        onTap={() => {}}
      />,
    );
    const items = container.querySelector('ul').children;
    expect(items[2].getAttribute('style')).toBe('--ls: 1; --le: 2; --lr: 5;');
    expect(items[3].getAttribute('style')).toBe('--ls: 2; --le: 4; --lr: 6;');
  });
});

describe('the whole strip', () => {
  it('renders nothing when there is nothing to draw', () => {
    const { container } = render(<WindowGlanceLanes lanes={[]} onTap={() => {}} />);
    expect(container.innerHTML).toBe('');
  });

  it('renders nothing for a phone day no lane covers', () => {
    const { container } = render(<WindowGlanceLanes lanes={[topic()]} date="2026-12-09" onTap={() => {}} />);
    expect(container.innerHTML).toBe('');
  });
});

describe('the module defaults and the plan clause', () => {
  it('draws every lane as a button and no watched lane when canTap and watchedLanes are not given', async () => {
    // Fresh load: the defaults are module-level constants, evaluated once at import.
    vi.resetModules();
    const { default: Fresh } = await import('../components/WindowGlanceLanes.jsx');
    const { container } = render(<Fresh lanes={[topic({ watched: null })]} onTap={() => {}} />);
    expect(container.querySelectorAll('button')).toHaveLength(1);
    expect(container.querySelectorAll('li')).toHaveLength(1);
    expect(container.querySelector('[data-testid="wf-watched-lane-item"]')).toBeNull();
  });

  it('prints the arrow after a watched plan by default', async () => {
    const { WatchedPlan } = await import('../components/WindowGlanceLanesParts.jsx');
    const { container } = render(<WatchedPlan plan={{ event: 'sunrise 07:54', dow: 'Mon' }} />);
    expect(container.innerHTML).toBe('sunrise 07:54<span aria-hidden="true"> ›</span>');
  });

  it('prints the day name in the plan only for a multi-day desktop lane', () => {
    const one = topic({ dates: ['2026-12-06'], startsBefore: false });
    render(<WindowGlanceLanes lanes={[one]} onTap={() => {}} />);
    expect(screen.getByTestId('wf-watched-plan').textContent.startsWith('sunset 15:40')).toBe(true);
    cleanup();
    render(<WindowGlanceLanes lanes={[topic()]} onTap={() => {}} />);
    expect(screen.getByTestId('wf-watched-plan').textContent.startsWith('Mon sunset 15:40')).toBe(true);
  });

  it('speaks the plain window destination, not the watched one, when the route is not watched', () => {
    render(
      <WindowGlanceLanes
        lanes={[topic({ watched: { date: '2026-12-08', plan: PLAN }, mapDoor: null, target: 't', peak: null })]}
        canTap={() => true}
        onTap={() => {}}
      />,
    );
    expect(document.querySelector('.sr-only:last-child').textContent)
      .toBe(', on Monday, Sunday to Monday, began earlier, watching, opens that window on the map');
  });
});
