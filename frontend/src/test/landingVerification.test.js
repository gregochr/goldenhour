import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve, posix } from 'node:path';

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

  it('comes after #field and links to the Hadrian\'s Wall story its copy refers to', () => {
    expect(ids.indexOf('field')).toBeGreaterThan(-1);
    expect(ids.indexOf('checking')).toBeGreaterThan(ids.indexOf('field'));
    const link = home.querySelector('#checking a[href="field.html#hadrians-wall"]');
    expect(link.textContent).toBe("the Hadrian's Wall sunrise");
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

describe('landing assets and accessibility hooks', () => {
  const pages = [
    ...readdirSync(LANDING).filter((f) => f.endsWith('.html')),
    ...readdirSync(resolve(LANDING, 'guide'))
      .filter((f) => f.endsWith('.html'))
      .map((f) => `guide/${f}`),
  ];
  const docs = pages.map((page) => ({ page, doc: dom(read(page)) }));
  const dockerfile = read('Dockerfile');
  const sources = dockerfile.split('\n').filter((l) => /^COPY\s/.test(l)).map((l) => l.split(/\s+/)[1]);
  const copied = (rel) => sources.some((src) => src === rel || (src.endsWith('/') && rel.startsWith(src)));
  const resolveFrom = (page, ref) =>
    posix.normalize((page.includes('/') ? page.slice(0, page.lastIndexOf('/') + 1) : '') + ref);
  const local = (v) => v && !/^(https?:)?\/\//.test(v) && !v.startsWith('data:');

  it('every image in how-its-built.html has alt text and numeric width and height', () => {
    const imgs = [...built.querySelectorAll('img')];
    expect(imgs.length).toBeGreaterThan(0);
    const bad = imgs.filter(
      (i) => !(i.getAttribute('alt') || '').trim() || !/^\d+$/.test(i.getAttribute('width') || '') || !/^\d+$/.test(i.getAttribute('height') || ''),
    );
    expect(bad.map((i) => i.getAttribute('src'))).toEqual([]);
  });

  it('every zoom link points to a file that exists in landing/ and is copied into the image', () => {
    const hrefs = docs.flatMap(({ page, doc }) =>
      [...doc.querySelectorAll('a.zoom')].map((a) => resolveFrom(page, a.getAttribute('href'))),
    );
    expect(hrefs.length).toBeGreaterThan(0);
    expect(hrefs.filter((h) => !existsSync(resolve(LANDING, h)))).toEqual([]);
    expect(hrefs.filter((h) => !copied(h))).toEqual([]);
  });

  it('every page with a zoom link loads viewer.js', () => {
    const missing = docs
      .filter(
        ({ page, doc }) =>
          doc.querySelector('a.zoom') &&
          ![...doc.querySelectorAll('script[src]')].some((sc) => resolveFrom(page, sc.getAttribute('src')) === 'viewer.js'),
      )
      .map(({ page }) => page);
    expect(missing).toEqual([]);
  });

  it('every local script in a landing page exists and is copied into the image', () => {
    const bad = [];
    docs.forEach(({ page, doc }) => {
      [...doc.querySelectorAll('script[src]')].forEach((sc) => {
        const src = sc.getAttribute('src');
        if (!local(src)) return;
        const rel = resolveFrom(page, src);
        if (!existsSync(resolve(LANDING, rel)) || !copied(rel)) bad.push(`${page}: ${src}`);
      });
    });
    expect(bad).toEqual([]);
  });

  it('every inline svg with role=img is named by existing, non-empty aria-labelledby elements', () => {
    const svgs = docs.flatMap(({ page, doc }) => [...doc.querySelectorAll('svg[role="img"]')].map((svg) => ({ page, doc, svg })));
    expect(svgs.length).toBeGreaterThan(0);
    const idsOf = (svg, attr) => (svg.getAttribute(attr) || '').split(/\s+/).filter(Boolean);
    const bad = svgs.filter(({ doc, svg }) => {
      const names = idsOf(svg, 'aria-labelledby');
      const described = idsOf(svg, 'aria-describedby');
      return (
        names.length === 0 ||
        names.some((id) => !(doc.getElementById(id)?.textContent || '').trim()) ||
        described.some((id) => !doc.getElementById(id))
      );
    });
    expect(bad.map(({ page }) => page)).toEqual([]);
  });
});

describe('how-its-built.html cases table', () => {
  const table = built.querySelector('#more-than-colour table');
  const fixtures = resolve(LANDING, '../backend/src/main/resources/eval/fixtures');

  it('has one body row per eval fixture, so the set cannot silently go stale', () => {
    expect(table).not.toBeNull();
    const count = readdirSync(fixtures).filter((f) => f.endsWith('.json')).length;
    expect(count).toBeGreaterThan(0);
    expect(table.querySelectorAll('tbody tr').length).toBe(count);
  });

  it('labels every body cell with the text of its column header', () => {
    const heads = [...table.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    expect(heads.length).toBeGreaterThan(0);
    const bad = [];
    table.querySelectorAll('tbody tr').forEach((tr, r) => {
      const cells = [...tr.children];
      if (cells.length !== heads.length) bad.push(`row ${r}: ${cells.length} cells`);
      cells.forEach((cell, c) => {
        if (cell.getAttribute('data-label') !== heads[c]) bad.push(`row ${r} col ${c}`);
      });
    });
    expect(bad).toEqual([]);
  });
});
