/**
 * The stateless pieces of the tide strip (`components/map/MapTideStripParts.jsx`), each drawn from served
 * values: one case per branch, asserting the exact attributes and text. The whole strip is pinned in
 * `MapTideStrip.test.jsx`.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  TideBands, TideNightShade, TideSunLines, TideSvg, TideSunLabels, TideExtremes, TideLightDot,
  LockedTideRow, CollapsedTideRow,
} from '../components/map/MapTideStripParts.jsx';

const NIGHT_TIDE = { sunrisePosition: 0.2, sunsetPosition: 0.7 };

const childTags = (el) => Array.from(el.children).map((c) => c.tagName);

describe('TideBands', () => {
  it('rules the three labels at their tops and flags only the served state', () => {
    render(<TideBands tide={{ state: 'MID' }} />);
    expect(screen.getByText('HIGH')).toHaveAttribute('data-hit', 'false');
    expect(screen.getByText('HIGH')).toHaveStyle({ top: '18.75%' });
    expect(screen.getByText('MID')).toHaveAttribute('data-hit', 'true');
    expect(screen.getByText('MID')).toHaveStyle({ top: '50%' });
    expect(screen.getByText('LOW')).toHaveAttribute('data-hit', 'false');
    expect(screen.getByText('LOW')).toHaveStyle({ top: '81.25%' });
  });
});

describe('TideNightShade', () => {
  it('draws one rectangle up to sunrise and one from sunset to the end', () => {
    render(<svg data-testid="host"><TideNightShade tide={NIGHT_TIDE} vbHeight={92} /></svg>);
    const [before, after] = Array.from(screen.getByTestId('host').children);
    expect(before.getAttribute('x')).toBe('0');
    expect(before.getAttribute('width')).toBe('200.0');
    expect(before.getAttribute('height')).toBe('92');
    expect(after.getAttribute('x')).toBe('700.0');
    expect(after.getAttribute('width')).toBe('300.0');
    expect(after.getAttribute('height')).toBe('92');
  });
});

describe('TideSunLines', () => {
  it('draws a vertical at sunrise and one at sunset the height of the viewBox', () => {
    render(<svg data-testid="host"><TideSunLines tide={NIGHT_TIDE} vbHeight={32} /></svg>);
    const [rise, set] = Array.from(screen.getByTestId('host').children);
    expect([rise.getAttribute('x1'), rise.getAttribute('x2'), rise.getAttribute('y2')])
      .toStrictEqual(['200.0', '200.0', '32']);
    expect([set.getAttribute('x1'), set.getAttribute('x2'), set.getAttribute('y2')])
      .toStrictEqual(['700.0', '700.0', '32']);
  });
});

describe('TideSvg', () => {
  const base = { tide: NIGHT_TIDE, path: 'M0.0 26.00 L1000.0 6.00', areaPath: 'M0.0 26.00 L1000.0 6.00 Z', vbHeight: 32 };

  it('layers night, area, line, three level rules and the sun verticals when everything is served', () => {
    render(<TideSvg {...base} hasNight />);
    const svg = screen.getByTestId('wf-tide-strip-svg');
    expect(svg.getAttribute('viewBox')).toBe('0 0 1000 32');
    expect(childTags(svg)).toStrictEqual([
      'rect', 'rect', 'path', 'path', 'line', 'line', 'line', 'line', 'line',
    ]);
    expect(svg.children[2].getAttribute('d')).toBe('M0.0 26.00 L1000.0 6.00 Z');
    expect(svg.children[3].getAttribute('d')).toBe('M0.0 26.00 L1000.0 6.00');
    expect(svg.children[4].getAttribute('y1')).toBe('6');
    expect(svg.children[5].getAttribute('y1')).toBe('16');
    expect(svg.children[6].getAttribute('y1')).toBe('26');
  });

  it('leaves out the night layers when no night positions are served', () => {
    render(<TideSvg {...base} hasNight={false} />);
    expect(childTags(screen.getByTestId('wf-tide-strip-svg')))
      .toStrictEqual(['path', 'path', 'line', 'line', 'line']);
  });

  it('leaves out the area and the line when both paths are empty', () => {
    render(<TideSvg {...base} hasNight={false} path="" areaPath="" />);
    expect(childTags(screen.getByTestId('wf-tide-strip-svg'))).toStrictEqual(['line', 'line', 'line']);
  });

  it('scales the viewBox and the rules to the tall height', () => {
    render(<TideSvg {...base} hasNight={false} vbHeight={92} />);
    const svg = screen.getByTestId('wf-tide-strip-svg');
    expect(svg.getAttribute('viewBox')).toBe('0 0 1000 92');
    expect(svg.children[2].getAttribute('y1')).toBe('17.25');
  });
});

describe('TideSunLabels', () => {
  it('names both clock times at their positions', () => {
    render(<TideSunLabels tide={NIGHT_TIDE} hasNight sunriseTime="05:44" sunsetTime="20:31" />);
    expect(screen.getByText('↑ 05:44')).toHaveAttribute('data-edge', 'left');
    expect(screen.getByText('↑ 05:44')).toHaveStyle({ left: '20%' });
    expect(screen.getByText('↓ 20:31')).toHaveAttribute('data-edge', 'right');
    expect(screen.getByText('↓ 20:31')).toHaveStyle({ left: '70%' });
  });

  it('draws neither without night positions', () => {
    render(<TideSunLabels tide={NIGHT_TIDE} hasNight={false} sunriseTime="05:44" sunsetTime="20:31" />);
    expect(screen.queryByText('↑ 05:44')).toBeNull();
    expect(screen.queryByText('↓ 20:31')).toBeNull();
  });

  it('draws only the sunset label when no sunrise time is served', () => {
    render(<TideSunLabels tide={NIGHT_TIDE} hasNight sunriseTime={null} sunsetTime="20:31" />);
    expect(screen.queryByText(/↑/)).toBeNull();
    expect(screen.getByText('↓ 20:31')).toBeInTheDocument();
  });

  it('draws only the sunrise label when no sunset time is served', () => {
    render(<TideSunLabels tide={NIGHT_TIDE} hasNight sunriseTime="05:44" sunsetTime={null} />);
    expect(screen.getByText('↑ 05:44')).toBeInTheDocument();
    expect(screen.queryByText(/↓/)).toBeNull();
  });
});

describe('TideExtremes', () => {
  it('labels each extreme with its kind and time, clamped inside the chart', () => {
    render(
      <TideExtremes
        extremes={[{ kind: 'HW', time: '08:47', position: 0.01 }, { kind: 'LW', time: '14:57', position: 0.5 }]}
      />,
    );
    expect(screen.getByText('08:47').parentElement).toHaveTextContent('HW 08:47');
    expect(screen.getByText('08:47').parentElement).toHaveStyle({ left: '5%' });
    expect(screen.getByText('14:57').parentElement).toHaveTextContent('LW 14:57');
    expect(screen.getByText('14:57').parentElement).toHaveStyle({ left: '50%' });
  });

  it('draws nothing for no extremes', () => {
    render(<div data-testid="host"><TideExtremes extremes={[]} /></div>);
    expect(screen.getByTestId('host')).toBeEmptyDOMElement();
  });
});

describe('TideLightDot', () => {
  it('draws the dot and its served height at the same height on the chart', () => {
    render(<TideLightDot tide={{ windowPosition: 0.5, windowLevel: 0.5, heightAtWindow: '2.6 m' }} />);
    expect(screen.getByTestId('wf-tide-strip-dot')).toHaveStyle({ left: '50%', top: '50%' });
    expect(screen.getByText('2.6 m')).toHaveStyle({ left: '50%', top: '50%' });
  });

  it('draws the dot alone when no height is served', () => {
    render(<TideLightDot tide={{ windowPosition: 0.5, windowLevel: 0.5, heightAtWindow: '' }} />);
    expect(screen.getByTestId('wf-tide-strip-dot')).toBeInTheDocument();
    expect(screen.queryByText('2.6 m')).toBeNull();
  });
});

describe('LockedTideRow', () => {
  const tide = { state: 'MID', direction: 'RISING' };

  it('is one button naming the state and the Pro gate, with the popover wiring', () => {
    render(<LockedTideRow tide={tide} upsellOpen upsellId="up-1" />);
    const button = screen.getByRole('button', { name: 'Tide at this light: mid tide, rising. Pro' });
    expect(button).toHaveAttribute('aria-haspopup', 'dialog');
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(button).toHaveAttribute('aria-controls', 'up-1');
    expect(screen.getByTestId('wf-tide-strip-state')).toHaveTextContent('mid tide, rising');
    expect(screen.getByTestId('wf-tide-strip-upsell')).toHaveTextContent('Pro');
  });

  it('defaults to closed with no controlled element', () => {
    render(<LockedTideRow tide={tide} />);
    const button = screen.getByRole('button', { name: 'Tide at this light: mid tide, rising. Pro' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).not.toHaveAttribute('aria-controls');
  });

  it('hands the pressed button to onOpenUpsell', () => {
    const onOpenUpsell = vi.fn();
    render(<LockedTideRow tide={tide} onOpenUpsell={onOpenUpsell} />);
    const button = screen.getByRole('button', { name: 'Tide at this light: mid tide, rising. Pro' });
    fireEvent.click(button);
    expect(onOpenUpsell).toHaveBeenCalledTimes(1);
    expect(onOpenUpsell).toHaveBeenCalledWith(button);
  });

  it('presses without a handler', () => {
    render(<LockedTideRow tide={tide} />);
    expect(() => fireEvent.click(screen.getByRole('button'))).not.toThrow();
  });
});

describe('CollapsedTideRow', () => {
  const tide = { state: 'HIGH', direction: 'FALLING', heightAtWindow: '4.1 m' };

  it('shows the state, the served height and the aligned count', () => {
    const model = { namedCoastal: [{}, {}, {}, {}], dimmed: [{}] };
    render(<CollapsedTideRow model={model} tide={tide} onToggle={() => {}} />);
    expect(screen.getByTestId('wf-tide-strip-state')).toHaveTextContent('high water, falling');
    expect(screen.getByText('4.1 m')).toBeInTheDocument();
    expect(screen.getByTestId('wf-tide-strip-aligned')).toHaveTextContent('3 of 4 aligned');
    expect(screen.getByTestId('wf-tide-strip-aligned')).toHaveAttribute('data-kind', 'some');
  });

  it('leaves out the aligned count when the fit is unknown', () => {
    const model = { namedCoastal: [{}], dimmed: [], fitKnown: false };
    render(<CollapsedTideRow model={model} tide={tide} onToggle={() => {}} />);
    expect(screen.queryByTestId('wf-tide-strip-aligned')).toBeNull();
  });

  it('expands through the toggle, which reports itself collapsed', () => {
    const onToggle = vi.fn();
    render(<CollapsedTideRow model={{ namedCoastal: [], dimmed: [] }} tide={tide} onToggle={onToggle} />);
    const toggle = screen.getByRole('button', { name: 'Tide' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});
