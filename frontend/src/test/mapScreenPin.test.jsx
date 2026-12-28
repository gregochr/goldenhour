/**
 * Pins `MapScreen` before and after its split: focus on open (in the layout phase), the Escape and arrow rules, the
 * scrim, the header's words, the DOM order and node reuse across the phone/wide crossing, and what the view's context
 * publishes and when. `mapScreenReview1/2` and `mapViewSmallPieces` hold the rest.
 */
import React, { useEffect, useLayoutEffect } from 'react';
import {
  describe, it, expect, vi, afterEach,
} from 'vitest';
import {
  act, cleanup, fireEvent, render, screen,
} from '@testing-library/react';
import MapScreen from '../components/MapScreen.jsx';
import { useMapScreen } from '../context/MapScreenContext.jsx';
import { markEscapeAnswered } from '../utils/mapEscape.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.documentElement.style.overflow = '';
  document.body.innerHTML = '';
});

const byId = (id) => screen.getByTestId(id);
const STRICT = ({ children }) => <React.StrictMode>{children}</React.StrictMode>;

/** The pane's stand-in: records every context value and publishes a stepper, an Escape ladder and a header. */
function Pane({
  seen, step = undefined, ladder = undefined, info = null,
}) {
  const ctx = useMapScreen();
  seen?.push(ctx);
  const { publishStep, publishEscape, publishHeader } = ctx;
  useEffect(() => { if (step) publishStep(step); }, [publishStep, step]);
  useEffect(() => { if (ladder) publishEscape(ladder); }, [publishEscape, ladder]);
  useEffect(() => { if (info) publishHeader(info); }, [publishHeader, info]);
  return (
    <div className="wf-map-tab">
      <button type="button" data-testid="in-pane">pane</button>
    </div>
  );
}

function base() {
  return {
    open: true,
    onClose: vi.fn(),
    onScrimPress: vi.fn(),
    onRoute: vi.fn(),
    titleRef: React.createRef(),
  };
}

/** Records what had focus when a later sibling's layout effect ran: the title only if the view focused in layout. */
function LayoutProbe({ into }) {
  useLayoutEffect(() => { into.push(document.activeElement?.getAttribute('data-testid') ?? 'body'); });
  return null;
}

describe('focus on open', () => {
  it('is on the title before the commit ends, with no scroll, on a mount that is open', () => {
    const at = [];
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    render(<><MapScreen {...base()} /><LayoutProbe into={at} /></>);
    expect(at).toEqual(['map-screen-title']);
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
  });

  it('is taken once per opening, not on later renders, and left alone by closing', () => {
    const props = base();
    const { rerender } = render(<MapScreen {...props} open={false} />);
    expect(document.activeElement).toBe(document.body);
    rerender(<MapScreen {...props} />);
    expect(document.activeElement).toBe(byId('map-screen-title'));
    byId('map-screen-close').focus();
    rerender(<MapScreen {...props} note="later" />);
    expect(document.activeElement).toBe(byId('map-screen-close'));
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    rerender(<MapScreen {...props} open={false} />);
    expect(focus).not.toHaveBeenCalled();
    rerender(<MapScreen {...props} />);
    expect(document.activeElement).toBe(byId('map-screen-title'));
  });

  it('holds under StrictMode', () => {
    render(<MapScreen {...base()} />, { wrapper: STRICT });
    expect(document.activeElement).toBe(byId('map-screen-title'));
    expect(document.documentElement.style.overflow).toBe('hidden');
  });
});

function dialogOnTop() {
  const dialog = document.body.appendChild(document.createElement('div'));
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
}

const keyOn = (node, key, init = {}) => {
  const event = new KeyboardEvent('keydown', {
    key, bubbles: true, cancelable: true, ...init,
  });
  act(() => { node.dispatchEvent(event); });
  return event;
};

describe.each(['map-screen-title', 'map-screen-close', 'in-pane'])('Escape from %s', (from) => {
  const mount = (ladder) => {
    const props = base();
    render(<MapScreen {...props}><Pane ladder={ladder} /></MapScreen>);
    return props;
  };

  it('runs the ladder once; with nothing inside it closes and is spent', () => {
    const ladder = vi.fn(() => false);
    const { onClose } = mount(ladder);
    const event = keyOn(byId(from), 'Escape');
    expect(ladder).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('closes only the inner layer when the ladder answers, leaving the key unspent', () => {
    const ladder = vi.fn(() => true);
    const { onClose } = mount(ladder);
    const event = keyOn(byId(from), 'Escape');
    expect(onClose).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('stands down under a dialog, a prevented press and an answered one', () => {
    const ladder = vi.fn(() => false);
    const { onClose } = mount(ladder);
    const answered = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    markEscapeAnswered(answered);
    act(() => { byId(from).dispatchEvent(answered); });
    const prevented = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    prevented.preventDefault();
    act(() => { byId(from).dispatchEvent(prevented); });
    dialogOnTop();
    keyOn(byId(from), 'Escape');
    expect(ladder).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('Escape with no ladder', () => {
  it('closes from the title', () => {
    const props = base();
    render(<MapScreen {...props} />);
    keyOn(byId('map-screen-title'), 'Escape');
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('calls the newest onClose from the document', () => {
    const props = base();
    const later = vi.fn();
    const { rerender } = render(<MapScreen {...props} />);
    rerender(<MapScreen {...props} onClose={later} />);
    keyOn(document.body, 'Escape');
    keyOn(document.documentElement, 'Escape');
    expect(later).toHaveBeenCalledTimes(2);
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it('keeps one document listener across idle renders and drops it on unmount', () => {
    const add = vi.spyOn(document, 'addEventListener');
    const remove = vi.spyOn(document, 'removeEventListener');
    const count = (spy) => spy.mock.calls.filter(([type]) => type === 'keydown').length;
    const props = base();
    const { rerender, unmount } = render(<MapScreen {...props} />);
    rerender(<MapScreen {...props} onClose={vi.fn()} note="n" />);
    expect([count(add), count(remove)]).toEqual([1, 0]);
    unmount();
    expect([count(add), count(remove)]).toEqual([1, 1]);
  });
});

describe('the arrow keys', () => {
  const EXTRA = (
    <>
      <textarea data-testid="area" />
      <select data-testid="pick"><option>a</option></select>
      <div role="combobox" aria-expanded="false" aria-controls="x" tabIndex={0} data-testid="combo" />
      <div contentEditable suppressContentEditableWarning data-testid="editable">e</div>
    </>
  );

  it.each(['area', 'pick', 'combo', 'editable'])('are left to %s', (id) => {
    const step = vi.fn();
    render(<MapScreen {...base()} find={EXTRA}><Pane step={step} /></MapScreen>);
    expect(keyOn(byId(id), 'ArrowLeft').defaultPrevented).toBe(false);
    expect(step).not.toHaveBeenCalled();
  });

  it('are not heard from the pane, and step under a dialog', () => {
    const step = vi.fn();
    render(<MapScreen {...base()}><Pane step={step} /></MapScreen>);
    keyOn(byId('in-pane'), 'ArrowLeft');
    expect(step).not.toHaveBeenCalled();
    dialogOnTop();
    keyOn(byId('map-screen-title'), 'ArrowRight');
    expect(step.mock.calls).toEqual([[1]]);
  });

  it('leave a press somebody else prevented, and use the newest stepper', () => {
    const first = vi.fn();
    const second = vi.fn();
    const props = base();
    const { rerender } = render(<MapScreen {...props}><Pane step={first} /></MapScreen>);
    rerender(<MapScreen {...props}><Pane step={second} /></MapScreen>);
    const prevented = new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true });
    prevented.preventDefault();
    act(() => { byId('map-screen-title').dispatchEvent(prevented); });
    keyOn(byId('map-screen-title'), 'ArrowLeft');
    expect(first).not.toHaveBeenCalled();
    expect(second.mock.calls).toEqual([[-1]]);
  });
});

describe('the scrim', () => {
  const mount = () => {
    const props = base();
    render(<MapScreen {...props} />);
    return { ...props, scrim: byId('map-screen-scrim') };
  };

  it('is pointer only, and a press that starts and ends on it counts once', () => {
    const { scrim, onScrimPress, onClose } = mount();
    expect(scrim).toHaveAttribute('aria-hidden', 'true');
    fireEvent.pointerDown(scrim);
    fireEvent.click(scrim);
    fireEvent.click(scrim);
    expect(onScrimPress).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('ignores a click that did not start on it, and forgets a drag that left it', () => {
    const { scrim, onScrimPress } = mount();
    fireEvent.click(scrim);
    fireEvent.pointerDown(scrim);
    fireEvent.pointerDown(byId('map-screen-title'));
    fireEvent.click(scrim);
    expect(onScrimPress).not.toHaveBeenCalled();
  });
});

const BEST = {
  figure: '4★', text: 'Whitby', within: '45 min', spoken: 'Best Whitby', withheld: false,
};

describe('the header\'s words', () => {
  const head = (info) => {
    render(<MapScreen {...base()}><Pane info={info} /></MapScreen>);
    return { title: byId('map-screen-title'), facts: byId('map-screen-facts') };
  };

  it('names the date after the title, and the facts in order with spoken separators', () => {
    const { title, facts } = head({
      title: 'Tomorrow sunrise', titleDate: 'Sat 27', verdictLabel: 'Worth it', best: BEST, confidence: 'High',
    });
    expect(title.innerHTML).toBe('Tomorrow sunrise<span class="sr-only">,</span> '
      + '<span class="wf-dn-date" data-testid="map-screen-title-date">Sat 27</span>');
    expect(title.className).toBe('wf-map-screen-title ');
    expect(title).toHaveAttribute('tabindex', '-1');
    expect(Array.from(facts.children, (c) => [c.getAttribute('data-testid'), c.getAttribute('class'), c.textContent]))
      .toEqual([
        ['map-screen-verdict', null, 'Worth it, '],
        ['map-screen-best', 'wf-map-screen-best', 'best 4★ Whitby within 45 minBest Whitby, '],
        ['map-screen-confidence', null, 'high confidence'],
      ]);
    expect(screen.getByRole('region', { name: title.textContent })).toBe(byId('map-screen'));
  });

  it('draws a withheld best without its reach', () => {
    const { facts } = head({ best: { ...BEST, text: 'no clear pick', withheld: true } });
    expect(facts.firstChild).toHaveClass('wf-map-screen-best', 'wf-map-screen-best-withheld');
    expect(facts.firstChild.textContent).toBe('best: no clear pickBest Whitby');
  });

  it('falls back to "Map" and draws nothing for missing fields', () => {
    const { title, facts } = head({
      title: '', titleDate: '', verdictLabel: '', best: { text: '' }, confidence: '',
    });
    expect(title.textContent).toBe('Map');
    expect(facts).toBeEmptyDOMElement();
  });

  it('keeps the title, facts and window-slot nodes as the pane republishes', () => {
    const props = base();
    const { rerender } = render(<MapScreen {...props}><Pane info={{ title: 'A' }} /></MapScreen>);
    const nodes = () => [byId('map-screen-title'), byId('map-screen-facts'), byId('map-screen-window-slot')];
    const before = nodes();
    rerender(<MapScreen {...props}><Pane info={{ title: 'B', verdictLabel: 'x' }} /></MapScreen>);
    nodes().forEach((node, i) => expect(node).toBe(before[i]));
  });

  it('focuses the title before dismissing the note', () => {
    const order = [];
    const props = base();
    render(<MapScreen {...props} note="n" onDismissNote={() => order.push(document.activeElement)} />);
    byId('map-screen-close').focus();
    fireEvent.click(screen.getByRole('button', { name: /^Dismiss/ }));
    expect(order).toEqual([byId('map-screen-title')]);
  });
});

const TOOLS = {
  find: <button type="button" data-testid="t-find">Find</button>,
  origin: <button type="button" data-testid="t-origin">o</button>,
  originFact: <button type="button" data-testid="t-fact">from</button>,
  ask: <button type="button" data-testid="t-ask">ask</button>,
};
const order = () => Array.from(
  byId('map-screen-header').querySelectorAll('[data-testid]'),
  (n) => n.getAttribute('data-testid'),
);
const TITLE_BLOCK = ['map-screen-title', 'map-screen-facts'];
const PHONE = [...TITLE_BLOCK, 'map-screen-actions', 't-find', 'map-screen-close', 'map-screen-window-slot'];
const WIDE = [...TITLE_BLOCK, 'map-screen-window-slot', 't-find', 't-origin', 't-ask', 'map-screen-close'];

describe('the two headers (phone at 390; tablet and desktop at 800 and 1280)', () => {
  it.each([[true, PHONE], [false, WIDE]])('phone=%s: the DOM follows the tab order', (phone, expected) => {
    render(<MapScreen {...base()} {...TOOLS} phone={phone} />);
    expect(order()).toEqual(expected);
  });

  it.each([true, false])('crossing from phone=%s keeps the title and the window slot, the same nodes', (from) => {
    const seen = [];
    const props = { ...base(), ...TOOLS };
    const draw = (phone) => <MapScreen {...props} phone={phone}><Pane seen={seen} /></MapScreen>;
    const { rerender } = render(draw(from));
    const children = () => Array.from(byId('map-screen-header').children);
    const [title] = children();
    const context = seen.at(-1);
    expect(context.windowSlot).toBe(byId('map-screen-window-slot'));
    byId('t-find').focus();

    rerender(draw(!from));

    expect(children()).toHaveLength(3);
    expect(children()[0]).toBe(title);
    // Keyed (foldable-layout-plan.md §6): the slot is the same node, so the window control portalled into it stays.
    expect(seen.at(-1).windowSlot).toBe(byId('map-screen-window-slot'));
    expect(seen.at(-1).windowSlot).toBe(context.windowSlot);
    expect(document.activeElement).toBe(document.body);
    ['publishEscape', 'publishStep', 'publishHeader', 'publishRoute', 'focusTitle']
      .forEach((key) => expect(seen.at(-1)[key]).toBe(context[key]));
  });
});

describe('what the context publishes', () => {
  it('publishes no slot on the first render, then the node', () => {
    const seen = [];
    render(<MapScreen {...base()}><Pane seen={seen} /></MapScreen>);
    expect(seen[0].windowSlot).toBeNull();
    expect(seen.at(-1).windowSlot).toBe(byId('map-screen-window-slot'));
    expect(Object.keys(seen[0])).toEqual([
      'windowSlot', 'publishHeader', 'publishRoute', 'publishEscape', 'publishStep', 'focusTitle', 'open',
      'originSlot', 'askOvertaken', 'askOvertakenAnswer', 'overtakeAsk',
    ]);
  });

  it('keeps one value across idle renders and changes it for each published prop', () => {
    const seen = [];
    const props = { ...base(), overtakeAsk: vi.fn() };
    const draw = (over) => <MapScreen {...props} {...over}><Pane seen={seen} /></MapScreen>;
    const { rerender } = render(draw({}));
    const first = seen.at(-1);
    rerender(draw({ onClose: vi.fn(), onScrimPress: vi.fn(), note: 'n', right: 10, find: <i /> }));
    expect(seen.at(-1)).toBe(first);
    const changes = [
      ['open', false, 'open'],
      ['onRoute', vi.fn(), 'publishRoute'],
      ['askOvertaken', 3, 'askOvertaken'],
      ['askOvertakenAnswer', 4, 'askOvertakenAnswer'],
      ['overtakeAsk', vi.fn(), 'overtakeAsk'],
    ];
    const over = {};
    changes.forEach(([prop, value, key]) => {
      const previous = seen.at(-1);
      over[prop] = value;
      rerender(draw({ ...over }));
      expect(seen.at(-1)).not.toBe(previous);
      expect(seen.at(-1)[key]).toBe(value);
    });
  });

  it('defaults the Ask fields', () => {
    const seen = [];
    render(<MapScreen {...base()}><Pane seen={seen} /></MapScreen>);
    expect(seen[0]).toMatchObject({
      askOvertaken: null, askOvertakenAnswer: null, overtakeAsk: undefined, originSlot: null, open: true,
    });
  });

  it('keeps the phone origin slot while its nodes are the same ones', () => {
    const seen = [];
    const props = { ...base(), ...TOOLS, phone: true };
    const draw = (over) => <MapScreen {...props} {...over}><Pane seen={seen} /></MapScreen>;
    const { rerender } = render(draw({}));
    const slot = seen.at(-1).originSlot;
    expect(slot).not.toBeNull();
    rerender(draw({ note: 'n' }));
    expect(seen.at(-1).originSlot).toBe(slot);
    rerender(draw({ originFact: <b>new</b> }));
    expect(seen.at(-1).originSlot).not.toBe(slot);
  });

  it('gives focusTitle, which focuses the title with no scroll', () => {
    const seen = [];
    render(<MapScreen {...base()}><Pane seen={seen} /></MapScreen>);
    byId('in-pane').focus();
    const focus = vi.spyOn(byId('map-screen-title'), 'focus');
    act(() => { seen.at(-1).focusTitle(); });
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
    expect(document.activeElement).toBe(byId('map-screen-title'));
  });

  it('draws the pane in the body under StrictMode, with its publishers heard', () => {
    const step = vi.fn();
    render(<MapScreen {...base()}><Pane step={step} info={{ title: 'S' }} /></MapScreen>, { wrapper: STRICT });
    keyOn(byId('map-screen-title'), 'ArrowRight');
    expect(step.mock.calls).toEqual([[1]]);
    expect(byId('map-screen-title')).toHaveTextContent('S');
  });
});
