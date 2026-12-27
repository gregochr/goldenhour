/**
 * Renders the admin Users reader panel on its own for its suites, and reads what it draws. Every handler and every
 * write records itself in one log, so that order can be asserted. No mocks live here: each suite declares its own.
 */
import { StrictMode } from 'react';
import { vi } from 'vitest';
import { render, screen, fireEvent, within, act } from '@testing-library/react';
import UserReaderPanel from '../components/users/UserReaderPanel.jsx';
import { makeUser } from './userViewKit.jsx';

/** Renders the panel with recording handlers; `show` redraws it with other props. */
export function renderReader({ user = makeUser(), log = [], strict = false, ...props } = {}) {
  const record = (name) => vi.fn((...args) => { log.push([name, ...args]); });
  const handlers = {
    onModeChange: record('mode'),
    onSaveDone: record('saveDone'),
    onClose: vi.fn(() => { log.push(['close']); }),
    onUsersChanged: vi.fn(async () => { log.push(['changed']); }),
    onTempPassword: record('temp'),
    onToast: record('toast'),
    onDeleted: vi.fn(async (id) => { log.push(['deleted', id]); }),
  };
  let merged = { user, mode: 'view', ...handlers, ...props };
  const element = () => (strict
    ? <StrictMode><UserReaderPanel {...merged} /></StrictMode>
    : <UserReaderPanel {...merged} />);
  const view = render(element());
  const show = (next) => {
    merged = { ...merged, ...next };
    view.rerender(element());
  };
  return { ...view, handlers, log, show };
}

/** Lets every settled answer reach the screen. */
export const settle = () => act(async () => {});

/** Every heading, line, fact, list item and button, in reading order, with what a button's state says. */
export function outline() {
  const panel = screen.getByTestId('user-reader-panel');
  return [...panel.querySelectorAll('h2, h3, p, dt, dd, li, button, [data-testid="panel-pick-count"]')].map((node) => {
    const tag = node.tagName.toLowerCase();
    let text = node.textContent;
    if (node.disabled) text += ' (disabled)';
    if (node.getAttribute('aria-disabled')) text += ' (aria-disabled)';
    return `${tag} ${text}`;
  });
}

export const press = (testId) => fireEvent.click(screen.getByTestId(testId));

export const dialog = () => screen.queryByRole('dialog');

/** Presses a button of the open dialog. */
export const answer = (label) => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: label }));

/** The open dialog's words, its buttons in order, and whether its confirm is the destructive red. */
export function dialogWords() {
  const open = screen.getByRole('dialog');
  return {
    name: open.getAttribute('aria-label'),
    lines: [...open.querySelectorAll('p')].map((p) => p.textContent),
    buttons: within(open).getAllByRole('button').map((b) => b.textContent),
    destructive: screen.getByTestId('confirm-dialog-confirm').className.includes('bg-danger'),
    narrow: open.querySelector('.max-w-sm') !== null,
  };
}

/** The panel's refusal line, or null. */
export const actionError = () => screen.queryByTestId('panel-action-error')?.textContent ?? null;
