import { createRef } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import SettingsHeader from '../components/settings/SettingsHeader.jsx';

const draw = (props = {}) => {
  const viewRef = createRef();
  const openGuide = vi.fn();
  const onClose = vi.fn();
  const result = render(
    <SettingsHeader viewRef={viewRef} isMobile={false} openGuide={openGuide} onClose={onClose} {...props} />,
  );
  return { ...result, viewRef, openGuide, onClose };
};

describe('SettingsHeader', () => {
  it('titles the view and puts the view ref on its own row', () => {
    const { viewRef, container } = draw();
    expect(screen.getByRole('heading', { level: 2, name: 'Settings' })).toBeInTheDocument();
    expect(viewRef.current).toBe(container.firstChild);
    expect(viewRef.current).toHaveClass('flex', 'items-center', 'justify-between');
    expect(viewRef.current).not.toHaveClass('shrink-0');
  });

  it('keeps the row from shrinking on a phone', () => {
    const { viewRef } = draw({ isMobile: true });
    expect(viewRef.current).toHaveClass('shrink-0');
  });

  it('opens the settings guide from “?”, without closing', () => {
    const { openGuide, onClose } = draw();
    const guide = screen.getByRole('button', { name: 'Guide for Settings' });
    expect(guide).toHaveAttribute('type', 'button');
    fireEvent.click(guide);
    expect(openGuide).toHaveBeenCalledExactlyOnceWith('settings');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes from ×, without opening the guide', () => {
    const { openGuide, onClose } = draw();
    fireEvent.click(screen.getByRole('button', { name: 'Close Settings' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(openGuide).not.toHaveBeenCalled();
  });
});
