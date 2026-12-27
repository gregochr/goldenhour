import { describe, it, expect } from 'vitest';
import { ACTION, INITIAL_CONVERSATION, reduce } from '../utils/askConversation.js';
import { KIND } from '../utils/askModel.js';

/**
 * Identity of the Ask reducer: an action that changes nothing returns the very object it was given, so the
 * Ask screen is not redrawn and no effect runs again. Every action type is covered, known and unknown.
 */

const ASKED = { view: 'plan', followUp: 2 };
const answer = (over = {}) => ({
  id: 1, answerable: true, kind: KIND.OWN, summary: 's', picks: [], events: [], ...over,
});
const at = (over) => ({ ...INITIAL_CONVERSATION, question: 'q', asked: ASKED, ...over });

const NOT_BUSY = {
  empty: at({}),
  answer: at({ phase: 'answer', answer: answer() }),
  plan: at({ phase: 'answer', answer: answer(), planPick: 1 }),
  cant: at({ phase: 'cant', answer: answer({ answerable: false, kind: KIND.CANT }) }),
  error: at({ phase: 'error', error: { message: 'x' } }),
};

const sameFor = (conv, action) => expect(reduce(conv, action)).toBe(conv);

describe('reduce — actions that change nothing return the same object', () => {
  const resolving = [
    { type: ACTION.ANSWERED, answer: answer() },
    { type: ACTION.FAILED, error: { message: 'x' } },
    { type: ACTION.REFUSED, inputError: 'x' },
    { type: ACTION.THREAD_RESET, reason: 'x' },
  ];
  const cases = resolving.flatMap((action) => Object.keys(NOT_BUSY).map((name) => [action.type, name, action]));

  it.each(cases)('%s over a %s conversation', (_type, name, action) => {
    sameFor(NOT_BUSY[name], action);
  });

  it.each([
    ['no answer, in the answer phase', at({ phase: 'answer' })],
    ['an answer, out of the answer phase', at({ phase: 'busy', answer: answer() })],
    ['a cant reply', NOT_BUSY.cant],
    ['an empty conversation', NOT_BUSY.empty],
    ['a failed one', NOT_BUSY.error],
  ])('PLAN_OPENED with %s', (_name, conv) => {
    sameFor(conv, { type: ACTION.PLAN_OPENED, rank: 1, nonce: 1 });
  });

  it.each(['empty', 'answer', 'cant', 'error'])('PLAN_LEFT over a %s conversation with no plan', (name) => {
    sameFor(NOT_BUSY[name], { type: ACTION.PLAN_LEFT });
  });

  it.each(['NOT_AN_ACTION', '', 'toString', 'constructor', '__proto__', 'answered', undefined])(
    'an unknown action type %s',
    (type) => {
      sameFor(NOT_BUSY.answer, { type, rank: 1, nonce: 1, answer: answer() });
      sameFor(at({ phase: 'busy' }), { type, rank: 1, nonce: 1, answer: answer() });
    },
  );
});

describe('reduce — every known action, when it does change something, returns a new object', () => {
  const busy = at({ phase: 'busy', settled: NOT_BUSY.answer });
  const changing = {
    ASK_SENT: [NOT_BUSY.answer, { question: 'n', asked: ASKED }],
    READY_OPENED: [NOT_BUSY.answer, { question: 'n', asked: ASKED, runLabel: '06:00' }],
    ANSWERED: [busy, { answer: answer({ id: 2 }) }],
    FAILED: [busy, { error: { message: 'x' } }],
    REFUSED: [busy, { inputError: 'x' }],
    CLEARED: [NOT_BUSY.answer, {}],
    THREAD_RESET: [busy, { reason: 'x' }],
    PICK_SELECTED: [NOT_BUSY.answer, { rank: 1, nonce: 1 }],
    PLAN_OPENED: [NOT_BUSY.answer, { rank: 1, nonce: 1 }],
    PLAN_LEFT: [NOT_BUSY.plan, {}],
  };

  it('has a case for every action the module names', () => {
    expect(Object.keys(changing).sort()).toEqual(Object.keys(ACTION).sort());
  });

  it.each(Object.entries(changing))('%s, leaving the one it was given alone', (type, [conv, fields]) => {
    const before = structuredClone(conv);

    const next = reduce(conv, { type: ACTION[type], ...fields });

    expect(next).not.toBe(conv);
    expect(conv).toEqual(before);
  });

  it('PICK_SELECTED touches plan and restored only when a plan was open', () => {
    const open = reduce({ ...NOT_BUSY.plan, restored: false }, { type: ACTION.PICK_SELECTED, rank: 2, nonce: 1 });
    const closed = reduce(NOT_BUSY.answer, { type: ACTION.PICK_SELECTED, rank: 2, nonce: 1 });

    expect(open).toMatchObject({ planPick: null, restored: true });
    expect(closed).toMatchObject({ planPick: null, restored: false });
  });

  it('THREAD_RESET removes followUp altogether from a copy of the question’s context', () => {
    const next = reduce(busy, { type: ACTION.THREAD_RESET, reason: 'x' });

    expect(Object.keys(next.asked)).toEqual(['view']);
    expect(next.asked).not.toBe(busy.asked);
    expect(busy.asked.followUp).toBe(2);
  });
});
