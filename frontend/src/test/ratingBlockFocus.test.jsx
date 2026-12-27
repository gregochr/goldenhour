/**
 * What the reader keeps across the "How was it?" block's layouts, in the phone card and the docked panel: focus (by
 * mouse, touch and keyboard), the nodes themselves, what each live region says, and what a late, refused or
 * out-of-order answer does after the place, the window or the role has moved on.
 */
import React, { StrictMode } from 'react';
import {
  describe, it, expect,
} from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import {
  OTHER_PLACE, PAST, PAST_SUNRISE, SURFACES, Surface, block, change, chip, landPut, notSeen, press,
  ratingServer, refusePut, served, settle, stars, api, ratingWorld,
} from './ratingPinKit.jsx';

ratingWorld();

const mount = async (props) => {
  const view = render(<Surface {...props} />, props.strict ? { wrapper: StrictMode } : undefined);
  await settle();
  return view;
};
const move = async (view, props) => {
  view.rerender(<Surface {...props} />);
  await settle();
};
/** A Pro reader on the surface with a 1-star save in flight. */
async function savingOneStar(surface) {
  const server = ratingServer(api);
  const view = await mount({ surface, userRole: 'PRO_USER' });
  await press(stars()[0]);
  return { server, view };
}
const q = (selector) => document.querySelector(selector);
const focused = () => document.activeElement;

/** Every text a `role="status"` node inside the block takes on, in order, from the moment this is called. */
function listen() {
  const heard = [];
  const last = new WeakMap();
  for (const node of block().querySelectorAll('[role="status"]')) last.set(node, node.textContent);
  const observer = new MutationObserver(() => {
    for (const node of block()?.querySelectorAll('[role="status"]') ?? []) {
      const before = last.get(node) ?? '';
      if (node.textContent !== before && node.textContent !== '') heard.push(node.textContent);
      last.set(node, node.textContent);
    }
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true });
  return { heard, stop: () => observer.disconnect() };
}

const INPUTS = {
  mouse: (user, node) => user.click(node),
  touch: (user, node) => user.pointer({ keys: '[TouchA]', target: node }),
  enter: async (user, node) => { act(() => node.focus()); await user.keyboard('{Enter}'); },
  space: async (user, node) => { act(() => node.focus()); await user.keyboard(' '); },
};

describe.each(SURFACES)('focus and nodes on the %s', (surface) => {
  describe.each(Object.keys(INPUTS))('by %s', (input) => {
    const hit = async (user, node) => { await act(() => INPUTS[input](user, node)); };

    it.each(['PRO_USER', 'ADMIN'])('rate, done and change for %s', async (userRole) => {
      const user = userEvent.setup();
      const server = ratingServer(api);
      await mount({ surface, userRole });
      const root = block();
      const star = stars()[2];
      await hit(user, star);
      expect(focused()).toBe(star);
      await landPut(server);
      await waitFor(() => expect(focused()).toBe(change()));
      expect(block()).toBe(root);
      await hit(user, change());
      await waitFor(() => expect(focused()).toBe(stars()[2]));
      expect(block()).toBe(root);
      await hit(user, stars()[4]);
      await landPut(server, 1);
      await waitFor(() => expect(focused()).toBe(change()));
      expect(block()).toBe(root);
      expect(server.puts.map((p) => p.body.rating)).toEqual([3, 5]);
    });

    it('not seen, then change lands on "Didn\'t see it"', async () => {
      const user = userEvent.setup();
      const server = ratingServer(api);
      await mount({ surface, userRole: 'PRO_USER' });
      await hit(user, notSeen());
      await landPut(server);
      await waitFor(() => expect(focused()).toBe(change()));
      await hit(user, change());
      await waitFor(() => expect(focused()).toBe(notSeen()));
    });

    it('keeps focus on a tag chip through the save and its undo', async () => {
      const user = userEvent.setup();
      const server = ratingServer(api, { mine: [served()] });
      await mount({ surface, userRole: 'PRO_USER' });
      const held = chip('MIST');
      await hit(user, held);
      await landPut(server);
      await hit(user, chip('MIST'));
      await landPut(server, 1);
      expect(chip('MIST')).toBe(held);
      expect(focused()).toBe(held);
      expect(held.getAttribute('aria-pressed')).toBe('false');
    });
  });

  it('a press while a save is in flight sends nothing', async () => {
    const server = ratingServer(api);
    await mount({ surface, userRole: 'PRO_USER' });
    await press(stars()[0]);
    await press(stars()[1]);
    await press(notSeen());
    expect(server.puts).toHaveLength(1);
  });

  it('keeps the shared first row, the chips and the admin box as the same nodes', async () => {
    const server = ratingServer(api, { mine: [served()] });
    await mount({ surface, userRole: 'ADMIN' });
    const root = block();
    const first = root.firstElementChild;
    const toggle = q('.wf-adm-h');
    const chips = q('.wf-seen');
    const tagLine = q('.wf-rate-status');
    act(() => toggle.focus());
    await press(chip('FLAT'));
    await landPut(server);
    expect(q('.wf-seen')).toBe(chips);
    expect(q('.wf-rate-status')).toBe(tagLine);
    await press(change());
    expect(block()).toBe(root);
    expect(root.firstElementChild).toBe(first);
    expect(first.className).toBe('wf-rate-q');
    expect(q('.wf-adm-h')).toBe(toggle);
    await press(stars()[0]);
    await landPut(server, 1);
    expect(root.firstElementChild).toBe(first);
    expect(first.className).toBe('wf-rate-done');
    expect(q('.wf-adm-h')).toBe(toggle);
  });

  it('keeps the status line and the chips mounted through saving, refusal and retry', async () => {
    const server = ratingServer(api, { mine: [served()] });
    await mount({ surface, userRole: 'PRO_USER' });
    await press(change());
    const line = q('.wf-rate-status');
    const chips = q('.wf-seen');
    const ear = listen();
    await press(stars()[0]);
    expect(q('.wf-rate-status')).toBe(line);
    expect(q('.wf-seen')).toBe(chips);
    await refusePut(server);
    expect(q('.wf-rate-status')).toBe(line);
    expect(q('.wf-seen')).toBe(chips);
    await press(stars()[0]);
    await landPut(server, 1);
    expect(ear.heard).toEqual(['Not saved. Tap a star again.']);
    ear.stop();
  });

  it('announces a refused tag once, and Lite\'s refusal once', async () => {
    const server = ratingServer(api, { mine: [served()] });
    const view = await mount({ surface, userRole: 'PRO_USER' });
    let ear = listen();
    await press(chip('MIST'));
    await refusePut(server);
    expect(ear.heard).toEqual(['Tag not saved. Tap it again.']);
    ear.stop();
    view.unmount();
    await mount({ surface, userRole: 'LITE_USER' });
    ear = listen();
    await press(stars()[0]);
    await press(stars()[1]);
    expect(ear.heard).toEqual(['Rating is part of Pro.']);
    ear.stop();
  });

  it('a refused save keeps focus on the pressed star, and a second press still works', async () => {
    const server = ratingServer(api);
    await mount({ surface, userRole: 'PRO_USER' });
    act(() => stars()[3].focus());
    await press(stars()[3]);
    await refusePut(server);
    expect(focused()).toBe(stars()[3]);
    await press(stars()[3]);
    await landPut(server, 1);
    await waitFor(() => expect(focused()).toBe(change()));
  });

  it.each([
    ['place', { location: OTHER_PLACE }],
    ['window', { event: PAST_SUNRISE }],
  ])('an answer landing after the %s changed leaves the new block alone', async (_name, next) => {
    const server = ratingServer(api, { mine: [served()] });
    const view = await mount({ surface, userRole: 'ADMIN' });
    await press(change());
    await press(stars()[0]);
    await move(view, { surface, userRole: 'ADMIN', ...next });
    expect(block().dataset.state).toBe('unrated');
    const star = stars()[1];
    act(() => star.focus());
    await landPut(server);
    expect(focused()).toBe(star);
    expect(block().dataset.state).toBe('unrated');
    await move(view, { surface, userRole: 'ADMIN' });
    expect(block().dataset.state).toBe('rated');
  });

  it('a refusal landing after the place changed is still waiting when the reader comes back', async () => {
    const { server, view } = await savingOneStar(surface);
    await move(view, { surface, userRole: 'PRO_USER', location: OTHER_PLACE });
    await refusePut(server);
    expect(q('.wf-rate-status').textContent).toBe('');
    await move(view, { surface, userRole: 'PRO_USER' });
    await waitFor(() => expect(q('.wf-rate-status').textContent).toBe('Not saved. Tap a star again.'));
  });

  it.each([
    ['another place', { location: OTHER_PLACE }],
    ['another window', { event: PAST_SUNRISE }],
  ])('still says a shown failure after %s and back', async (_name, next) => {
    const { server, view } = await savingOneStar(surface);
    await refusePut(server);
    await move(view, { surface, userRole: 'PRO_USER', ...next });
    await move(view, { surface, userRole: 'PRO_USER' });
    await waitFor(() => expect(q('.wf-rate-status').textContent).toBe('Not saved. Tap a star again.'));
  });

  it('Change clears a refused tag\'s line', async () => {
    const server = ratingServer(api, { mine: [served()] });
    await mount({ surface, userRole: 'PRO_USER' });
    await press(chip('MIST'));
    await refusePut(server);
    await press(change());
    expect(q('.wf-rate-status').textContent).toBe('');
  });

  it('drops Changing and the open admin box on another place and on another window', async () => {
    ratingServer(api, { mine: [served(), served({ locationId: 8 }), served({ eventType: 'SUNRISE' })] });
    const view = await mount({ surface, userRole: 'ADMIN' });
    for (const next of [{ location: OTHER_PLACE }, { event: PAST_SUNRISE }]) {
      await press(change());
      await press(q('.wf-adm-h'));
      await move(view, { surface, userRole: 'ADMIN', ...next });
      expect(block().dataset.state).toBe('rated');
      expect(q('.wf-adm-h').getAttribute('aria-expanded')).toBe('false');
      await move(view, { surface, userRole: 'ADMIN', event: PAST });
    }
  });

  it('a role change under a save in flight locks the block and the answer changes nothing', async () => {
    const { server, view } = await savingOneStar(surface);
    await move(view, { surface, userRole: 'LITE_USER' });
    expect(block().dataset.state).toBe('lite');
    await landPut(server);
    expect(block().dataset.state).toBe('lite');
    await move(view, { surface, userRole: null });
    expect(block()).toBeNull();
  });

  it('a tag pressed over a star in flight waits for it, and carries the new star', async () => {
    const server = ratingServer(api, { mine: [served()] });
    await mount({ surface, userRole: 'PRO_USER' });
    await press(chip('MIST'));
    await press(change());
    await press(stars()[0]);
    expect(server.puts).toHaveLength(1);
    await landPut(server);
    await waitFor(() => expect(server.puts).toHaveLength(2));
    expect(server.puts[1].body.rating).toBe(1);
    await landPut(server, 1);
    await waitFor(() => expect(block().dataset.state).toBe('rated'));
  });

  it('behaves the same under StrictMode, and clears the failure when it goes', async () => {
    const server = ratingServer(api);
    const view = await mount({ surface, userRole: 'ADMIN', strict: true });
    await press(stars()[2]);
    await landPut(server);
    await waitFor(() => expect(focused()).toBe(change()));
    await press(change());
    await waitFor(() => expect(focused()).toBe(stars()[2]));
    expect(server.puts).toHaveLength(1);
    await press(stars()[4]);
    await landPut(server, 1);
    await waitFor(() => expect(block().dataset.state).toBe('rated'));
    view.unmount();
  });

  it('a tag pressed while a star save is out sends nothing, then or later', async () => {
    const server = ratingServer(api, { mine: [served()] });
    await mount({ surface, userRole: 'PRO_USER' });
    await press(change());
    await press(stars()[0]);
    await press(chip('MIST'));
    await landPut(server);
    await waitFor(() => expect(block().dataset.state).toBe('rated'));
    expect(server.puts).toHaveLength(1);
  });

  it('forgets a focus handoff it skipped because the reader had moved on', async () => {
    const { server } = await savingOneStar(surface);
    act(() => q('[data-testid="map-callout-close"]').focus());
    await landPut(server);
    expect(focused()).toBe(q('[data-testid="map-callout-close"]'));
    act(() => focused().blur());
    await press(chip('MIST'));
    expect(focused()).toBe(document.body);
  });
});
