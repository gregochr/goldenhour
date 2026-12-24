import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import ShellMapView from '../components/shell/ShellMapView.jsx';
import MapScreenOrigin from '../components/shell/MapScreenOrigin.jsx';
import MapScreenOriginFact from '../components/shell/MapScreenOriginFact.jsx';
import MapScreenFind from '../components/shell/MapScreenFind.jsx';
import { useMapList } from '../context/MapListContext.jsx';

const seen = vi.hoisted(() => ({}));
vi.mock('../components/MapScreen.jsx', () => ({
  default: (props) => {
    seen.view = props;
    return <div>{props.children}</div>;
  },
}));

const AWAY = { id: 3, name: 'The Lake District', baseName: 'Keswick' };
const fn = () => vi.fn();

function Pane() {
  return <span data-testid="pane">{useMapList()?.name}</span>;
}

function mount(over = {}) {
  const props = {
    askOvertaken: 7, askOvertakenAnswer: 3, overtakeAsk: fn(), open: true, onClose: fn(), closeMap: fn(),
    scrimHeld: false, onRoute: fn(), titleRef: { current: null }, right: 340, note: 'No forecast for that day',
    setNote: fn(), isMobile: false, openFind: fn(), origin: null, homePlace: 'Newcastle', setOrigin: fn(),
    ask: <em />, mapListDoor: { name: 'the list door' }, mapPane: <Pane />, ...over,
  };
  render(<ShellMapView {...props} />);
  return props;
}

describe('ShellMapView', () => {
  it('hands the view what the shell holds, under the names the view reads', () => {
    const props = mount();
    expect(seen.view).toMatchObject({
      askOvertaken: 7, askOvertakenAnswer: 3, overtakeAsk: props.overtakeAsk, open: true, onClose: props.onClose,
      onRoute: props.onRoute, titleRef: props.titleRef, right: 340, note: props.note, phone: false, ask: props.ask,
    });
  });

  it('puts the pane under the shell\'s List door', () => {
    mount();
    expect(screen.getByTestId('pane')).toHaveTextContent('the list door');
  });

  it('closes on a press on the scrim only when nothing holds it', () => {
    const free = mount();
    seen.view.onScrimPress();
    expect(free.closeMap).toHaveBeenCalledTimes(1);

    const held = mount({ scrimHeld: true });
    seen.view.onScrimPress();
    expect(held.closeMap).not.toHaveBeenCalled();
  });

  it('clears the note when it is dismissed', () => {
    const { setNote } = mount();
    seen.view.onDismissNote();
    expect(setNote).toHaveBeenCalledWith(null);
  });

  it.each([false, true])('draws Find and the reader\'s home (phone: %s)', (isMobile) => {
    const props = mount({ isMobile });
    expect(seen.view.find.type).toBe(MapScreenFind);
    expect(seen.view.find.props).toStrictEqual({ isMobile, openFind: props.openFind });
    expect(seen.view.origin.type).toBe(MapScreenOrigin);
    expect(seen.view.origin.props).toStrictEqual({
      isMobile, origin: null, homePlace: 'Newcastle', setOrigin: props.setOrigin, mapTitleRef: props.titleRef,
    });
  });

  it('names an away origin in the header with no home set, and gives the phone its origin button', () => {
    const props = mount({ isMobile: true, origin: AWAY, homePlace: null });
    expect(seen.view.origin.props.origin).toBe(AWAY);
    expect(seen.view.originFact.type).toBe(MapScreenOriginFact);
    expect(seen.view.originFact.props).toStrictEqual({ origin: AWAY, homePlace: null, openFind: props.openFind });
  });

  it('has no origin button for the wider header', () => {
    mount();
    expect(seen.view.originFact).toBeNull();
  });

  it.each([false, true])('names no origin with neither a base nor a home (phone: %s)', (isMobile) => {
    mount({ isMobile, homePlace: null });
    expect(seen.view.origin).toBeNull();
    expect(seen.view.originFact).toBeNull();
  });
});
