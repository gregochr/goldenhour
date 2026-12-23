import { useRef, useState } from 'react';
import { render, screen, fireEvent, renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import useMarketingConsent, { useMarketingRefocus } from '../hooks/useMarketingConsent.js';
import { updateMarketingEmailOptIn } from '../api/authApi';

vi.mock('../api/authApi', () => ({ updateMarketingEmailOptIn: vi.fn() }));

beforeEach(() => { updateMarketingEmailOptIn.mockReset(); });

/** A change event as the checkbox sends it. */
const tick = (checked) => ({ target: { checked } });

const held = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};

describe('useMarketingConsent', () => {
  it('starts unconsented, idle and with an id for the error line', () => {
    const { result } = renderHook(() => useMarketingConsent());
    expect(result.current).toMatchObject({
      marketingOptIn: false, marketingSaving: false, marketingSaved: false, marketingError: false,
    });
    expect(result.current.marketingErrorId).toBeTruthy();
    expect(result.current.marketingSavingRef.current).toBe(false);
  });

  it('marks a save as out for the read, then follows the server', async () => {
    const save = held();
    updateMarketingEmailOptIn.mockReturnValue(save.promise);
    const { result } = renderHook(() => useMarketingConsent());

    let done;
    act(() => { done = result.current.handleMarketingChange(tick(true)); });
    expect(updateMarketingEmailOptIn).toHaveBeenCalledExactlyOnceWith(true);
    expect(result.current.marketingSavingRef.current).toBe(true);
    expect(result.current).toMatchObject({ marketingOptIn: true, marketingSaving: true });

    await act(async () => { save.resolve({ marketingEmailOptIn: false }); await done; });
    expect(result.current).toMatchObject({ marketingOptIn: false, marketingSaving: false, marketingSaved: true });
    expect(result.current.marketingSavingRef.current).toBe(false);
  });

  it('treats an answer with no body as not consented', async () => {
    updateMarketingEmailOptIn.mockResolvedValue(undefined);
    const { result } = renderHook(() => useMarketingConsent());
    await act(async () => { await result.current.handleMarketingChange(tick(true)); });
    expect(result.current).toMatchObject({ marketingOptIn: false, marketingSaved: true, marketingError: false });
  });

  it('reverts and reports a failed save, and is ready for another', async () => {
    updateMarketingEmailOptIn.mockRejectedValueOnce(new Error('down'));
    const { result } = renderHook(() => useMarketingConsent());
    await act(async () => { await result.current.handleMarketingChange(tick(true)); });
    expect(result.current).toMatchObject({
      marketingOptIn: false, marketingError: true, marketingSaving: false, marketingSaved: false,
    });
    expect(result.current.marketingSavingRef.current).toBe(false);
  });

  it('drops an earlier “Saved” when the next save fails', async () => {
    updateMarketingEmailOptIn.mockResolvedValueOnce({ marketingEmailOptIn: true })
      .mockRejectedValueOnce(new Error('down'));
    const { result } = renderHook(() => useMarketingConsent());
    await act(async () => { await result.current.handleMarketingChange(tick(true)); });
    expect(result.current.marketingSaved).toBe(true);
    await act(async () => { await result.current.handleMarketingChange(tick(false)); });
    expect(result.current).toMatchObject({ marketingSaved: false, marketingError: true, marketingOptIn: true });
  });

  it('refuses a second change while one is out', () => {
    updateMarketingEmailOptIn.mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useMarketingConsent());
    act(() => { result.current.handleMarketingChange(tick(true)); });
    act(() => { result.current.handleMarketingChange(tick(false)); });
    expect(updateMarketingEmailOptIn).toHaveBeenCalledTimes(1);
    expect(result.current.marketingOptIn).toBe(true);
  });

  it('notes whether the box held focus as the save began', async () => {
    updateMarketingEmailOptIn.mockResolvedValue({ marketingEmailOptIn: true });
    const { result } = renderHook(() => useMarketingConsent());
    const box = document.body.appendChild(document.createElement('input'));
    result.current.marketingBoxRef.current = box;

    await act(async () => { await result.current.handleMarketingChange(tick(true)); });
    expect(result.current.marketingRefocusRef.current).toBe(false);

    box.focus();
    await act(async () => { await result.current.handleMarketingChange(tick(true)); });
    expect(result.current.marketingRefocusRef.current).toBe(true);
    box.remove();
  });
});

describe('useMarketingRefocus', () => {
  /** A dialog holding the box; "finish" ends the save the refocus waits for. */
  function Harness({ wanted = true, drawBox = true }) {
    const [saving, setSaving] = useState(true);
    const refocusRef = useRef(wanted);
    const boxRef = useRef(null);
    useMarketingRefocus(saving, refocusRef, boxRef);
    return (
      <div role="dialog" aria-label="d" tabIndex={-1}>
        {drawBox && <input ref={boxRef} type="checkbox" aria-label="box" />}
        <button type="button">elsewhere</button>
        <button type="button" onClick={() => setSaving((s) => !s)}>toggle</button>
      </div>
    );
  }
  const toggle = () => fireEvent.click(screen.getByRole('button', { name: 'toggle' }));
  const box = () => screen.getByRole('checkbox', { name: 'box' });

  it('waits for the save to finish, then gives orphaned focus back to the box', () => {
    render(<Harness />);
    expect(document.activeElement).toBe(document.body);
    toggle();
    expect(box()).toHaveFocus();
  });

  it('gives it back once only', () => {
    render(<Harness />);
    toggle();
    box().blur();
    toggle();
    toggle();
    expect(document.activeElement).toBe(document.body);
  });

  it('leaves a reader who moved on where they are', () => {
    render(<Harness />);
    const elsewhere = screen.getByRole('button', { name: 'elsewhere' });
    elsewhere.focus();
    toggle();
    expect(elsewhere).toHaveFocus();
  });

  it('does nothing when the box did not have focus', () => {
    render(<Harness wanted={false} />);
    toggle();
    expect(document.activeElement).toBe(document.body);
  });

  it('copes with a box that is no longer drawn', () => {
    render(<Harness drawBox={false} />);
    toggle();
    expect(document.activeElement).toBe(document.body);
  });
});
