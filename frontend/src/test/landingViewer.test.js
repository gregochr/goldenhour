import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Which file `landing/viewer.js` enlarges: the link's own, or its light twin on a light system. */
const SCRIPT = readFileSync(resolve(process.cwd(), '../landing/viewer.js'), 'utf8');
const LIGHT = '(prefers-color-scheme: light)';
let light = false;

const enlarged = (id) => {
  document.querySelector(`#${id} img`).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  return document.querySelector('dialog.viewer img').getAttribute('src');
};

describe('landing/viewer.js', () => {
  beforeAll(() => {
    // jsdom has neither a dialog that opens nor matchMedia; a test stand-in for each.
    vi.stubGlobal('HTMLDialogElement', window.HTMLDialogElement ?? function HTMLDialogElement() {});
    window.HTMLDialogElement.prototype.showModal = function showModal() {};
    window.matchMedia = (query) => ({ matches: light && query === LIGHT });
    document.body.innerHTML = `
      <a class="zoom" id="twin" href="shot.webp"><picture>
        <source media="${LIGHT}" srcset="shot-light.webp"><img src="shot.webp" alt="One"></picture></a>
      <a class="zoom" id="plain" href="plain.webp"><img src="plain.webp" alt="Two"></a>`;
    new Function(SCRIPT)();
  });

  beforeEach(() => { light = false; });

  it('enlarges the dark file on a dark system', () => {
    expect(enlarged('twin')).toBe('shot.webp');
  });

  it('enlarges the light twin on a light system, and a picture with none stays as linked', () => {
    light = true;
    expect(enlarged('twin')).toBe('shot-light.webp');
    expect(enlarged('plain')).toBe('plain.webp');
  });
});
