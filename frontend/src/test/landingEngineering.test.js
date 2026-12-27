import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Guards landing/engineering.html: the contents list matches the page's sections, the pipeline figure is a real,
 * named ordered list, the script and its Dockerfile COPY line exist, the published gate numbers still match the
 * build files they describe (vite.config.js, backend/pom.xml, .github/workflows/ci.yml), and engineering.js marks
 * the section being read. It protects claims and accessibility, not editorial order or wording. Reads from disk and
 * parses with the DOM, as the other landing tests do.
 */
const ROOT = resolve(__dirname, '../../..');
const read = (rel) => readFileSync(resolve(ROOT, rel), 'utf8');
const doc = new DOMParser().parseFromString(read('landing/engineering.html'), 'text/html');
const text = (el) => el.textContent.replace(/\s+/g, ' ').trim();

/** Anchors that existed before the page was restructured; old links to them must keep landing. */
const LEGACY_IDS = ['glance', 'stack', 'ci', 'gates', 'security', 'delivery', 'testing', 'ai', 'process', 'falls-short'];

describe('engineering page: contents and sections', () => {
  it('lists exactly the page h2 ids, in document order', () => {
    const headings = [...doc.querySelectorAll('.eng-body h2[id]')].map((h) => h.id);
    const toc = [...doc.querySelectorAll('nav.eng-toc ol a')].map((a) => a.getAttribute('href'));
    expect(headings.length).toBeGreaterThan(0);
    expect(toc).toEqual(headings.map((id) => `#${id}`));
  });

  it('keeps every pre-existing anchor id so old links still land', () => {
    LEGACY_IDS.forEach((id) => {
      expect(doc.getElementById(id), `#${id}`).not.toBeNull();
    });
  });

  it('labels the contents navigation', () => {
    const nav = doc.querySelector('nav.eng-toc');
    expect(text(doc.getElementById(nav.getAttribute('aria-labelledby')))).toBe('On this page');
  });
});

describe('engineering page: pipeline figure', () => {
  const figure = doc.querySelector('figure.flow');

  it('is named by its caption', () => {
    const caption = doc.getElementById(figure.getAttribute('aria-labelledby'));
    expect(caption.tagName).toBe('FIGCAPTION');
    expect(text(caption).length).toBeGreaterThan(10);
  });

  it('is an ordered list of steps', () => {
    const steps = figure.querySelector('ol.flow-steps');
    expect(steps).not.toBeNull();
    expect(steps.querySelectorAll(':scope > li').length).toBeGreaterThan(1);
  });

  it('has a parallel step whose lanes are a list of titled, described checks', () => {
    const parallel = [...figure.querySelectorAll('ol.flow-steps > li.flow-par')];
    expect(parallel.length).toBeGreaterThanOrEqual(1);
    parallel.forEach((step) => {
      const lanes = [...step.querySelectorAll('ul.flow-lanes > li.flow-lane')];
      expect(lanes.length).toBeGreaterThanOrEqual(2);
      lanes.forEach((lane) => {
        expect(lane.querySelector('.flow-t') && text(lane.querySelector('.flow-t'))).toBeTruthy();
        expect(lane.querySelector('.flow-d') && text(lane.querySelector('.flow-d'))).toBeTruthy();
      });
    });
  });
});

describe('engineering page: script', () => {
  it('references engineering.js, which exists and has a Dockerfile COPY line', () => {
    const script = doc.querySelector('script[src="engineering.js"]');
    expect(script).not.toBeNull();
    expect(script.hasAttribute('defer')).toBe(true);
    expect(read('landing/engineering.js')).toContain('aria-current');
    expect(read('landing/Dockerfile')).toMatch(/^COPY engineering\.js \/usr\/share\/nginx\/html\/$/m);
  });
});

/** Runs a pattern and fails with a readable message, not a TypeError, when the source no longer matches it. */
function must(source, pattern, what) {
  const match = pattern.exec(source);
  expect(match, `could not find ${what} (pattern ${pattern}); the build file's layout may have changed`).not.toBeNull();
  return match;
}

describe('engineering page: published gate numbers match their sources', () => {
  const gateRows = [...doc.querySelectorAll('#gates ~ .tw tbody tr')].map((tr) => {
    const cells = [...tr.querySelectorAll('td')].map(text);
    return { gate: cells[0], threshold: cells[3] };
  });
  const threshold = (gatePrefix) => {
    const found = gateRows.filter((r) => r.gate.startsWith(gatePrefix));
    expect(found, `gates row "${gatePrefix}"`).toHaveLength(1);
    return found[0].threshold;
  };

  it('frontend coverage: overall and per-file floors from vite.config.js', () => {
    const vite = read('frontend/vite.config.js');
    const start = must(vite, /thresholds\s*:\s*\{/, 'the coverage thresholds block').index;
    const block = vite.slice(start);
    const top = (key) => Number(must(block, new RegExp(`\\b${key}\\s*:\\s*(\\d+)\\s*,`), `the overall ${key} threshold`)[1]);
    const perFileBody = must(block, /perFile\s*:\s*\{([^}]*)\}/, 'a perFile floor')[1];
    const perFile = (key) => Number(must(perFileBody, new RegExp(`\\b${key}\\s*:\\s*(\\d+)`), `the perFile ${key} floor`)[1]);
    const row = threshold('Frontend coverage');
    expect(row).toContain(`Lines ${top('lines')}%`);
    expect(row).toContain(`statements ${top('statements')}%`);
    expect(row).toContain(`functions ${top('functions')}%`);
    expect(row).toContain(`branches ${top('branches')}% overall`);
    expect(row).toContain(`at least ${perFile('lines')}% of lines and ${perFile('branches')}% of branches`);
  });

  it('backend coverage: per-class minimums from the first JaCoCo rule in backend/pom.xml', () => {
    const pom = read('backend/pom.xml');
    const jacoco = pom.slice(must(pom, /jacoco-maven-plugin/, 'the JaCoCo plugin').index);
    const rule = (counter) =>
      Number(
        must(
          jacoco,
          new RegExp(`<counter>\\s*${counter}\\s*</counter>\\s*<value>\\s*COVEREDRATIO\\s*</value>\\s*<minimum>\\s*([\\d.]+)\\s*</minimum>`),
          `the first JaCoCo ${counter} minimum`,
        )[1],
      );
    expect(threshold('Backend coverage')).toContain(
      `At least ${Math.round(rule('LINE') * 100)}% of lines and ${Math.round(rule('BRANCH') * 100)}% of branches`,
    );
  });

  it('PIT mutation threshold from backend/pom.xml', () => {
    const killed = must(read('backend/pom.xml'), /<mutationThreshold>\s*(\d+)\s*<\/mutationThreshold>/, 'the PIT mutationThreshold')[1];
    expect(threshold('PIT')).toContain(`${killed}% of mutants`);
  });

  it('changed-lines coverage: the diff-cover floor in the backend and frontend CI jobs', () => {
    const ci = read('.github/workflows/ci.yml');
    const afterJobs = ci.slice(must(ci, /^jobs:\s*$/m, 'the jobs: section').index);
    // Split into top-level jobs: a line like "  backend:" starts one.
    const jobs = {};
    let name = null;
    afterJobs.split('\n').slice(1).forEach((line) => {
      const header = /^ {2}([a-z][\w-]*):\s*$/.exec(line);
      if (header) {
        name = header[1];
        jobs[name] = '';
      } else if (name) {
        jobs[name] += `${line}\n`;
      }
    });
    // diff-cover ... --fail-under=N, where N may sit on a following line of the same command.
    const floors = (source) =>
      [...source.matchAll(/diff-cover\b[^\n]*(?:\\\n[^\n]*)*?--fail-under[= ](\d+)/g)].map((m) => Number(m[1]));
    ['backend', 'frontend'].forEach((job) => {
      expect(jobs[job], `ci.yml has a "${job}" job`).toBeDefined();
      expect(floors(jobs[job]).length, `"${job}" job has a diff-cover --fail-under`).toBeGreaterThanOrEqual(1);
    });
    const all = Object.values(jobs).flatMap(floors);
    expect(new Set(all).size, `all diff-cover floors agree, found ${all}`).toBe(1);
    expect(threshold('Changed-lines')).toContain(`${all[0]}% of the server and app lines`);
  });
});

describe('engineering.js: marks the section being read', () => {
  const SRC = read('landing/engineering.js');
  let registered;
  let tops;
  let heads;

  /** Builds the minimal page the script expects and sets each heading's top, in px from the viewport top. */
  function build(count = 3) {
    const ids = ['a', 'b', 'c', 'd'].slice(0, count);
    document.body.innerHTML =
      `<nav class="eng-toc"><ol>${ids.map((id) => `<li><a href="#${id}">${id}</a></li>`).join('')}</ol></nav>` +
      `<article class="eng-body">${ids.map((id) => `<h2 id="${id}">${id}</h2>`).join('')}</article>`;
    heads = [...document.querySelectorAll('.eng-body h2')];
    heads.forEach((h, i) => {
      h.getBoundingClientRect = () => ({ top: tops[i] });
    });
  }

  const marked = () => [...document.querySelectorAll('.eng-toc a[aria-current]')].map((a) => a.getAttribute('href'));
  const run = () => new Function(SRC)();
  const fire = (type) => window.dispatchEvent(new Event(type));

  beforeEach(() => {
    registered = [];
    const add = window.addEventListener.bind(window);
    vi.spyOn(window, 'addEventListener').mockImplementation((type, fn, opts) => {
      registered.push([type, fn]);
      add(type, fn, opts);
    });
    window.requestAnimationFrame = (cb) => {
      cb();
      return 1;
    };
    window.innerHeight = 1000;
    Object.defineProperty(window, 'pageYOffset', { configurable: true, value: 0 });
    Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: 10000 });
    tops = [10, 500, 900];
  });

  afterEach(() => {
    registered.forEach(([type, fn]) => window.removeEventListener(type, fn));
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('marks the heading above the line after a deep jump', () => {
    tops = [-900, -400, 90];
    build();
    run();
    expect(marked()).toEqual(['#c']);
  });

  it('follows a fast scroll that skips headings, and back, with one link marked at a time', () => {
    build();
    run();
    expect(marked()).toEqual(['#a']);
    tops = [-2000, -1500, -50];
    fire('scroll');
    expect(marked()).toEqual(['#c']);
    tops = [10, 500, 900];
    fire('scroll');
    expect(marked()).toEqual(['#a']);
  });

  it('recomputes the line on resize and on hashchange', () => {
    tops = [10, 300, 700];
    build();
    run();
    expect(marked()).toEqual(['#b']);
    window.innerHeight = 500;
    fire('resize');
    expect(marked()).toEqual(['#a']);
    tops = [-500, -200, 150];
    fire('hashchange');
    expect(marked()).toEqual(['#c']);
  });

  it('marks the first heading when none has reached the line', () => {
    tops = [600, 900, 1200];
    build();
    run();
    expect(marked()).toEqual(['#a']);
  });

  it('marks the last heading at the bottom of the page even if it is below the line', () => {
    tops = [-900, -400, 700];
    build();
    Object.defineProperty(window, 'pageYOffset', { configurable: true, value: 9000 });
    run();
    expect(marked()).toEqual(['#c']);
  });

  it('only touches the DOM when the current section changes', () => {
    build();
    run();
    const link = document.querySelector('.eng-toc a[href="#a"]');
    const spy = vi.spyOn(link, 'setAttribute');
    fire('scroll');
    expect(spy).not.toHaveBeenCalled();
  });

  it('throttles scroll through requestAnimationFrame when it is available', () => {
    const queue = [];
    window.requestAnimationFrame = (cb) => queue.push(cb);
    build();
    run();
    tops = [-2000, -1500, -50];
    fire('scroll');
    fire('scroll');
    expect(queue).toHaveLength(1);
    queue.shift()();
    expect(marked()).toEqual(['#c']);
  });

  it('falls back to updating directly without requestAnimationFrame', () => {
    window.requestAnimationFrame = undefined;
    build();
    run();
    tops = [-2000, -1500, -50];
    fire('scroll');
    expect(marked()).toEqual(['#c']);
  });

  it('does nothing, and does not throw, with no headings or links', () => {
    document.body.innerHTML = '<p>nothing here</p>';
    expect(run).not.toThrow();
    expect(registered).toHaveLength(0);
  });
});
