import { useImperativeHandle, useRef } from 'react';
import { render, screen, act } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import useFocusLanding from '../hooks/useFocusLanding.js';

/** A dialog with two landing targets; `api` hands the test the hook's writer and the refs. */
function Harness({ api, inDialog = true, firstDisabled = false }) {
  const { viewRef, setFocusRequest } = useFocusLanding();
  const first = useRef(null);
  const second = useRef(null);
  const absent = useRef(null);
  useImperativeHandle(api, () => ({ setFocusRequest, first, second, absent }), [setFocusRequest]);
  const body = (
    <div ref={viewRef}>
      <button ref={first} disabled={firstDisabled}>first</button>
      <button ref={second}>second</button>
    </div>
  );
  return inDialog ? <div role="dialog" aria-label="d" tabIndex={-1}>{body}</div> : body;
}

const mount = (props = {}) => {
  const api = { current: null };
  render(<Harness api={api} {...props} />);
  const land = (...names) => act(() => { api.current.setFocusRequest(names.map((n) => api.current[n])); });
  return { api, land };
};

const button = (name) => screen.getByRole('button', { name });

describe('useFocusLanding', () => {
  let outside = null;
  afterEach(() => { outside?.remove(); outside = null; });

  it('moves nothing until something is asked for', () => {
    mount();
    expect(document.activeElement).toBe(document.body);
  });

  it('lands on the first target that can take focus', () => {
    const { land } = mount();
    land('first', 'second');
    expect(button('first')).toHaveFocus();
  });

  it('passes over a target that is not there', () => {
    const { land } = mount();
    land('absent', 'second');
    expect(button('second')).toHaveFocus();
  });

  it('passes over a target that refuses focus', () => {
    const { land } = mount({ firstDisabled: true });
    land('first', 'second');
    expect(button('second')).toHaveFocus();
  });

  it('falls back to the dialog root when no target can take it', () => {
    const { land } = mount({ firstDisabled: true });
    land('absent', 'first');
    expect(screen.getByRole('dialog')).toHaveFocus();
  });

  it('takes focus from the dialog root, a container rather than a choice', () => {
    const { land } = mount();
    screen.getByRole('dialog').focus();
    land('second');
    expect(button('second')).toHaveFocus();
  });

  it('leaves a reader who has moved to a control where they are', () => {
    const { land } = mount();
    outside = document.body.appendChild(document.createElement('button'));
    outside.focus();
    land('second');
    expect(outside).toHaveFocus();
  });

  it('answers a second request for the same targets', () => {
    const { land } = mount();
    land('second');
    button('second').blur();
    land('second');
    expect(button('second')).toHaveFocus();
  });

  it('lands outside a dialog too, where there is no root to fall back to', () => {
    const { land } = mount({ inDialog: false, firstDisabled: true });
    land('first');
    expect(document.activeElement).toBe(document.body);
    land('second');
    expect(button('second')).toHaveFocus();
  });
});
