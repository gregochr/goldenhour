/** The edges of the helpers behind the Operations fixes: the Scheduler's kept refusals and the focus handoff. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import {
  beginSchedulerWrite, forgetSchedulerRefusals, keepSchedulerRefusal, markSchedulerRefusalsSaid,
  schedulerRefusals, subscribeSchedulerRefusals,
} from '../utils/schedulerRefusals.js';
import useLateRefusalToast from '../hooks/useLateRefusalToast.js';
import focusHandoff from '../utils/focusHandoff.js';

beforeEach(() => forgetSchedulerRefusals());

const refuse = (key, words = 'no') => keepSchedulerRefusal(beginSchedulerWrite(key), words);
const keys = () => schedulerRefusals().map((one) => one.key);

describe('the Scheduler\'s kept refusals', () => {
  it.each([
    ['the last sign-out', () => forgetSchedulerRefusals()],
    ['a newer try of the job', () => beginSchedulerWrite('tide')],
  ])('drops one sent before %s', (_, between) => {
    const token = beginSchedulerWrite('tide');
    between();
    keepSchedulerRefusal(token, 'no');
    expect(keys()).toEqual([]);
  });

  it('keeps one job\'s refusal when another is tried', () => {
    refuse('tide');
    beginSchedulerWrite('night');
    expect(keys()).toEqual(['tide']);
  });

  it('says nothing has changed when marking those already told', () => {
    refuse('tide');
    markSchedulerRefusalsSaid();
    const listener = vi.fn();
    const stop = subscribeSchedulerRefusals(listener);
    markSchedulerRefusalsSaid();
    stop();
    expect(listener).not.toHaveBeenCalled();
  });

  it.each([
    ['with no panel open says every one, together', null, ['Tide no. Night no.']],
    ['with a panel open says the other jobs\'', 'tide', ['Night no.']],
    ['with the panel of a schedule save\'s job open leaves it to the panel', 'night', ['Tide no.']],
  ])('%s, and marks all told', (_, selectedKey, said) => {
    refuse('tide', 'Tide no.');
    refuse('save:night', 'Night no.');
    const say = vi.fn();
    renderHook(() => useLateRefusalToast(schedulerRefusals(), selectedKey, say));
    expect(say.mock.calls.map(([words]) => words)).toEqual(said);
    expect(schedulerRefusals().every((one) => one.said)).toBe(true);
  });

  it('says nothing when the only one is the open panel\'s', () => {
    refuse('tide');
    const say = vi.fn();
    renderHook(() => useLateRefusalToast(schedulerRefusals(), 'tide', say));
    expect(say).not.toHaveBeenCalled();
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
