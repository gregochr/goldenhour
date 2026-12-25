import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import HealthIndicator from '../components/HealthIndicator.jsx';

/**
 * The dot and the pill are one trigger: the same node across a change of shape, so a reader on it
 * keeps their place; and the edges of the panel's own dismissal and section order.
 */
const CHECKED = new Date('2026-03-01T12:30:45');
const FULL = {
  status: 'DEGRADED',
  degraded: ['openMeteo', 'tideCheck'],
  checkedAt: CHECKED,
  appVersion: 'v2.45.7',
  startedAt: '2026-03-01T08:00:00Z',
  database: { status: 'UP' },
  services: { openMeteo: { status: 'DOWN', latencyMs: 12 } },
  build: { commitId: 'abc123', branch: 'main', commitTime: '2026-03-01T07:00:00Z' },
  session: { username: 'chris', role: 'ADMIN' },
};

const openPanel = () => fireEvent.click(screen.getByTestId('health-indicator'));
const panelText = () => screen.queryByTestId('health-panel');

function draw(extra = {}) {
  const props = { status: 'UP', degraded: [], checkedAt: CHECKED, ...extra };
  const utils = render(<HealthIndicator {...props} />);
  return { ...utils, props };
}

afterEach(() => vi.restoreAllMocks());

describe('HealthIndicator — one trigger in one slot', () => {
  it('keeps the same node, and its focus, when the pill becomes the dot and back', () => {
    const { rerender, props } = draw();
    const trigger = screen.getByTestId('health-indicator');
    trigger.focus();

    rerender(<HealthIndicator {...props} trigger="dot" />);
    expect(screen.getByTestId('health-dot')).toBe(trigger);
    expect(document.activeElement).toBe(trigger);

    rerender(<HealthIndicator {...props} />);
    expect(screen.getByTestId('health-indicator')).toBe(trigger);
    expect(document.activeElement).toBe(trigger);
  });

  it('keeps the trigger node and focus across opening, a new probe and closing by Escape', () => {
    const { rerender, props } = draw();
    const trigger = screen.getByTestId('health-indicator');
    trigger.focus();
    openPanel();
    rerender(<HealthIndicator {...props} status="DOWN" checkedAt={new Date('2026-03-01T12:31:15')} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByTestId('health-indicator')).toBe(trigger);
    expect(document.activeElement).toBe(trigger);
  });

  it('leaves a press on the trigger to its click, and a touch elsewhere closes', () => {
    draw();
    openPanel();
    fireEvent.mouseDown(screen.getByTestId('health-indicator'));
    expect(panelText()).not.toBeNull();
    fireEvent.touchStart(screen.getByTestId('health-panel'));
    expect(panelText()).not.toBeNull();
    fireEvent.touchStart(document.body);
    expect(panelText()).toBeNull();
  });

  it('⚠️ repositions on a scroll inside a nested container, and stops listening once closed', () => {
    const scroller = document.createElement('div');
    document.body.appendChild(scroller);
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({ bottom: 40, right: 900 });
    try {
      draw();
      openPanel();
      rect.mockReturnValue({ bottom: 70, right: 900 });
      fireEvent.scroll(scroller);
      expect(screen.getByTestId('health-panel').style.top).toBe('76px');

      openPanel();
      rect.mockClear();
      fireEvent.scroll(scroller);
      fireEvent(window, new Event('resize'));
      expect(rect).not.toHaveBeenCalled();
    } finally {
      scroller.remove();
    }
  });

  it('draws the panel\'s sections in one order', () => {
    draw(FULL);
    openPanel();
    const panel = screen.getByTestId('health-panel');
    const sections = [...panel.children].map((node) => node.dataset.testid ?? 'unnamed');
    expect(sections).toEqual([
      'unnamed', 'unnamed', 'health-database-row', 'health-services', 'health-build', 'health-session',
      'health-checked-at',
    ]);
    expect(panel.children[0].textContent).toBe('DEGRADEDopenMeteo, tideCheck');
    expect(panel.children[1].textContent).toBe('Version v2.45.7Backend started 01 Mar 08:00');
  });

  it('draws the status line alone when nothing else is known', () => {
    draw({ checkedAt: undefined, degraded: undefined });
    openPanel();
    expect(screen.getByTestId('health-panel').children).toHaveLength(1);
    expect(screen.getByTestId('health-panel').textContent).toBe('UP');
  });
});
