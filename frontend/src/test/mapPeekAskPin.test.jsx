/**
 * Pins `MapPeekAsk`'s focus journal before and after its split: every focus() it makes (node and options), every
 * call it reports to its owner, and their ORDER within a commit, for the readers the app has — Pro and Admin
 * (availability `on`, both the same to this part), Lite (`locked`), an unreachable server (`down`), a spent
 * allowance (`typedDisabled`) and a refusal (`inputError`). Ask switched off mounts no part at all.
 */
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

const provider = vi.hoisted(() => ({ value: null }));
vi.mock('../context/AskContext.jsx', () => ({ useAsk: () => provider.value }));
vi.mock('../components/ask/AskConversation.jsx', () => ({
  default: ({ planActions }) => (
    <div data-testid="stub-conversation" data-plan={String(Boolean(planActions))}>
      <button type="button" data-testid="stub-pick">pick</button>
    </div>
  ),
}));

import MapPeekAsk, { MapPeekAskButton } from '../components/map/MapPeekAsk.jsx';

const card = { rank: 1, name: 'Whitby', shortWindow: 'Sat AM', eventTime: '06:12' };

/** The provider's value as the part reads it; every field it does not name here is empty. */
const EMPTY_FIELDS = ['answer', 'selectedPick', 'planPick', 'error', 'inputError', 'asked', 'removedWindow', 'mapContext'];
const ask = (over = {}) => ({
  ...Object.fromEntries(EMPTY_FIELDS.map((field) => [field, null])),
  phase: 'empty', typedDisabled: false, availability: 'on', pickCards: [], history: [],
  askTyped: vi.fn(), removeContextWindow: vi.fn(), clear: vi.fn(),
  ...over,
});
const ANSWERED = { phase: 'answer', pickCards: [card], answer: { summary: 's' } };

let journal;
let seenError;
let buttonRef;
let doorRef;
let layersRef;
let windowsRef;
let props;
let view;

/** The sheet as `MapPeekSheet` lays it: the row's buttons while not minimised, then the Ask part. */
function Harness({ mode }) {
  return (
    <div>
      <button type="button" data-testid="elsewhere">elsewhere</button>
      {mode !== 'minimised' && (
        <>
          <button ref={windowsRef} type="button" data-testid="stub-windows">w</button>
          <MapPeekAskButton mode={mode} onPress={() => {}} buttonRef={buttonRef} seenError={seenError} />
          <button ref={layersRef} type="button" data-testid="stub-layers">l</button>
        </>
      )}
      <MapPeekAsk
        mode={mode}
        buttonRef={buttonRef}
        doorRef={doorRef}
        layersRef={layersRef}
        windowsRef={props.noWindowsRef ? undefined : windowsRef}
        seenError={seenError}
        onSeenError={(value) => { journal.push(`seen:${value}`); seenError = value; }}
        onOpen={() => journal.push('onOpen')}
        onClose={() => journal.push('onClose')}
        onOpenLayers={() => journal.push('onOpenLayers')}
        planActions={props.planActions}
      />
    </div>
  );
}

const STRICT = ({ children }) => <React.StrictMode>{children}</React.StrictMode>;
const draw = (mode) => <Harness mode={mode} />;
const mount = (mode, options) => { view = render(draw(mode), options); };
const setMode = (mode) => view.rerender(draw(mode));
const byId = (id) => screen.getByTestId(id);
const press = (id) => { byId(id).focus(); journal.length = 0; fireEvent.click(byId(id)); };
const active = () => {
  const node = document.activeElement;
  return node === document.body ? 'body' : node.getAttribute('data-testid') ?? node.tagName.toLowerCase();
};
const status = () => byId('wf-map-peek-ask-status').textContent;

const realFocus = HTMLElement.prototype.focus;
beforeEach(() => {
  provider.value = ask();
  journal = [];
  seenError = null;
  [buttonRef, doorRef, layersRef, windowsRef] = Array.from({ length: 4 }, () => React.createRef());
  props = {};
  vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function focus(options) {
    const id = this.getAttribute('data-testid') ?? this.tagName.toLowerCase();
    journal.push(`focus:${id}${options?.preventScroll ? '' : '!scroll'}`);
    realFocus.call(this, options);
  });
});
afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = ''; });

describe.each([
  ['Pro or Admin, nothing asked', {}, 'ask-input', ['focus:ask-input']],
  ['Pro or Admin, answered', ANSWERED, 'wf-map-peek-btn-ask', []],
  ['Pro or Admin, busy', { phase: 'busy' }, 'wf-map-peek-btn-ask', []],
  ['Pro or Admin, allowance spent', { typedDisabled: true }, 'wf-map-peek-btn-ask', []],
  ['Lite', { availability: 'locked' }, 'wf-map-peek-ask-upsell-heading', ['focus:wf-map-peek-ask-upsell-heading']],
])('opening from the pressed button: %s', (name, over, holder, calls) => {
  it('lands where it should, with no scroll', () => {
    provider.value = ask(over);
    mount('collapsed');
    byId('wf-map-peek-btn-ask').focus();
    journal.length = 0;

    setMode('expanded');

    expect(journal).toEqual(calls);
    expect(active()).toBe(holder);
  });
});

describe('opening with focus lost', () => {
  it.each([
    ['answered', ANSWERED, 'wf-map-peek-ask'],
    ['busy', { phase: 'busy' }, 'wf-map-peek-ask'],
    ['allowance spent, nothing asked', { typedDisabled: true }, 'wf-map-peek-ask'],
    ['nothing asked', {}, 'ask-input'],
    ['Lite', { availability: 'locked' }, 'wf-map-peek-ask-upsell-heading'],
  ])('%s', (name, over, holder) => {
    provider.value = ask(over);
    mount('collapsed');
    setMode('expanded');
    expect(active()).toBe(holder);
  });

  it('a mount that is already open behaves as an opening', () => {
    mount('expanded');
    expect(journal).toEqual(['focus:ask-input']);
  });

  it('records the refusal before it moves focus', () => {
    provider.value = ask({ inputError: 'No.' });
    mount('expanded');
    expect(journal).toEqual(['seen:No.', 'focus:ask-input']);
  });

  it('under StrictMode lands the same', () => {
    mount('collapsed', { wrapper: STRICT });
    journal.length = 0;
    setMode('expanded');
    expect(journal).toEqual(['focus:ask-input']);
    expect(active()).toBe('ask-input');
  });
});

describe('closing from inside', () => {
  it.each([
    ['the ✕', {}, 'wf-map-peek-ask-x', 'collapsed', 'wf-map-peek-btn-ask'],
    ['the ✕ over an answer', ANSWERED, 'wf-map-peek-ask-x', 'minimised', 'wf-map-peek-mini-lay'],
    ['Not now', { availability: 'locked' }, 'wf-map-peek-ask-upsell-dismiss', 'collapsed', 'wf-map-peek-btn-ask'],
    ['the ✕ into the section', {}, 'wf-map-peek-ask-x', 'section', 'wf-map-peek-btn-ask'],
  ])('%s parks, reports, then hands on by destination', (name, over, control, next, holder) => {
    provider.value = ask(over);
    mount('expanded');
    press(control);
    expect(journal).toEqual(['focus:wf-map-peek-ask', 'onClose']);
    journal.length = 0;

    setMode(next);

    expect(journal).toEqual([`focus:${holder}`]);
    expect(active()).toBe(holder);
  });

  it.each([
    ['the Windows button when Ask is unreachable', false, 'stub-windows'],
    ['the Layers button with no Windows ref', true, 'stub-layers'],
  ])('hands to %s', (name, noWindowsRef, holder) => {
    props.noWindowsRef = noWindowsRef;
    mount('expanded');
    press('wf-map-peek-ask-x');
    provider.value = ask({ availability: 'down' });
    journal.length = 0;

    setMode('collapsed');

    expect(active()).toBe(holder);
    expect(journal).toEqual([`focus:${holder}`]);
  });

  it('leaves focus alone when the reader is already somewhere else', () => {
    mount('expanded');
    byId('elsewhere').focus();
    journal.length = 0;

    setMode('collapsed');

    expect(journal).toEqual([]);
    expect(active()).toBe('elsewhere');
  });
});

describe('Escape, heard by the part itself', () => {
  const escape = (node, init = {}) => act(() => {
    node.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, ...init }));
  });

  it.each([['ask-input', {}], ['stub-pick', {}]])('from %s parks focus, and the close hands it on', (id) => {
    mount('expanded');
    byId(id).focus();
    journal.length = 0;

    escape(byId(id));

    expect(journal).toEqual(['focus:wf-map-peek-ask']);
    setMode('collapsed');
    expect(active()).toBe('wf-map-peek-btn-ask');
  });

  it.each([
    ['while composing', { isComposing: true }],
    ['another key', { key: 'Enter' }],
  ])('does nothing %s', (name, init) => {
    mount('expanded');
    journal.length = 0;
    escape(byId('ask-input'), init);
    expect(journal).toEqual([]);
  });

  it('does nothing under a dialog over the map', () => {
    mount('expanded');
    const dialog = document.body.appendChild(document.createElement('div'));
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    journal.length = 0;
    escape(byId('ask-input'));
    expect(journal).toEqual([]);
  });

  it('does nothing while the section is closed', () => {
    provider.value = ask(ANSWERED);
    mount('minimised');
    journal.length = 0;
    escape(byId('wf-map-peek-mini'));
    expect(journal).toEqual([]);
  });

  it('is heard by one native listener for the life of the part, removed on unmount', () => {
    const add = vi.spyOn(HTMLElement.prototype, 'addEventListener');
    const remove = vi.spyOn(HTMLElement.prototype, 'removeEventListener');
    const mine = (spy) => spy.mock.contexts.filter((node, i) => spy.mock.calls[i][0] === 'keydown'
      && node.className === 'wf-map-peek-ask').length;
    mount('collapsed');
    setMode('expanded');
    setMode('minimised');
    setMode('expanded');
    expect(mine(add)).toBe(1);
    expect(mine(remove)).toBe(0);
    view.unmount();
    expect(mine(remove)).toBe(1);
  });
});

describe('the box goes while it holds focus', () => {
  it.each([
    ['the field', {}, 'ask-input', 'collapsed', 'wf-map-peek-btn-ask'],
    ['a pick chip', ANSWERED, 'stub-pick', 'minimised', 'wf-map-peek-mini-lay'],
    ['the field, into a section', {}, 'ask-input', 'section', 'wf-map-peek-btn-ask'],
    ['the upsell heading', { availability: 'locked' }, 'wf-map-peek-ask-upsell-heading', 'collapsed', 'wf-map-peek-btn-ask'],
  ])('%s: focus is handed on, once', (name, over, id, next, holder) => {
    provider.value = ask(over);
    mount('expanded');
    byId(id).focus();
    journal.length = 0;

    setMode(next);

    expect(journal).toEqual([`focus:${holder}`]);
    expect(active()).toBe(holder);
    journal.length = 0;
    setMode(next);
    expect(journal).toEqual([]);
    // The report is spent: with focus lost for another reason, a later render does not pull it back.
    document.activeElement.blur();
    setMode(next);
    expect(journal).toEqual([]);
    expect(active()).toBe('body');
  });

  it('under StrictMode too', () => {
    mount('collapsed', { wrapper: STRICT });
    setMode('expanded');
    journal.length = 0;
    setMode('collapsed');
    expect(journal).toEqual(['focus:wf-map-peek-btn-ask']);
  });

  it.each([
    ['section', 'stub-layers'],
    ['collapsed', 'wf-map-peek-btn-ask'],
  ])('the door going holding focus hands on (into %s)', (next, holder) => {
    provider.value = ask(ANSWERED);
    mount('minimised');
    byId('wf-map-peek-mini-lay').focus();
    journal.length = 0;

    setMode(next);

    expect(journal).toEqual([`focus:${holder}`]);
  });

  it('a press on the door takes focus first, then asks for Layers', () => {
    provider.value = ask(ANSWERED);
    mount('minimised');
    journal.length = 0;
    fireEvent.click(byId('wf-map-peek-mini-lay'));
    expect(journal).toEqual(['focus:wf-map-peek-mini-lay', 'onOpenLayers']);
  });

  it('a door that did not hold focus reports nothing', () => {
    provider.value = ask(ANSWERED);
    mount('minimised');
    journal.length = 0;
    setMode('section');
    expect(journal).toEqual([]);
  });

  it('a deliberate focus made in the same commit is not undone', () => {
    mount('expanded');
    byId('ask-input').focus();
    function Grabber() {
      React.useEffect(() => { byId('elsewhere').focus(); }, []);
      return null;
    }
    journal.length = 0;
    view.rerender(<><Harness mode="collapsed" /><Grabber /></>);
    expect(active()).toBe('elsewhere');
  });
});

describe('announcements, identity and what is passed on', () => {
  it('keeps the part, the status region and the field through every state, and says only an unseen refusal', () => {
    provider.value = ask(ANSWERED);
    mount('collapsed');
    const part = byId('wf-map-peek-ask');
    const region = byId('wf-map-peek-ask-status');
    const said = [];
    ['expanded', 'minimised', 'section', 'collapsed', 'expanded'].forEach((mode) => {
      setMode(mode);
      expect(byId('wf-map-peek-ask')).toBe(part);
      expect(byId('wf-map-peek-ask-status')).toBe(region);
      said.push(status());
    });
    expect(said).toEqual(['', '', '', '', '']);
    const field = byId('ask-input');
    provider.value = ask({ phase: 'busy', inputError: 'No.' });
    setMode('expanded');
    expect(byId('ask-input')).toBe(field);
    expect(status()).toBe('');
    expect(part).toHaveAttribute('data-mode', 'expanded');
  });

  it('records, forgets and re-records the refusal', () => {
    provider.value = ask({ inputError: 'No.' });
    mount('expanded');
    journal.length = 0;
    setMode('collapsed');
    expect(status()).toBe('');
    provider.value = ask({ inputError: null });
    setMode('collapsed');
    expect(journal.filter((line) => line.startsWith('seen'))).toEqual(['seen:null']);
    provider.value = ask({ inputError: 'No.' });
    setMode('collapsed');
    expect(status()).toBe('No.');
  });

  it('hands the Plan doors to the conversation', () => {
    props.planActions = { showOnMap: () => {}, setPostcode: null };
    mount('expanded');
    expect(byId('stub-conversation')).toHaveAttribute('data-plan', 'true');
  });
});
