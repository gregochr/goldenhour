/** The edges of the helpers behind the Operations fixes: the Scheduler's kept refusals and the focus handoff. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import {
  dropSchedulerRefusal, forgetSchedulerRefusals, keepSchedulerRefusal, markSchedulerRefusalsSaid,
  schedulerRefusalSession, schedulerRefusals, subscribeSchedulerRefusals,
} from '../utils/schedulerRefusals.js';
import useLateRefusalToast from '../hooks/useLateRefusalToast.js';
import focusHandoff from '../utils/focusHandoff.js';

beforeEach(() => forgetSchedulerRefusals());

describe('the Scheduler\'s kept refusals', () => {
  it('drops one sent before the last sign-out', () => {
    const sentIn = schedulerRefusalSession();
    forgetSchedulerRefusals();
    keepSchedulerRefusal('tide', 'no', sentIn);
    expect(schedulerRefusals()).toEqual({});
  });

  it.each([
    ['dropping one that is not there', () => dropSchedulerRefusal('other')],
    ['marking when all are told', () => markSchedulerRefusalsSaid()],
  ])('says nothing has changed after %s', (_, act) => {
    keepSchedulerRefusal('tide', 'no', schedulerRefusalSession());
    markSchedulerRefusalsSaid();
    const listener = vi.fn();
    const stop = subscribeSchedulerRefusals(listener);
    act();
    stop();
    expect(listener).not.toHaveBeenCalled();
  });

  it.each([
    ['is put in the toast with no panel open', null, 1],
    ['is left to the panel when one is open', 'tide', 0],
  ])('a fresh one %s, and is marked told', (_, selectedKey, times) => {
    keepSchedulerRefusal('tide', 'no', schedulerRefusalSession());
    const say = vi.fn();
    renderHook(() => useLateRefusalToast(schedulerRefusals(), selectedKey, say));
    expect(say).toHaveBeenCalledTimes(times);
    expect(schedulerRefusals().tide.said).toBe(true);
  });
});

describe('the focus handoff', () => {
  let box;
  let inside;
  let target;

  beforeEach(() => {
    document.body.innerHTML = '<div id="box"><button id="in">in</button></div><button id="to">to</button><input id="else">';
    box = document.getElementById('box');
    inside = document.getElementById('in');
    target = document.getElementById('to');
  });

  afterEach(() => { document.body.innerHTML = ''; });

  const run = async ({ focused = inside, remove = true, between = () => {}, find = () => target }) => {
    const cleanUp = focusHandoff(() => find)(box);
    focused?.focus();
    cleanUp();
    if (remove) box.remove();
    between();
    await Promise.resolve();
  };

  it('does nothing without a node', () => {
    expect(focusHandoff(() => () => null)(null)).toBeUndefined();
  });

  it('hands focus on when the node goes with it', async () => {
    await run({});
    expect(document.activeElement).toBe(target);
  });

  it.each([
    ['focus was elsewhere', () => ({ focused: document.getElementById('else') })],
    ['the node stays', () => ({ remove: false })],
    ['something else took focus', () => ({ between: () => document.getElementById('else').focus() })],
    ['there is nowhere to send it', () => ({ find: () => undefined })],
  ])('leaves focus alone when %s', async (_, options) => {
    await run(options());
    expect(document.activeElement).not.toBe(target);
  });
});
