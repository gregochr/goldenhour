import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import FavouriteToggle, { useFavouriteUpsell } from '../components/shared/FavouriteToggle.jsx';
import { withFavourites } from './favouritesKit.jsx';
import { installViewport, resetViewport } from './askViewport.js';

const UPSELL = {
  open: false, id: 'u', toggle: vi.fn(), close: vi.fn(), setTrigger: vi.fn(),
};
const KEY = 'king-tide:2026-12-03';

function LockedDoor() {
  const upsell = useFavouriteUpsell();
  return <FavouriteToggle kind="place" id={4} name="Bamburgh" upsell={upsell} />;
}

/** The words, their class and the starred mark for every form the toggle takes. */
describe('FavouriteToggle words', () => {
  afterEach(resetViewport);

  it('the Lite door names the panel it controls only while that panel is open', () => {
    render(withFavourites(<LockedDoor />, { status: 'locked' }));
    const door = screen.getByRole('button');
    expect(door).not.toHaveAttribute('aria-controls');
    fireEvent.click(door);
    expect(door.getAttribute('aria-controls')).toBeTruthy();
  });

  it.each([
    // the toggle, its words, their class
    [{ kind: 'place', icon: false, phone: false, status: 'ready', kept: false }, 'Bookmark', 'wf-fav-t'],
    [{ kind: 'place', icon: false, phone: false, status: 'ready', kept: true }, 'Bookmarked', 'wf-fav-t'],
    [{ kind: 'place', icon: false, phone: true, status: 'ready', kept: true }, 'Bookmarked', 'sr-only'],
    [{ kind: 'area', icon: false, phone: false, status: 'ready', kept: true }, 'Bookmarked', 'wf-fav-t'],
    [{ kind: 'place', icon: true, phone: false, status: 'ready', kept: false }, 'Bookmark Bamburgh', 'sr-only'],
    [{ kind: 'place', icon: true, phone: false, status: 'ready', kept: true }, 'Remove bookmark Bamburgh', 'sr-only'],
    [{ kind: 'date', icon: false, phone: true, status: 'ready', kept: false }, 'Watch this date', 'wf-fav-t wf-fav-t-date'],
    [{ kind: 'date', icon: false, phone: false, status: 'ready', kept: true }, 'Watching', 'wf-fav-t wf-fav-t-date'],
    [{ kind: 'date', icon: true, phone: false, status: 'ready', kept: true }, 'Watching', 'wf-fav-t wf-fav-t-date'],
    [{ kind: 'place', icon: false, phone: false, status: 'locked', kept: false }, 'Bookmark', 'wf-fav-t'],
    [{ kind: 'place', icon: true, phone: false, status: 'locked', kept: false }, 'Bookmark Bamburgh', 'sr-only'],
    [{ kind: 'date', icon: false, phone: false, status: 'locked', kept: false }, 'Watch this date', 'wf-fav-t wf-fav-t-date'],
    [{ kind: 'date', icon: true, phone: true, status: 'locked', kept: false }, 'Watch this date', 'wf-fav-t wf-fav-t-date'],
  ])('%o reads %s', (form, words, wordsClass) => {
    const {
      kind, icon, phone, status, kept,
    } = form;
    installViewport(phone ? 390 : 1280);
    const isDate = kind === 'date';
    render(withFavourites(
      <FavouriteToggle
        kind={kind}
        id={isDate ? KEY : 4}
        name="Bamburgh"
        upsell={UPSELL}
        icon={icon}
        matchedKeys={isDate ? [KEY] : undefined}
      />,
      {
        status, places: kept ? [4] : [], areas: kept ? [4] : [], dates: kept ? [KEY] : [],
      },
    ));
    const button = screen.getByRole('button');
    const text = screen.getByText(words);
    expect(text).toHaveAttribute('class', wordsClass);
    expect(button).toContainElement(text);
    expect(button.className).toBe(`wf-fav${icon ? ' wf-fav--icon' : ''}${status === 'locked' ? ' wf-fav-locked' : ''}`);
    expect(button.getAttribute('data-starred')).toBe(status === 'locked' ? null : String(kept));
  });
});
