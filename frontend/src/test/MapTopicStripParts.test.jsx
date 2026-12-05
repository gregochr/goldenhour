import React from 'react';
import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import MapTopicStrip from '../components/map/MapTopicStrip.jsx';
import {
  AURORA, BIG_SEAS, HW_TICKS, KING, stripGrid,
} from './mapTopicStripFixtures.js';

vi.mock('../context/GuideContext.jsx', async () => (await import('./guideContextMock.js')).guideContextMock);

/** The strip, open by default and with the King tide chip on the window on screen. */
function renderStrip(over = {}) {
  const props = {
    grid: stripGrid(),
    currentTypes: ['KING_TIDE'],
    onToggleType: vi.fn(),
    onPick: vi.fn(),
    open: true,
    ...over,
  };
  return { ...render(<MapTopicStrip {...props} />), props };
}

const byId = (id) => screen.getByTestId(id);

afterEach(() => window.localStorage.clear());

describe('the open grid: header rows', () => {
  it('draws an up arrow for each sunrise column and a down arrow for each sunset column', () => {
    const { container } = renderStrip();
    const arrows = [...container.querySelectorAll('.wf-tl-x')].map((el) => el.textContent);
    expect(arrows).toEqual(['↑', '↓', '↑', '↓', '↑', '↓', '↑', '↓']);
  });

  it('places each arrow in the second header row, in its own column', () => {
    const { container } = renderStrip();
    const areas = [...container.querySelectorAll('.wf-tl-x')].map((el) => el.getAttribute('style'));
    expect(areas[0]).toBe('grid-area: 2 / 2;');
    expect(areas[7]).toBe('grid-area: 2 / 9;');
  });

  it('marks Thursday as today and Friday as the day of the window on screen', () => {
    renderStrip();
    expect(byId('wf-topic-strip-day-2026-12-10').getAttribute('data-today')).toBe('true');
    expect(byId('wf-topic-strip-day-2026-12-10').getAttribute('data-current-day')).toBeNull();
    expect(byId('wf-topic-strip-day-2026-12-11').getAttribute('data-today')).toBeNull();
    expect(byId('wf-topic-strip-day-2026-12-11').getAttribute('data-current-day')).toBe('true');
  });

  it('marks no day as current on the sheet, which shows no current day', () => {
    renderStrip({ variant: 'sheet', openByDefault: true });
    expect(byId('wf-topic-strip-day-2026-12-11').getAttribute('data-current-day')).toBeNull();
  });

  it('shades the window on screen and the past columns', () => {
    const { container } = renderStrip();
    expect(byId('wf-topic-strip-now').getAttribute('style')).toBe('grid-area: 1 / 5 / 5 / 6;');
    expect(byId('wf-topic-strip-now').getAttribute('data-whole-day')).toBeNull();
    expect([...container.querySelectorAll('.wf-tl-past')].map((el) => el.getAttribute('data-testid')))
      .toEqual(['wf-topic-strip-past-0', 'wf-topic-strip-past-1']);
  });

  it('shades a whole day when the served span covers two columns', () => {
    renderStrip({ grid: stripGrid({ currentSpan: { start: 2, end: 3 } }) });
    expect(byId('wf-topic-strip-now').getAttribute('data-whole-day')).toBe('true');
    expect(byId('wf-topic-strip-now').getAttribute('style')).toBe('grid-area: 1 / 4 / 5 / 6;');
  });

  it('draws no shade when the window is outside the strip', () => {
    renderStrip({ grid: stripGrid({ currentColumn: -1 }) });
    expect(screen.queryByTestId('wf-topic-strip-now')).toBeNull();
  });
});

describe('a topic row', () => {
  it('names a row with a sub-line and shows the peak under the name', () => {
    renderStrip();
    expect(byId('wf-topic-strip-label-KING_TIDE').getAttribute('aria-label'))
      .toBe('King tide, peak Tue · 4.9 m: show on the map');
    expect(byId('wf-topic-strip-sub-KING_TIDE').textContent).toBe('peak Tue · 4.9 m');
  });

  it('shows a plain glyph and name for a row without a sub-line', () => {
    renderStrip();
    const label = byId('wf-topic-strip-label-AURORA');
    expect(label.getAttribute('aria-label')).toBe('Aurora: jump to Saturday sunset');
    expect(label.textContent).toBe('★Aurora');
    expect(label.getAttribute('aria-pressed')).toBeNull();
    expect(label.getAttribute('aria-disabled')).toBeNull();
  });

  it('presses a selected current row and says so', () => {
    renderStrip({ selectedType: 'KING_TIDE' });
    const label = byId('wf-topic-strip-label-KING_TIDE');
    expect(label.getAttribute('aria-pressed')).toBe('true');
    expect(label.getAttribute('data-selected')).toBe('true');
  });

  it('leaves a current row that is not selected unpressed', () => {
    renderStrip({ selectedType: 'AURORA' });
    const label = byId('wf-topic-strip-label-KING_TIDE');
    expect(label.getAttribute('aria-pressed')).toBe('false');
    expect(label.getAttribute('data-selected')).toBeNull();
  });

  it('gives the locked row its upsell id as aria-controls, and the other rows none', () => {
    renderStrip({ lockedTopicTypes: ['KING_TIDE'], upsellId: 'upsell-1', upsellOpen: true });
    const locked = byId('wf-topic-strip-label-KING_TIDE');
    expect(locked.getAttribute('aria-controls')).toBe('upsell-1');
    expect(locked.getAttribute('aria-expanded')).toBe('true');
    expect(locked.getAttribute('aria-haspopup')).toBe('dialog');
    expect(byId('wf-topic-strip-label-AURORA').getAttribute('aria-controls')).toBeNull();
  });

  it('gives the locked row no aria-controls when no upsell id is served', () => {
    renderStrip({ lockedTopicTypes: ['KING_TIDE'] });
    expect(byId('wf-topic-strip-label-KING_TIDE').getAttribute('aria-controls')).toBeNull();
  });

  it('marks a selected bar only where it covers the window on screen', () => {
    renderStrip({ selectedType: 'KING_TIDE' });
    expect(byId('wf-topic-bar-KING_TIDE-3').getAttribute('data-selected')).toBe('true');
    expect(byId('wf-topic-bar-KING_TIDE-3').getAttribute('data-current')).toBe('true');
    expect(byId('wf-topic-bar-KING_TIDE-0').getAttribute('data-selected')).toBeNull();
    expect(byId('wf-topic-bar-KING_TIDE-0').getAttribute('data-current')).toBeNull();
  });

  it('does not mark a covering bar selected when the row is not the selected one', () => {
    renderStrip({ selectedType: 'AURORA' });
    expect(byId('wf-topic-bar-KING_TIDE-3').getAttribute('data-selected')).toBeNull();
    expect(byId('wf-topic-bar-KING_TIDE-3').getAttribute('data-current')).toBe('true');
  });

  it('names the bars: dead, current and opening', () => {
    renderStrip({ selectedType: 'KING_TIDE' });
    expect(byId('wf-topic-bar-KING_TIDE-0').textContent).toBe('King tide, Thursday sunrise, no window to open');
    expect(byId('wf-topic-bar-KING_TIDE-0').getAttribute('data-interactive')).toBe('false');
    expect(byId('wf-topic-bar-KING_TIDE-3').getAttribute('aria-label'))
      .toBe('King tide, Friday sunset, high water on the light Friday sunset, current window, selected');
    expect(byId('wf-topic-bar-KING_TIDE-3').getAttribute('aria-current')).toBe('true');
    expect(byId('wf-topic-bar-AURORA-5').getAttribute('aria-label')).toBe('Aurora, Saturday sunset, opens Saturday sunset');
    expect(byId('wf-topic-bar-AURORA-5').getAttribute('aria-current')).toBeNull();
  });

  it('lights the current day: the window bar glows', () => {
    renderStrip();
    expect(byId('wf-topic-bar-KING_TIDE-3').getAttribute('data-light')).toBe('window');
    expect(byId('wf-topic-bar-AURORA-5').getAttribute('data-light')).toBeNull();
  });

  it('draws no light state on the sheet', () => {
    renderStrip({ variant: 'sheet', openByDefault: true });
    expect(byId('wf-topic-bar-KING_TIDE-3').getAttribute('data-light')).toBeNull();
  });

  it('draws a tide-at-the-light mark over its column, current when the window is solar', () => {
    renderStrip();
    const mark = byId('wf-topic-strip-mark-KING_TIDE-3');
    expect(mark.getAttribute('style')).toBe('grid-area: 3 / 5;');
    expect(mark.getAttribute('data-align')).toBe('HW');
    expect(mark.getAttribute('data-current')).toBe('true');
    expect(mark.textContent).toBe('HW');
  });

  it('does not ring the mark when the window is a night one', () => {
    renderStrip({ grid: stripGrid({ currentSolar: false }) });
    expect(byId('wf-topic-strip-mark-KING_TIDE-3').getAttribute('data-current')).toBeNull();
  });

  it('draws no mark when the row has none', () => {
    const { container } = renderStrip({ grid: stripGrid({ rows: [{ ...KING, marks: null }, AURORA] }) });
    expect(container.querySelectorAll('.wf-tl-m').length).toBe(0);
  });
});

describe('the High-water ticks', () => {
  const grid = (over = {}) => stripGrid({ rows: [KING, BIG_SEAS], hwTicks: HW_TICKS, ...over });

  it('draws one tick per served day on the Big seas row, over the day, with its percent', () => {
    renderStrip({ grid: grid() });
    const wrap = byId('wf-topic-strip-hw-2026-12-11');
    expect(wrap.getAttribute('style')).toBe('grid-area: 4 / 4 / 5 / 6; --x: 40%;');
    expect(byId('wf-topic-strip-hw-tick-2026-12-11').getAttribute('aria-label')).toBe('HW 12:40, high water Fri');
    expect(byId('wf-topic-strip-hw-tick-2026-12-11').textContent).toBe('HW 12:40');
    expect(byId('wf-topic-strip-hw-tick-2026-12-11').getAttribute('data-current')).toBeNull();
    expect(byId('wf-topic-strip-hw-tick-2026-12-12').getAttribute('data-current')).toBe('true');
    expect(byId('wf-topic-strip-hw-tick-2026-12-12').getAttribute('aria-current')).toBe('true');
  });

  it('draws no ticks on a row that is not the Big seas row', () => {
    const { container } = renderStrip({ grid: grid() });
    expect(container.querySelectorAll('.wf-tl-hw').length).toBe(2);
  });

  it('makes the Big seas label and bars tall, and the track 36px, while ticks are drawn', () => {
    renderStrip({ grid: grid() });
    expect(byId('wf-topic-strip-label-BIG_SEAS').className).toBe('wf-tl-n wf-tl-tall');
    expect(byId('wf-topic-bar-BIG_SEAS-2').className).toBe('wf-tl-b wf-tl-tall');
    expect(byId('wf-topic-strip-grid').getAttribute('style')).toBe('grid-template-rows: auto auto 32px 36px;');
  });

  it('keeps the Big seas row ordinary when no ticks are served', () => {
    renderStrip({ grid: grid({ hwTicks: undefined }) });
    expect(byId('wf-topic-strip-label-BIG_SEAS').className).toBe('wf-tl-n');
    expect(byId('wf-topic-strip-grid').getAttribute('style')).toBe('grid-template-rows: auto auto 32px 24px;');
  });

  it('keeps the grid on its own template when nothing needs custom rows', () => {
    renderStrip({ grid: stripGrid({ rows: [AURORA] }) });
    expect(byId('wf-topic-strip-grid').getAttribute('style')).toBeNull();
  });
});

describe('the tide-at-the-light detail line', () => {
  const detail = {
    type: 'KING_TIDE',
    sunWord: 'Sunset',
    eventTime: '15:52',
    align: 'HW',
    kindWord: 'High',
    time: '16:10',
    gap: '18 min after',
    height: '4.9 m',
    station: 'Whitby',
  };

  it('spells an aligned detail line and spans the row under the topic rows', () => {
    renderStrip({ grid: stripGrid({ tideDetail: detail }) });
    const line = byId('wf-topic-strip-tide-detail');
    expect(line.textContent).toBe('Sunset 15:52 · High water 16:10, 18 min after · 4.9 m · Whitby');
    expect(line.getAttribute('style')).toBe('grid-area: 5 / 1 / 6 / -1;');
    expect(line.getAttribute('data-align')).toBe('HW');
    expect(line.getAttribute('data-type')).toBe('KING_TIDE');
    expect(byId('wf-topic-strip-grid').getAttribute('style')).toBe('grid-template-rows: auto auto 32px 24px auto;');
  });

  it('spells a mid-tide detail line', () => {
    renderStrip({ grid: stripGrid({ tideDetail: { ...detail, align: null, height: '5 m' } }) });
    const line = byId('wf-topic-strip-tide-detail');
    expect(line.textContent).toBe('Sunset 15:52 · mid tide · High water 16:10, 18 min after · Whitby');
    expect(line.getAttribute('data-align')).toBe('mid');
  });

  it('drops each missing clause', () => {
    renderStrip({
      grid: stripGrid({
        tideDetail: {
          type: 'KING_TIDE', sunWord: 'Sunrise', align: 'LW', kindWord: 'Low',
        },
      }),
    });
    expect(byId('wf-topic-strip-tide-detail').textContent).toBe('Sunrise · Low water');
  });

  it('draws no detail line without a served one', () => {
    renderStrip();
    expect(screen.queryByTestId('wf-topic-strip-tide-detail')).toBeNull();
  });
});

describe('the collapsed row', () => {
  const grid = () => stripGrid();

  it('draws a day group per forecast day, with its dots, tips and edge', () => {
    renderStrip({ grid: grid(), open: false });
    expect(byId('wf-topic-strip-days').children.length).toBe(4);
    expect(byId('wf-topic-day-0').getAttribute('data-edge')).toBe('left');
    expect(byId('wf-topic-day-1').getAttribute('data-edge')).toBeNull();
    expect(byId('wf-topic-day-1').getAttribute('data-current')).toBe('true');
    expect(byId('wf-topic-day-2').getAttribute('data-current')).toBeNull();
  });

  it('draws a dot in the topic colour, and the empty dot only where a day has no topic', () => {
    renderStrip({ grid: grid(), open: false });
    expect(byId('wf-topic-dot-1-KING_TIDE').getAttribute('style')).toBe('--wf-tc: #112233;');
    expect(byId('wf-topic-dot-1-KING_TIDE').getAttribute('data-state')).toBe('on');
    expect(byId('wf-topic-dot-0-KING_TIDE').getAttribute('data-state')).toBe('plain');
    expect(screen.queryByTestId('wf-topic-day-empty-1')).toBeNull();
    expect(screen.queryByTestId('wf-topic-day-empty-3')).not.toBeNull();
    expect(screen.queryByTestId('wf-topic-dot-3-KING_TIDE')).toBeNull();
  });

  it('says why a day group cannot be pressed', () => {
    renderStrip({ grid: grid(), open: false });
    expect(byId('wf-topic-day-0').tagName).toBe('SPAN');
    expect(byId('wf-topic-day-0').querySelector('.sr-only').textContent).toBe('Thursday: no window to open');
    expect(byId('wf-topic-day-3').tagName).toBe('SPAN');
    expect(byId('wf-topic-day-3').querySelector('.sr-only').textContent).toBe('Sunday: no hot topics');
  });

  it('names the current day button after its label, and the other days by their lead', () => {
    renderStrip({ grid: grid(), open: false });
    expect(byId('wf-topic-day-1').tagName).toBe('BUTTON');
    expect(byId('wf-topic-day-1').getAttribute('aria-label')).toBe('FRI, On this window · King tide');
    expect(byId('wf-topic-day-1').getAttribute('aria-current')).toBe('true');
    expect(byId('wf-topic-day-1').getAttribute('aria-disabled')).toBe('true');
    expect(byId('wf-topic-day-2').getAttribute('aria-label')).toBe('Show Sat sunset');
    expect(byId('wf-topic-day-2').getAttribute('aria-current')).toBeNull();
    expect(byId('wf-topic-day-2').getAttribute('aria-disabled')).toBeNull();
  });

  it('draws the tip rest only when there is one', () => {
    renderStrip({ grid: grid(), open: false });
    expect(byId('wf-topic-day-tip-1').textContent).toBe('On this window · King tide');
    expect(byId('wf-topic-day-tip-1').querySelector('span')).toBeNull();
    expect(byId('wf-topic-day-tip-2').textContent).toBe('Show Sat sunset · Aurora');
    expect(byId('wf-topic-day-tip-2').querySelector('span').textContent).toBe(' · Aurora');
  });

  it('says none ahead when the grid has no topic row', () => {
    renderStrip({ grid: stripGrid({ rows: [] }), open: false });
    expect(byId('wf-topic-strip-none').textContent).toBe('none ahead');
    expect(screen.queryByTestId('wf-topic-strip-days')).toBeNull();
  });

  it('reads Hot topics collapsed and the long title open', () => {
    const { container, rerender, props } = renderStrip({ open: false });
    expect(container.querySelector('.wf-tide-strip-kicker').textContent).toBe('Hot topics');
    rerender(<MapTopicStrip {...props} open />);
    expect(container.querySelector('.wf-tide-strip-kicker').textContent).toBe('Hot topics · next four days');
    expect(screen.queryByTestId('wf-topic-strip-days')).toBeNull();
  });
});

describe('the header by variant', () => {
  it('draws the panel row, not the sheet button row', () => {
    const { container } = renderStrip();
    expect(container.querySelector('.wf-tl-collapsed')).not.toBeNull();
    expect(container.querySelector('.wf-tl-head-row')).toBeNull();
    expect(container.querySelector('.wf-topic-strip-sheet')).toBeNull();
    expect(byId('wf-topic-strip').getAttribute('data-variant')).toBeNull();
  });

  it('draws the sheet button row, not the panel row', () => {
    const { container } = renderStrip({ variant: 'sheet' });
    expect(container.querySelector('.wf-tl-head-row')).not.toBeNull();
    expect(container.querySelector('.wf-tl-collapsed')).toBeNull();
    expect(byId('wf-topic-strip').getAttribute('data-variant')).toBe('sheet');
    expect(byId('wf-topic-strip').className).toBe('wf-topic-strip wf-topic-strip-sheet');
    expect(byId('wf-topic-strip-toggle').textContent).toBe('Hot topics · next four days');
  });

  it('presses the panel row (outside its buttons) to toggle, and the guide door does not', () => {
    const onOpenChange = vi.fn();
    renderStrip({ onOpenChange, open: false });
    fireEvent.click(byId('wf-topic-strip-head'));
    expect(onOpenChange).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByLabelText('How the hot topics panel works'));
    expect(onOpenChange).toHaveBeenCalledTimes(1);
  });
});
