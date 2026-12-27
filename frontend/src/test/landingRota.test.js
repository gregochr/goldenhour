import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readLanding } from './landingCss.js';

/**
 * The home page's story rotator (landing/home.js, the first block): run against the real index.html markup with fake
 * timers. jsdom has no layout, so the fixed frame is pinned from home.css.
 */
const page = readLanding('index.html');
const script = readLanding('home.js');
const css = readLanding('home.css');

let reduced;
let onScreen;
let visibility;

function markup() {
  document.body.innerHTML = new DOMParser().parseFromString(page, 'text/html').querySelector('#field').outerHTML;
}

function start() {
  markup();
  window.eval(script);
  onScreen(true);
}

const rota = () => document.querySelector('.rota');
const slides = () => [...document.querySelectorAll('.slide')];
const shown = () => slides().findIndex((s) => s.classList.contains('is-current'));
const play = () => document.querySelector('.rota-play');
const picks = () => [...document.querySelectorAll('.rota-controls .dots button')];
const wait = (ms) => vi.advanceTimersByTime(ms);
const fire = (el, type, init) => el.dispatchEvent(new (type.startsWith('focus') ? FocusEvent : MouseEvent)(type, init));

beforeEach(() => {
  vi.useFakeTimers();
  reduced = false;
  visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  // Only the reduced-motion query is ever true here, so the phone-only block stays out.
  vi.stubGlobal('matchMedia', (q) => ({
    get matches() { return reduced && q.includes('reduced-motion'); },
    addEventListener() {},
  }));
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback) { onScreen = (isIntersecting) => callback([{ isIntersecting }]); }
    observe() {}
    disconnect() {}
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('landing story rotator', () => {
  it('changes every 8 seconds and wraps back to the first story', () => {
    start();
    expect(shown()).toBe(0);
    wait(7999);
    expect(shown()).toBe(0);
    wait(1);
    expect(shown()).toBe(1);
    wait(8000);
    expect(shown()).toBe(0);
  });

  it('makes only the current slide interactive and announces no change', () => {
    start();
    expect(slides().map((s) => s.hasAttribute('inert'))).toEqual([false, true]);
    wait(8000);
    expect(slides().map((s) => s.hasAttribute('inert'))).toEqual([true, false]);
    expect(rota().querySelector('[aria-live]')).toBeNull();
    expect(rota().hasAttribute('aria-live')).toBe(false);
  });

  it('stops at Pause and starts again at Play, even with focus and pointer on the button', () => {
    start();
    play().click();
    expect(play().textContent).toBe('Play');
    wait(30000);
    expect(shown()).toBe(0);
    fire(rota(), 'mouseenter');
    fire(play(), 'focusin', { bubbles: true });
    play().click();
    expect(play().textContent).toBe('Pause');
    wait(8000);
    expect(shown()).toBe(1);
  });

  it('shows a picked story and stops rotating', () => {
    start();
    expect(picks().map((b) => b.getAttribute('aria-label'))).toEqual([
      'Show story 1 of 2: It got me out of bed anyway.',
      "Show story 2 of 2: Hadrian's Wall",
    ]);
    picks()[1].click();
    expect(shown()).toBe(1);
    expect(picks()[1].getAttribute('aria-current')).toBe('true');
    expect(play().textContent).toBe('Play');
    wait(30000);
    expect(shown()).toBe(1);
  });

  it.each([
    ['hovered', () => fire(rota(), 'mouseenter'), () => fire(rota(), 'mouseleave')],
    ['focused', () => fire(picks()[0], 'focusin', { bubbles: true }), () => fire(picks()[0], 'focusout', { bubbles: true })],
    ['off screen', () => onScreen(false), () => onScreen(true)],
    [
      'in a hidden tab',
      () => { visibility = 'hidden'; document.dispatchEvent(new Event('visibilitychange')); },
      () => { visibility = 'visible'; document.dispatchEvent(new Event('visibilitychange')); },
    ],
  ])('holds while %s, then waits a full interval', (_name, hold, release) => {
    start();
    wait(5000);
    hold();
    wait(30000);
    expect(shown()).toBe(0);
    release();
    wait(7999);
    expect(shown()).toBe(0);
    wait(1);
    expect(shown()).toBe(1);
  });

  it('keeps holding while focus moves between its own controls', () => {
    start();
    fire(picks()[0], 'focusin', { bubbles: true });
    fire(picks()[0], 'focusout', { bubbles: true, relatedTarget: picks()[1] });
    wait(30000);
    expect(shown()).toBe(0);
  });

  it('never changes by itself under reduced motion, hides Pause, and still lets a story be picked', () => {
    reduced = true;
    start();
    expect(play().hidden).toBe(true);
    wait(60000);
    expect(shown()).toBe(0);
    picks()[1].click();
    expect(shown()).toBe(1);
    expect(css).toContain('@media(prefers-reduced-motion:reduce){.rota.is-live .slide{transition:none}}');
  });

  it('takes a third story from one more block of HTML', () => {
    markup();
    document.querySelector('.slides').insertAdjacentHTML('beforeend', '<article class="slide"><h3>Third</h3></article>');
    window.eval(script);
    onScreen(true);
    expect(picks()).toHaveLength(3);
    wait(16000);
    expect(shown()).toBe(2);
  });

  it('without the script shows every story, readable and linked, with no controls', () => {
    markup();
    expect(slides()).toHaveLength(2);
    slides().forEach((s) => {
      expect(s.hasAttribute('inert')).toBe(false);
      expect(s.hasAttribute('hidden')).toBe(false);
      expect(s.querySelector('a').getAttribute('href')).toMatch(/^field\.html#/);
    });
    expect(document.querySelector('#field button')).toBeNull();
    // Only the script's class hides a slide or stacks them in one cell.
    const hiding = css.split('\n').filter((l) => /^\.(rota|slide)/.test(l) && /visibility:hidden|opacity:0|display:none|grid-area/.test(l) && !l.startsWith('.rota-play'));
    expect(hiding.length).toBeGreaterThan(0);
    expect(hiding.filter((l) => !l.startsWith('.rota.is-live'))).toEqual([]);
  });

  it('frames every photo at one fixed ratio, so the height does not follow the picture', () => {
    expect(css).toMatch(/\.slide-photo\{aspect-ratio:4\/3;/);
    expect(css).toMatch(/\.slide-photo img\{[^}]*object-fit:cover/);
    expect(css).toContain('.rota.is-live .slide{grid-area:1/1;');
  });
});
