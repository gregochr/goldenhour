import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { AskPlaceSlotContext, createCoverStore } from '../context/AskPlaceSlotContext.jsx';
import AskPlaceDoors from '../components/map/AskPlaceDoors.jsx';

/**
 * `components/map/AskPlaceDoors.jsx` (map-place-panel-plan.md K5): registers the Map's doors in the shell's offer, keeps
 * them current, and takes each down the moment it stops being true. `MapViewAsk.test.jsx` proves what `MapView` hands it;
 * this file proves the registration itself.
 */
const offer = () => ({
  cover: createCoverStore(),
  pickRef: { current: null },
  backRef: { current: null },
  placeOpenRef: { current: false },
});

function mount(slot, props = {}) {
  const onPick = vi.fn();
  const onBack = vi.fn();
  const tree = (next) => (
    <AskPlaceSlotContext.Provider value={slot}>
      <AskPlaceDoors pickOn backOn placeOpen onPick={onPick} onBack={onBack} {...props} {...next} />
    </AskPlaceSlotContext.Provider>
  );
  const view = render(tree());
  return {
    ...view, onPick, onBack, update: (next) => view.rerender(tree(next)),
  };
}

describe('AskPlaceDoors', () => {
  it('draws nothing and registers nothing outside the shell', () => {
    const { container } = render(<AskPlaceDoors pickOn backOn placeOpen onPick={vi.fn()} onBack={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('registers each door that is on, and the place-open flag', () => {
    const slot = offer();
    const { onPick, onBack } = mount(slot);

    slot.pickRef.current(3, { opener: null });
    slot.backRef.current();

    expect(onPick).toHaveBeenCalledWith(3, { opener: null });
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(slot.placeOpenRef.current).toBe(true);
  });

  it('registers only the doors that are on', () => {
    const slot = offer();
    mount(slot, { pickOn: false, backOn: false, placeOpen: false });

    expect(slot.pickRef.current).toBeNull();
    expect(slot.backRef.current).toBeNull();
    expect(slot.placeOpenRef.current).toBe(false);
  });

  it('takes a door down when it turns off, and calls the LATEST handler through a door registered earlier', () => {
    const slot = offer();
    const { update, onPick } = mount(slot);
    const door = slot.pickRef.current;
    const later = vi.fn();

    update({ onPick: later, backOn: false });

    expect(slot.backRef.current).toBeNull();
    door(1, undefined);
    expect(later).toHaveBeenCalledWith(1, undefined);
    expect(onPick).not.toHaveBeenCalled();
  });

  it('clears every door when the map goes', () => {
    const slot = offer();
    const { unmount } = mount(slot);

    unmount();

    expect(slot.pickRef.current).toBeNull();
    expect(slot.backRef.current).toBeNull();
    expect(slot.placeOpenRef.current).toBe(false);
  });
});

describe('createCoverStore', () => {
  it('starts uncovered, notifies only on a change, and stops notifying after unsubscribe', () => {
    const store = createCoverStore();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    expect(store.get()).toBe(false);

    store.set(false);
    expect(listener).not.toHaveBeenCalled();
    store.set(true);
    store.set(true);
    expect(store.get()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    store.set(false);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
