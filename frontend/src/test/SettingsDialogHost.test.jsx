import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import SettingsDialogHost from '../components/app/SettingsDialogHost.jsx';
import { installBackBrowser, uninstallBackBrowser } from './backTestKit.js';

/**
 * The settings dialog's mount (shell-app-split-plan.md, step A6): the lazy dialog behind its stand-in. The chunk is
 * held until a test lets it go, and the dialog is a stub that records the props it was given. The first test
 * leaves the chunk pending on purpose: `lazy()` spends the gate once per file. A failed chunk is
 * `SettingsDialogHostFailure.test.jsx`'s.
 */

const g = vi.hoisted(() => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  return { gate, release, props: null };
});

vi.mock('../utils/settingsModalChunk.js', () => ({
  loadSettingsModal: () => g.gate.then(() => ({
    default: (props) => {
      g.props = props;
      return <div role="dialog" aria-label="Settings stub" />;
    },
  })),
}));

const handlers = () => ({
  onClose: vi.fn(),
  startSettingsRead: vi.fn(),
  onHomeSaved: vi.fn(),
  onDriveTimesRecalculated: vi.fn(),
  onDriveTimesRefreshed: vi.fn(),
  onSignOut: vi.fn(),
  onSubRegionsSaved: vi.fn(),
});

afterEach(() => {
  act(() => { cleanup(); });
  uninstallBackBrowser();
});

describe('SettingsDialogHost while the chunk is pending', () => {
  it('shows the settings stand-in', () => {
    render(<SettingsDialogHost focusField={null} restoreFocusFallback={null} {...handlers()} />);

    expect(screen.getByTestId('settings-fallback')).toHaveAttribute('aria-label', 'Settings');
    expect(screen.queryByRole('dialog', { name: 'Settings stub' })).toBe(null);
  });

  it('closes through the stand-in when Back is pressed', async () => {
    const browser = installBackBrowser();
    const props = handlers();
    render(<SettingsDialogHost focusField={null} restoreFocusFallback={null} {...props} />);
    await browser.settle();

    await browser.back();

    expect(props.onClose).toHaveBeenCalledTimes(1);
  });
});

describe('SettingsDialogHost once the chunk has arrived', () => {
  const restore = () => null;
  const mount = async (extra = {}) => {
    const props = handlers();
    render(<SettingsDialogHost focusField="subRegions" restoreFocusFallback={restore} {...props} {...extra} />);
    await act(async () => { g.release(); });
    await screen.findByRole('dialog', { name: 'Settings stub' });
    return props;
  };

  it('replaces the stand-in with the dialog', async () => {
    await mount();

    expect(screen.queryByTestId('settings-fallback')).toBe(null);
  });

  it('hands the dialog its focus field', async () => {
    await mount();

    expect(g.props.focusField).toBe('subRegions');
  });

  it('hands the dialog a null focus field as null', async () => {
    await mount({ focusField: null });

    expect(g.props.focusField).toBe(null);
  });

  it('hands the dialog its focus fallback', async () => {
    await mount();

    expect(g.props.restoreFocusFallback).toBe(restore);
  });

  it.each([
    'onClose', 'startSettingsRead', 'onHomeSaved', 'onDriveTimesRecalculated', 'onDriveTimesRefreshed',
    'onSignOut', 'onSubRegionsSaved',
  ])('hands the dialog %s unchanged', async (name) => {
    const props = await mount();

    expect(g.props[name]).toBe(props[name]);
  });

  it('hands the dialog nothing else', async () => {
    await mount();

    expect(Object.keys(g.props).sort()).toEqual([
      'focusField', 'onClose', 'onDriveTimesRecalculated', 'onDriveTimesRefreshed', 'onHomeSaved', 'onSignOut',
      'onSubRegionsSaved', 'restoreFocusFallback', 'startSettingsRead',
    ]);
  });
});
