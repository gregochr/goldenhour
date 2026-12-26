/** `utils/focusAtTop.js`: brings a node to the top of its card's scrollers, and nothing outside the card. */
import {
  afterEach, describe, expect, it,
} from 'vitest';
import { focusAtTop } from '../utils/focusAtTop.js';

const at = (node, top) => { node.getBoundingClientRect = () => ({ top }); };

afterEach(() => { document.body.innerHTML = ''; });

describe('focusAtTop', () => {
  it('scrolls each box inside the card by the node\'s distance from its top, never the card or the page', () => {
    document.body.innerHTML = '<div id="page"><div class="wf-psheet"><div id="body"><h3 tabindex="-1">t</h3></div></div></div>';
    const [page, card, body, title] = ['#page', '.wf-psheet', '#body', 'h3'].map((q) => document.querySelector(q));
    at(title, 300);
    at(body, 100);
    body.scrollTop = 5;
    focusAtTop(title);
    expect(body.scrollTop).toBe(205);
    expect(card.scrollTop).toBe(0);
    expect(page.scrollTop).toBe(0);
    expect(document.activeElement).toBe(title);
  });

  it('only focuses a node outside any card, and does nothing without one', () => {
    document.body.innerHTML = '<div id="page"><button>b</button></div>';
    const button = document.querySelector('button');
    const page = document.querySelector('#page');
    at(button, 300);
    at(page, 100);
    focusAtTop(button);
    expect(page.scrollTop).toBe(0);
    expect(document.activeElement).toBe(button);
    expect(() => focusAtTop(null)).not.toThrow();
  });
});
