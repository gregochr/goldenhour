import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import SettingsDialogHost from '../components/app/SettingsDialogHost.jsx';

/**
 * The settings dialog's mount once its chunk has arrived (shell-app-split-plan.md, step A6): the dialog is a stub that
 * records the props it was given. The pending stand-in is `SettingsDialogHostPending.test.jsx`'s and a failed chunk
 * is `SettingsDialogHostFailure.test.jsx`'s; `lazy()` loads once per file, so each state has its own file.
 */

const g = vi.hoisted(() => ({ props: null }));

vi.mock('../utils/settingsModalChunk.js', () => ({
  loadSettingsModal: () => Promise.resolve({
    default: (props) => {
      g.props = props;
      return <div role="dialog" aria-label="Settings stub" />;
    },
  }),
}));

const handlers = () => ({
  onClose: vi.fn(),
  startSettingsRead: vi.fn(),
  onHomeSaved: vi.fn(),
  onDriveTimesRecalculated: vi.fn(),
  onDriveTimesRefreshed: vi.fn(),
  onSignOut: vi.fn(),
  onSubRegionsSaved: vi.fn(),
  onChooseInterests: vi.fn(),
});

afterEach(() => {
  act(() => { cleanup(); });
});

describe('SettingsDialogHost once the chunk has arrived', () => {
  const restore = () => null;
  const mount = async (extra = {}) => {
    const props = handlers();
    render(<SettingsDialogHost focusField="subRegions" restoreFocusFallback={restore} {...props} {...extra} />);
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
    'onSignOut', 'onSubRegionsSaved', 'onChooseInterests',
  ])('hands the dialog %s unchanged', async (name) => {
    const props = await mount();

    expect(g.props[name]).toBe(props[name]);
  });

  it('hands the dialog what the reader shoots', async () => {
    const interests = { nightSkyEvents: false, darkSkyNights: true };
    await mount({ interests });

    expect(g.props.interests).toBe(interests);
  });

  it('hands the dialog nothing else', async () => {
    await mount();

    expect(Object.keys(g.props).sort()).toEqual([
      'focusField', 'interests', 'onChooseInterests', 'onClose', 'onDriveTimesRecalculated', 'onDriveTimesRefreshed',
      'onHomeSaved', 'onSignOut', 'onSubRegionsSaved', 'restoreFocusFallback', 'startSettingsRead',
    ]);
  });
});
