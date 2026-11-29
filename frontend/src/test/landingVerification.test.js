import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Guards the home page's "Checking the forecast against the sky" section and the way the home page and
 * faq.html point at how-its-built.html. Reads `landing/` from disk, as `landingMenu.test.js` does.
 */
const LANDING = resolve(__dirname, '../../../landing');
const read = (f) => readFileSync(resolve(LANDING, f), 'utf8');
const dom = (html) => new DOMParser().parseFromString(html, 'text/html');

const home = dom(read('index.html'));
const faq = dom(read('faq.html'));
const built = dom(read('how-its-built.html'));

const BUILT = 'how-its-built.html';
const QUESTION = 'How accurate are the forecasts?';

function answerLinks(doc) {
  const h3 = [...doc.querySelectorAll('h3')].find((h) => h.textContent.trim() === QUESTION);
  expect(h3, `${QUESTION} heading`).toBeDefined();
  const qa = h3.closest('.qa');
  expect(qa, 'answer container').not.toBeNull();
  return [...qa.querySelectorAll('a')].map((a) => a.getAttribute('href'));
}

const allIds = (doc) => [...doc.querySelectorAll('[id]')].map((el) => el.id);
const fragments = (doc, prefix = '') =>
  [...doc.querySelectorAll('a[href]')]
    .map((a) => a.getAttribute('href'))
    .filter((h) => h.startsWith(`${prefix}#`) && h.length > prefix.length + 1)
    .map((h) => h.slice(prefix.length + 1));

describe('landing/index.html numbered sections', () => {
  it('runs the section labels 01, 02, 03 … consecutively in document order, no duplicates or gaps', () => {
    const labels = [...home.querySelectorAll('section .lab, .story .lab')]
      .map((el) => el.textContent.trim())
      .filter((t) => /^\d{2} · /.test(t));
    const numbers = labels.map((t) => Number(t.slice(0, 2)));
    expect(numbers.length).toBeGreaterThanOrEqual(1);
    expect(numbers).toEqual(numbers.map((_, i) => i + 1));
  });
});

describe('landing/index.html #checking section', () => {
  const ids = [...home.querySelectorAll('section[id]')].map((s) => s.id);

  it('comes after #field, because its copy refers to the Hadrian\'s Wall sunrise "above"', () => {
    expect(ids.indexOf('field')).toBeGreaterThan(-1);
    expect(ids.indexOf('checking')).toBeGreaterThan(ids.indexOf('field'));
    expect(home.querySelector('#checking').textContent).toContain("Hadrian's Wall sunrise above");
  });

  it('links to how-its-built.html', () => {
    const hrefs = [...home.querySelectorAll('#checking a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toContain(BUILT);
  });
});

describe('landing link and id integrity', () => {
  it('home page ids are unique', () => {
    const ids = allIds(home);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
  });

  it('every in-page #link on the home page (including nav.secbar) resolves to an element', () => {
    const ids = new Set(allIds(home));
    expect(home.querySelectorAll('nav.secbar a[href^="#"]').length).toBeGreaterThan(0);
    expect(fragments(home).filter((f) => !ids.has(f))).toEqual([]);
  });

  it('every index.html#x link in how-its-built.html resolves to an id in index.html', () => {
    const ids = new Set(allIds(home));
    const links = fragments(built, 'index.html');
    expect(links.length).toBeGreaterThan(0);
    expect(links.filter((f) => !ids.has(f))).toEqual([]);
  });

  it('every #x link in how-its-built.html resolves within it', () => {
    const ids = new Set(allIds(built));
    expect(fragments(built).length).toBeGreaterThan(0);
    expect(fragments(built).filter((f) => !ids.has(f))).toEqual([]);
  });
});

describe('forecast accuracy FAQ answers', () => {
  it('links to how-its-built.html from the home page', () => {
    expect(answerLinks(home)).toContain(BUILT);
  });

  it('links to how-its-built.html from faq.html', () => {
    expect(answerLinks(faq)).toContain(BUILT);
  });
});
