import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/react';
import ShellMastheadBand from '../components/shell/ShellMastheadBand.jsx';

const seen = vi.hoisted(() => ({}));
vi.mock('../components/shell/ShellMasthead.jsx', () => ({
  default: (props) => {
    seen.masthead = props;
    return <div>{props.light}{props.menu}</div>;
  },
}));
vi.mock('../components/shell/ShellMastLight.jsx', () => ({ default: (props) => { seen.light = props; return null; } }));
vi.mock('../components/shell/ShellMastMenu.jsx', () => ({ default: (props) => { seen.menu = props; return null; } }));

/** A named stand-in per prop, so a prop sent to the wrong place or dropped shows. */
const fn = () => vi.fn();
const AWAY = { id: 3, name: 'The Lake District', baseName: 'Keswick' };
const input = () => ({
  isMobile: true, findOffered: true, openFind: fn(), searchOpen: true, healthDot: <i />, healthPill: <b />,
  askRoom: <em />, light: { sunrise: '08:29' }, awayLight: { sunrise: '08:11' }, origin: AWAY, setOrigin: fn(),
  homePlace: 'Newcastle', lightPopOpen: true, lightShown: true, setLightPopOpen: fn(), setLensPopover: fn(),
  closeShellLayers: fn(), onSetPostcode: fn(), onOpenSettings: fn(), onSignOut: fn(), menuBtnRef: { current: null },
  mastMenuOpen: true, setMastMenuOpen: fn(), healthStatusLine: <s />, guideScreenPage: 'plan', toggleGuide: fn(),
  guide: { guideModal: false }, guideDockShown: true, onOpenOperations: fn(), operationsPane: <u />,
});
const pick = (from, names) => Object.fromEntries(names.map((name) => [name, from[name]]));

let props;
beforeEach(() => {
  props = input();
  render(<ShellMastheadBand {...props} />);
});

describe('ShellMastheadBand', () => {
  it('gives the masthead what it draws itself, with the light and the menu as nodes', () => {
    const { light, menu, ...rest } = seen.masthead;
    expect(rest).toStrictEqual(pick(props, [
      'isMobile', 'findOffered', 'openFind', 'searchOpen', 'healthDot', 'healthPill', 'askRoom',
    ]));
    expect(light).toBeTruthy();
    expect(menu).toBeTruthy();
  });

  it('gives today\'s light both lights, the away origin and its popover', () => {
    expect(seen.light).toStrictEqual({
      ...pick(props, [
        'light', 'awayLight', 'origin', 'homePlace', 'isMobile', 'lightPopOpen', 'lightShown', 'setLensPopover',
        'setLightPopOpen', 'findOffered', 'openFind', 'closeShellLayers', 'onSetPostcode', 'onOpenSettings',
        'searchOpen', 'menuBtnRef',
      ]),
      phone: true,
    });
  });

  it('gives the menu its rows\' state and doors', () => {
    expect(seen.menu).toStrictEqual(pick(props, [
      'isMobile', 'mastMenuOpen', 'setMastMenuOpen', 'setLensPopover', 'menuBtnRef', 'healthStatusLine',
      'closeShellLayers', 'onOpenSettings', 'onSetPostcode', 'onSignOut', 'origin', 'setOrigin', 'guideScreenPage',
      'toggleGuide', 'guide', 'guideDockShown', 'onOpenOperations', 'operationsPane',
    ]));
  });
});
