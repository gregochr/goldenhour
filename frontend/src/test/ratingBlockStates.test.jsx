/**
 * The "How was it?" block for each role and state, in the phone card and the docked panel, over the real
 * `useOutcomeRatings`: what is drawn, and what is asked of the server (method, path and body).
 */
import {
  describe, it, expect,
} from 'vitest';
import { render } from '@testing-library/react';
import React from 'react';

import {
  LIVE, PAST_SUNRISE, RATINGS_PATH, SURFACES, Surface, YESTERDAY, block, change, chip, describeBlock,
  landPut, notSeen, press, ratingServer, refusePut, served, settle, stars, api, ratingWorld,
} from './ratingPinKit.jsx';
import { setRewind } from '../utils/rewind.js';

ratingWorld();

const STARS_PLAIN = '★1 | ★2 | ★3 | ★4 | ★5';
const unrated = (meta, kind = 'sunset', admin = 'no') => [
  `div.wf-rate-q: How was it?${meta}`,
  `div.wf-rate-grid: ${STARS_PLAIN}`,
  'button.wf-rate-ns: Didn\'t see it',
  'div.wf-rate-status[status]: ',
  `state=unrated kind=${kind} admin=${admin}`,
];
const CHIPS_OFF = 'div.wf-seen[group]: Colour p=false | Mist p=false | Inversion p=false | Flat p=false | No clouds p=false';
const rated3 = (admin = 'no') => [
  'div.wf-rate-done: Change',
  CHIPS_OFF,
  'div.wf-rate-status[status]: ',
  `state=rated kind=sunset admin=${admin}`,
];
const LITE = [
  'div.wf-rate-q: How was it?Pro',
  'div.wf-rate-grid is-locked: ★1 d=true | ★2 d=true | ★3 d=true | ★4 d=true | ★5 d=true',
  'button.wf-rate-ns: Didn\'t see it d=true',
  'div.wf-seen is-locked[group]: Colour p=false d=true | Mist p=false d=true | Inversion p=false d=true'
    + ' | Flat p=false d=true | No clouds p=false d=true',
  'p.wf-rate-note[status]: Rate how the sky turned out.',
  'state=lite kind=sunset admin=no',
];

const mount = async (props) => {
  const view = render(<Surface {...props} />);
  await settle();
  return view;
};
const RANGE = [RATINGS_PATH, { params: { from: YESTERDAY, to: '2026-06-15' } }];
const putBody = (rating, seen) => ({
  locationId: 7, eventDate: YESTERDAY, eventType: 'SUNSET', rating, ...(seen === undefined ? {} : { seen }),
});

describe.each(SURFACES)('the rating block on the %s', (surface) => {
  describe.each([['PRO_USER', 'no'], ['ADMIN', 'yes']])('for %s', (userRole, admin) => {
    it('is unrated on a past window, after one range read', async () => {
      ratingServer(api);
      await mount({ surface, userRole });
      expect(describeBlock()).toEqual(unrated('Sunset was yesterday 21:10', 'sunset', admin));
      expect(api.get.mock.calls).toEqual([RANGE]);
      expect(api.put).not.toHaveBeenCalled();
    });

    it('draws a sunrise in sunrise words', async () => {
      ratingServer(api);
      await mount({ surface, userRole, event: PAST_SUNRISE });
      expect(describeBlock()).toEqual(unrated('Sunrise was yesterday 04:30', 'sunrise', admin));
    });

    it('is rated once the read answers a record', async () => {
      ratingServer(api, { mine: [served()] });
      await mount({ surface, userRole });
      expect(describeBlock()).toEqual(rated3(admin));
      expect(document.querySelector('.wf-rate-you').textContent).toBe('You rated ★★★☆☆ 3★3 out of 5');
    });

    it('says not seen for a record with no star, with no chips', async () => {
      ratingServer(api, { mine: [served({ rating: null, seen: 'NOT_SEEN' })] });
      await mount({ surface, userRole });
      expect(describeBlock()).toEqual(['div.wf-rate-done: Change', `state=not-seen kind=sunset admin=${admin}`]);
      expect(document.querySelector('.wf-rate-you').textContent).toBe('You marked this not seen');
    });

    it('puts the star, dims while it saves, then shows the stored row', async () => {
      const server = ratingServer(api);
      await mount({ surface, userRole });
      await press(stars()[3]);
      expect(api.put.mock.calls).toEqual([[RATINGS_PATH, putBody(4)]]);
      expect(describeBlock()).toEqual([
        'div.wf-rate-q: How was it?Sunset was yesterday 21:10',
        'div.wf-rate-grid is-saving: ★1 d=true | ★2 d=true | ★3 d=true | ★4 d=true sel= | ★5 d=true',
        'button.wf-rate-ns is-saving: Didn\'t see it d=true',
        'div.wf-rate-status[status]: ',
        `state=saving kind=sunset admin=${admin}`,
      ]);
      await landPut(server);
      expect(describeBlock()).toEqual(rated3(admin));
    });

    it('puts "didn\'t see it" as a null star tagged NOT_SEEN', async () => {
      const server = ratingServer(api);
      await mount({ surface, userRole });
      await press(notSeen());
      expect(api.put.mock.calls).toEqual([[RATINGS_PATH, putBody(null, 'NOT_SEEN')]]);
      await landPut(server);
      expect(block().dataset.state).toBe('not-seen');
    });

    it('shows the grid again while changing, with the held star pressed', async () => {
      ratingServer(api, { mine: [served()] });
      await mount({ surface, userRole });
      await press(change());
      expect(describeBlock()).toEqual([
        'div.wf-rate-q: How was it?Tap to replace your 3★',
        'div.wf-rate-grid: ★1 p=false | ★2 p=false | ★3 p=true sel= | ★4 p=false | ★5 p=false',
        'button.wf-rate-ns: Didn\'t see it p=false',
        CHIPS_OFF,
        'div.wf-rate-status[status]: ',
        `state=changing kind=sunset admin=${admin}`,
      ]);
      expect(api.put).not.toHaveBeenCalled();
    });

    it('says saving, not changing, while a replacement is in flight', async () => {
      ratingServer(api, { mine: [served()] });
      await mount({ surface, userRole });
      await press(change());
      await press(stars()[4]);
      expect(describeBlock()[1]).toBe(
        'div.wf-rate-grid is-saving: ★1 p=false d=true | ★2 p=false d=true | ★3 p=false d=true | ★4 p=false d=true'
          + ' | ★5 p=true d=true sel=',
      );
      expect(block().dataset.state).toBe('saving');
    });

    it('changing a not-seen record presses "Didn\'t see it"', async () => {
      ratingServer(api, { mine: [served({ rating: null })] });
      await mount({ surface, userRole });
      await press(change());
      expect(describeBlock()[0]).toBe('div.wf-rate-q: How was it?Tap to replace "not seen"');
      expect(describeBlock()[2]).toBe('button.wf-rate-ns: Didn\'t see it p=true sel=');
    });

    it('keeps the grid with the line when the save is refused', async () => {
      const server = ratingServer(api);
      await mount({ surface, userRole });
      await press(stars()[1]);
      await refusePut(server);
      expect(describeBlock()).toEqual([
        ...unrated('Sunset was yesterday 21:10', 'sunset', admin).slice(0, 3),
        'div.wf-rate-status[status]: Not saved. Tap a star again.',
        `state=unrated kind=sunset admin=${admin}`,
      ]);
      expect(document.querySelector('.wf-rate-status i')).toHaveAttribute('aria-hidden', 'true');
    });

    it('sends a tag with the held star, and null to take it back', async () => {
      const server = ratingServer(api, { mine: [served()] });
      await mount({ surface, userRole });
      await press(chip('MIST'));
      expect(describeBlock()[1]).toContain('div.wf-seen is-saving[group]: Colour p=false d=true | Mist p=true d=true');
      expect(block().dataset.state).toBe('rated');
      await landPut(server);
      await press(chip('MIST'));
      await landPut(server, 1);
      expect(api.put.mock.calls).toEqual([
        [RATINGS_PATH, putBody(3, 'MIST')], [RATINGS_PATH, putBody(3, null)],
      ]);
      expect(describeBlock()).toEqual(rated3(admin));
    });

    it('says the tag was not saved, keeping the rated row', async () => {
      const server = ratingServer(api, { mine: [served()] });
      await mount({ surface, userRole });
      await press(chip('FLAT'));
      await refusePut(server);
      expect(describeBlock()).toEqual([
        'div.wf-rate-done: Change',
        CHIPS_OFF,
        'div.wf-rate-status[status]: Tag not saved. Tap it again.',
        `state=rated kind=sunset admin=${admin}`,
      ]);
    });

    it('is still usable after a failed range read', async () => {
      ratingServer(api, { failLoad: true });
      await mount({ surface, userRole });
      expect(describeBlock()).toEqual(unrated('Sunset was yesterday 21:10', 'sunset', admin));
    });
  });

  it('is locked for Lite, whatever the record, and never puts', async () => {
    ratingServer(api, { mine: [served()] });
    await mount({ surface, userRole: 'LITE_USER' });
    expect(describeBlock()).toEqual(LITE);
    await press(stars()[2]);
    expect(describeBlock()[4]).toBe('p.wf-rate-note[status]: Rating is part of Pro.');
    await press(notSeen());
    await press(chip('MIST'));
    expect(api.put).not.toHaveBeenCalled();
    expect(api.get.mock.calls).toEqual([RANGE]);
  });

  it.each([
    ['a chip', () => chip('CLEAR')],
    ['"Didn\'t see it"', () => notSeen()],
  ])('a Lite press on %s alone swaps the line', async (_name, node) => {
    ratingServer(api);
    await mount({ surface, userRole: 'LITE_USER' });
    await press(node());
    expect(describeBlock()[4]).toBe('p.wf-rate-note[status]: Rating is part of Pro.');
  });

  it.each([
    ['a signed-out reader', { userRole: null }],
    ['an unknown role', { userRole: 'GUEST' }],
    ['a window still to come', { userRole: 'PRO_USER', event: LIVE }],
    ['a rewind', { userRole: 'ADMIN', rewound: true }],
  ])('draws no block for %s', async (_name, props) => {
    ratingServer(api);
    await mount({ surface, ...props });
    expect(block()).toBeNull();
    expect(api.put).not.toHaveBeenCalled();
  });

  it('draws no block while a rewind is set, even if the hook was not told', async () => {
    ratingServer(api);
    setRewind('2026-06-15T09:00:00Z');
    await mount({ surface, userRole: 'ADMIN' });
    expect(block()).toBeNull();
  });

  it('asks for every reader\'s ratings only when an admin opens the box, and again after their save', async () => {
    const server = ratingServer(api);
    await mount({ surface, userRole: 'ADMIN' });
    expect(api.get.mock.calls).toEqual([RANGE]);
    await press(document.querySelector('.wf-adm-h'));
    const all = [`${RATINGS_PATH}/all`, { params: { locationId: 7, date: YESTERDAY, eventType: 'SUNSET' } }];
    expect(api.get.mock.calls).toEqual([RANGE, all]);
    await press(stars()[0]);
    await landPut(server);
    expect(api.get.mock.calls).toEqual([RANGE, all, all]);
    await press(chip('COLOUR'));
    await landPut(server, 1);
    expect(api.get.mock.calls).toEqual([RANGE, all, all, all]);
  });
});
