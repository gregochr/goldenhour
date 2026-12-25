import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import MastheadMenu from '../components/MastheadMenu.jsx';

/**
 * The order a ☰ row does its work in, which a dialog depends on to record ☰ as its opener, and the
 * edges of closing that the menu's own suite does not reach.
 */
/** Each handler and the name of the row that runs it. */
const HANDLERS = {
  onSettings: 'Settings',
  onChangePostcode: 'Change home postcode',
  onGoHome: 'Plan from home again',
  onGuide: 'Guide',
  onOperations: 'Operations',
  onSignOut: 'Sign out',
};

const button = (name) => screen.getByRole('button', { name });

function draw({ open = true, log = [], statusLine = null, onWarmSettings } = {}) {
  const buttonRef = { current: null };
  const handlers = Object.fromEntries(Object.keys(HANDLERS).map((name) => [name, vi.fn(() => log.push(name))]));
  const onOpenChange = vi.fn((next) => log.push(`open:${next}`));
  render(
    <>
      <MastheadMenu
        open={open}
        onOpenChange={onOpenChange}
        buttonRef={buttonRef}
        statusLine={statusLine}
        onWarmSettings={onWarmSettings}
        {...handlers}
      />
      <button type="button" data-testid="elsewhere">elsewhere</button>
    </>,
  );
  return { buttonRef, handlers, onOpenChange };
}

/** Records every focus() of the ☰ button, with its options, without stopping it moving focus. */
function watchButtonFocus(log) {
  const menu = button('Menu');
  const real = menu.focus.bind(menu);
  return vi.spyOn(menu, 'focus').mockImplementation((options) => {
    log.push(`focus:${options?.preventScroll}`);
    real(options);
  });
}

afterEach(() => vi.restoreAllMocks());

describe('MastheadMenu — the order a row works in', () => {
  it.each(Object.entries(HANDLERS))('%s: focus ☰ without scrolling, close, then act', (name, label) => {
    const log = [];
    draw({ log });
    screen.getByTestId('elsewhere').focus();
    log.length = 0;
    watchButtonFocus(log);

    fireEvent.click(button(label));

    expect(log).toEqual(['focus:true', 'open:false', name]);
  });

  it('lets the status line act before the menu focuses ☰ and closes', () => {
    const log = [];
    const line = <button type="button" onClick={() => log.push('line')}>UP</button>;
    draw({ log, statusLine: line });
    log.length = 0;
    watchButtonFocus(log);

    fireEvent.click(button('UP'));

    expect(log).toEqual(['line', 'focus:true', 'open:false']);
  });

  it('warms the settings chunk on focus too', () => {
    const onWarmSettings = vi.fn();
    draw({ onWarmSettings });
    fireEvent.focus(button('Settings'));
    expect(onWarmSettings).toHaveBeenCalledTimes(1);
  });

  it('⚠️ takes the catcher press for itself: the default is prevented and no row runs', () => {
    const { handlers, onOpenChange } = draw();
    const notPrevented = fireEvent.click(screen.getByTestId('masthead-menu-catcher'));
    expect(notPrevented).toBe(false);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    Object.values(handlers).forEach((handler) => expect(handler).not.toHaveBeenCalled());
  });

  it('closes on a Tab out without pulling focus back to ☰', () => {
    const log = [];
    const { onOpenChange } = draw({ log });
    const elsewhere = screen.getByTestId('elsewhere');
    watchButtonFocus(log);
    log.length = 0;

    fireEvent.blur(button('Sign out'), { relatedTarget: elsewhere });

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(log).toEqual(['open:false']);
  });

  it('says nothing about a blur or an Escape while closed', () => {
    const { onOpenChange } = draw({ open: false });
    fireEvent.blur(button('Menu'), { relatedTarget: screen.getByTestId('elsewhere') });
    const notPrevented = fireEvent.keyDown(button('Menu'), { key: 'Escape' });
    expect(notPrevented).toBe(true);
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('ignores any other key while open', () => {
    const { onOpenChange } = draw();
    fireEvent.keyDown(button('Settings'), { key: 'Enter' });
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('a press on ☰ asks for the other state and nothing else', () => {
    const { onOpenChange } = draw();
    fireEvent.click(button('Menu'));
    expect(onOpenChange.mock.calls).toEqual([[false]]);
  });
});
