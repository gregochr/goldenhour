import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import AppOverlays from '../components/app/AppOverlays.jsx';

/**
 * What can stand over the page (shell-app-split-plan.md, step A10): the settings dialog's host and the two sign-in
 * prompts, each a stub here that records the props it was given.
 */

const g = vi.hoisted(() => ({ host: null, subRegions: null, postcode: null }));

vi.mock('../components/app/SettingsDialogHost.jsx', () => ({
  default: (props) => {
    g.host = props;
    return <div role="dialog" aria-label="Settings stub" />;
  },
}));
vi.mock('../components/subregions/SubRegionSignInPrompt.jsx', () => ({
  default: (props) => {
    g.subRegions = props;
    return null;
  },
}));
vi.mock('../components/auth/PostcodePromptOverlay.jsx', () => ({
  default: (props) => {
    g.postcode = props;
    return <div role="dialog" aria-label="Postcode stub" />;
  },
}));

const inputs = () => ({
  settings: {
    settingsOpen: false,
    settingsFocus: 'subRegions',
    settingsReturnFocus: () => null,
    closeSettings: vi.fn(),
    handleSubRegionsSaved: vi.fn(),
  },
  reader: { startSettingsRead: vi.fn(), homeSaved: vi.fn(), driveTimesRecalculated: vi.fn() },
  prompt: { showPostcodePrompt: false, handlePromptSaved: vi.fn(), handlePromptNotNow: vi.fn() },
  role: 'LITE_USER',
  rewind: null,
  onSignOut: vi.fn(),
  onDriveTimesRefreshed: vi.fn(),
});

const open = (props) => ({ ...props, settings: { ...props.settings, settingsOpen: true } });
const prompting = (props) => ({ ...props, prompt: { ...props.prompt, showPostcodePrompt: true } });

beforeEach(() => {
  g.host = null;
  g.subRegions = null;
  g.postcode = null;
});

afterEach(cleanup);

describe('AppOverlays', () => {
  it('adds no element of its own with every dialog closed', () => {
    const { container } = render(<AppOverlays {...inputs()} />);

    expect(container.childElementCount).toBe(0);
  });

  it('mounts the settings dialog while settings are open', () => {
    render(<AppOverlays {...open(inputs())} />);

    expect(screen.getByRole('dialog', { name: 'Settings stub' })).toBeInTheDocument();
  });

  it.each([
    ['focusField', (p) => p.settings.settingsFocus],
    ['restoreFocusFallback', (p) => p.settings.settingsReturnFocus],
    ['onClose', (p) => p.settings.closeSettings],
    ['startSettingsRead', (p) => p.reader.startSettingsRead],
    ['onHomeSaved', (p) => p.reader.homeSaved],
    ['onDriveTimesRecalculated', (p) => p.reader.driveTimesRecalculated],
    ['onDriveTimesRefreshed', (p) => p.onDriveTimesRefreshed],
    ['onSignOut', (p) => p.onSignOut],
    ['onSubRegionsSaved', (p) => p.settings.handleSubRegionsSaved],
  ])('hands the settings dialog its %s', (name, source) => {
    const props = open(inputs());
    render(<AppOverlays {...props} />);

    expect(g.host[name]).toBe(source(props));
  });

  it('hands the area prompt the role', () => {
    render(<AppOverlays {...inputs()} />);

    expect(g.subRegions.userRole).toBe('LITE_USER');
  });

  it('leaves the area prompt free with no rewind', () => {
    render(<AppOverlays {...inputs()} />);

    expect(g.subRegions.suppressed).toBe(false);
  });

  it('holds the area prompt back under a rewind', () => {
    render(<AppOverlays {...inputs()} rewind={{ to: '2026-08-01T12:00:00Z' }} />);

    expect(g.subRegions.suppressed).toBe(true);
  });

  it('tells the settings owner when the area prompt saves', () => {
    const props = inputs();
    render(<AppOverlays {...props} />);

    expect(g.subRegions.onSaved).toBe(props.settings.handleSubRegionsSaved);
  });

  it('mounts the postcode prompt when it is due', () => {
    render(<AppOverlays {...prompting(inputs())} />);

    expect(screen.getByRole('dialog', { name: 'Postcode stub' })).toBeInTheDocument();
  });

  it.each([
    ['onSaved', 'handlePromptSaved'],
    ['onNotNow', 'handlePromptNotNow'],
  ])('hands the postcode prompt its %s', (name, handler) => {
    const props = prompting(inputs());
    render(<AppOverlays {...props} />);

    expect(g.postcode[name]).toBe(props.prompt[handler]);
  });
});
