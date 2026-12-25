import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import FavouriteToggle from '../components/shared/FavouriteToggle.jsx';
import { withFavourites } from './favouritesKit.jsx';
import { installViewport, resetViewport } from './askViewport.js';

const UPSELL = {
  open: false, id: 'u', toggle: vi.fn(), close: vi.fn(), setTrigger: vi.fn(),
};
const KEY = 'king-tide:2026-12-03';

/** The words, their class and the starred mark for every form the toggle takes. */
describe('FavouriteToggle words', () => {
  afterEach(resetViewport);

  it.each([
    // kind, icon, phone, status, kept, words, class
    ['place', false, false, 'ready', false, 'Bookmark', 'wf-fav-t'],
    ['place', false, false, 'ready', true, 'Bookmarked', 'wf-fav-t'],
    ['place', false, true, 'ready', true, 'Bookmarked', 'sr-only'],
    ['area', false, false, 'ready', true, 'Bookmarked', 'wf-fav-t'],
    ['place', true, false, 'ready', false, 'Bookmark Bamburgh', 'sr-only'],
    ['place', true, false, 'ready', true, 'Remove bookmark Bamburgh', 'sr-only'],
    ['date', false, true, 'ready', false, 'Watch this date', 'wf-fav-t wf-fav-t-date'],
    ['date', false, false, 'ready', true, 'Watching', 'wf-fav-t wf-fav-t-date'],
    ['date', true, false, 'ready', true, 'Watching', 'wf-fav-t wf-fav-t-date'],
    ['place', false, false, 'locked', false, 'Bookmark', 'wf-fav-t'],
    ['place', true, false, 'locked', false, 'Bookmark Bamburgh', 'sr-only'],
    ['date', false, false, 'locked', false, 'Watch this date', 'wf-fav-t wf-fav-t-date'],
    ['date', true, true, 'locked', false, 'Watch this date', 'wf-fav-t wf-fav-t-date'],
  ])('%s icon=%s phone=%s %s kept=%s reads %s', (kind, icon, phone, status, kept, words, wordsClass) => {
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
