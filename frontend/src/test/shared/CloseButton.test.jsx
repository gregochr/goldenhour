import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import CloseButton, { labelValidator } from '../../components/shared/CloseButton.jsx';

describe('CloseButton', () => {
  it('is a button named by its label, with the Escape tooltip and shortcut at the default size', () => {
    render(<CloseButton label="Close Tynemouth" testId="x" />);
    const btn = screen.getByRole('button', { name: 'Close Tynemouth' });
    expect(btn).toHaveAttribute('type', 'button');
    expect(btn).toHaveAttribute('title', 'Close (Esc)');
    expect(btn).toHaveAttribute('aria-keyshortcuts', 'Escape');
    expect(btn).toHaveAttribute('data-testid', 'x');
    expect(btn).toHaveClass('wf-close');
    expect(btn).not.toHaveClass('wf-close--s');
  });

  it('draws the shared mark as a hidden, unfocusable 14 px svg', () => {
    render(<CloseButton label="Close the map" />);
    const svg = screen.getByRole('button').querySelector('svg');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('focusable', 'false');
    expect(svg).toHaveAttribute('viewBox', '0 0 14 14');
    expect(svg).toHaveAttribute('width', '14');
    expect(svg.querySelector('path')).toHaveAttribute('d', 'M3.5 3.5l7 7M10.5 3.5l-7 7');
  });

  it('the small size has no tooltip or Escape shortcut unless asked, and a 12 px mark', () => {
    render(<CloseButton label="Dismiss note" size="s" />);
    const btn = screen.getByRole('button', { name: 'Dismiss note' });
    expect(btn).toHaveClass('wf-close', 'wf-close--s');
    expect(btn).not.toHaveAttribute('title');
    expect(btn).not.toHaveAttribute('aria-keyshortcuts');
    expect(btn.querySelector('svg')).toHaveAttribute('width', '12');
  });

  it('takes an explicit title, and escape can be switched off or on', () => {
    const { rerender } = render(<CloseButton label="Close Ask" title="Hide Ask" escape={false} />);
    let btn = screen.getByRole('button');
    expect(btn).toHaveAttribute('title', 'Hide Ask');
    expect(btn).not.toHaveAttribute('aria-keyshortcuts');
    rerender(<CloseButton label="Dismiss alert" size="s" escape />);
    btn = screen.getByRole('button');
    expect(btn).toHaveAttribute('aria-keyshortcuts', 'Escape');
  });

  it('adds the target class for the corner and 44 px variants, and the caller\'s className', () => {
    const { rerender } = render(<CloseButton label="Close a" target="corner" className="mine" />);
    expect(screen.getByRole('button')).toHaveClass('wf-close--corner', 'mine');
    rerender(<CloseButton label="Close a" target="44" />);
    expect(screen.getByRole('button')).toHaveClass('wf-close--44');
    expect(screen.getByRole('button')).not.toHaveClass('wf-close--corner');
  });

  it('calls onClick with the event and does not stop it bubbling', () => {
    const onClick = vi.fn();
    const onParent = vi.fn();
    render(
      // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
      <div onClick={onParent}><CloseButton label="Close b" onClick={onClick} /></div>,
    );
    fireEvent.click(screen.getByRole('button'));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClick.mock.calls[0][0].type).toBe('click');
    expect(onParent).toHaveBeenCalledTimes(1);
  });

  it('has no "(Esc)" tooltip or Escape shortcut when the surface does not close on Escape', () => {
    render(<CloseButton label="Close f" escape={false} />);
    const button = screen.getByRole('button', { name: 'Close f' });
    expect(button).not.toHaveAttribute('title');
    expect(button).not.toHaveAttribute('aria-keyshortcuts');
  });

  it('can be disabled, and then does not call onClick', () => {
    const onClick = vi.fn();
    render(<CloseButton label="Close d" onClick={onClick} disabled />);
    const button = screen.getByRole('button', { name: 'Close d' });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('passes focus and blur handlers through', () => {
    const onFocus = vi.fn();
    const onBlur = vi.fn();
    render(<CloseButton label="Close e" onFocus={onFocus} onBlur={onBlur} />);
    const button = screen.getByRole('button', { name: 'Close e' });
    fireEvent.focus(button);
    fireEvent.blur(button);
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  it('forwards ref to the button', () => {
    const ref = React.createRef();
    render(<CloseButton label="Close c" ref={ref} />);
    expect(ref.current).toBe(screen.getByRole('button'));
  });

  it('the label validator rejects anything not starting Close or Dismiss', () => {
    const check = (label) => labelValidator({ label }, 'label', 'CloseButton');
    expect(check('Close Tynemouth')).toBeNull();
    expect(check('Dismiss aurora alert')).toBeNull();
    expect(check('Close').message).toContain('must be a string starting with "Close " or "Dismiss "');
    expect(check('Nope, a bad label')).toBeInstanceOf(Error);
    expect(check(undefined)).toBeInstanceOf(Error);
    expect(check(42)).toBeInstanceOf(Error);
  });
});
