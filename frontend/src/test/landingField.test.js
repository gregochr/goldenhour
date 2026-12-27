import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { LANDING, readLanding } from './landingCss.js';

/**
 * Guards "From the field" (landing/field.html) and its card on the home page: the page ships in the image with every
 * picture it shows, the Low Hauxley story states both forecasts as they were, and the Hadrian's Wall story keeps its
 * words (editorial guide, rule 4). The home page's rotator is in landingRota.test.js.
 */
const dom = (file) => new DOMParser().parseFromString(readLanding(file), 'text/html');
const home = dom('index.html');
const field = dom('field.html');
const copied = readLanding('Dockerfile').split('\n').filter((l) => /^COPY\s/.test(l)).map((l) => l.split(/\s+/)[1]);
const imagesOf = (root) => [...root.querySelectorAll('img')];
const textOf = (el) => el.textContent.replace(/\s+/g, ' ').trim();

describe('landing/field.html', () => {
  it('exists and is copied into the image', () => {
    expect(existsSync(resolve(LANDING, 'field.html'))).toBe(true);
    expect(copied).toContain('field.html');
  });

  it('copies every image it and the home page field section show, which all exist', () => {
    const images = [...imagesOf(field), ...imagesOf(home.querySelector('#field'))];
    expect(images.length).toBeGreaterThanOrEqual(9);
    images.forEach((img) => {
      const src = img.getAttribute('src');
      expect(existsSync(resolve(LANDING, src)), src).toBe(true);
      expect(copied, src).toContain(src);
    });
  });

  it('gives every picture alt text and numeric width and height', () => {
    imagesOf(field).forEach((img) => {
      const src = img.getAttribute('src');
      expect(img.getAttribute('alt').trim(), src).not.toBe('');
      expect(img.getAttribute('width'), src).toMatch(/^\d+$/);
      expect(img.getAttribute('height'), src).toMatch(/^\d+$/);
    });
  });

  it('runs newest first: Low Hauxley, then Hadrian\'s Wall', () => {
    expect([...field.querySelectorAll('main section')].map((s) => s.id)).toEqual(['low-hauxley', 'hadrians-wall']);
  });

  it('states both forecasts as they were in the Low Hauxley story', () => {
    const headings = [...field.querySelectorAll('#low-hauxley h3')].map(textOf);
    expect(headings).toEqual(['The night before: 4★', 'That morning: 3★', 'What the sky did']);
    expect(textOf(field.querySelector('#low-hauxley'))).toContain("I'd have given it four.");
  });

  it('keeps the Hadrian\'s Wall story word for word, with its three pictures', () => {
    const story = field.querySelector('#hadrians-wall');
    expect(textOf(story.querySelector('.shead h2'))).toBe('From PhotoCast to photograph.');
    expect(textOf(story.querySelector('.shead .dateline'))).toBe("A sunrise on Hadrian's Wall. Saturday 24 October 2026.");
    expect([...story.querySelectorAll('.lead-in, .step p, .step h3')].map(textOf)).toEqual([
      "PhotoCast suggested that the central section of Hadrian's Wall could be worth an early start. The map showed favourable conditions across the crags, with several locations receiving four stars.",
      'Spotting the opportunity',
      "PhotoCast's sunrise forecast highlighted Hadrian's Wall as one of the more promising areas, making it a good place to start looking.",
      'Choosing a location',
      'Steel Rigg and Winshield Crags stood out.',
      'The forecast suggested a relatively clear eastern horizon, with mid-level and high cloud positioned to catch the colour as the sun rose.',
      'Seeing what happened',
      'The morning rewarded the early start with warm colour spreading across the sky above the Wall and Crag Lough.',
      'Of course, no forecast can guarantee the light. But on this particular morning, the conditions came together rather nicely.',
      'My photo, taken that morning.',
    ]);
    expect(imagesOf(story).map((i) => i.getAttribute('src'))).toEqual(['field-map.webp', 'field-decide.webp', 'field-steel-rigg.webp']);
  });

  it('does not load home.js, so no picture can be folded away', () => {
    expect([...field.querySelectorAll('script[src]')].map((s) => s.getAttribute('src'))).toEqual(['viewer.js']);
  });

  it('is linked from each home slide by links that resolve to real ids, newest first', () => {
    const hrefs = [...home.querySelectorAll('#field a[href^="field.html"]')].map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['field.html#low-hauxley', 'field.html#hadrians-wall', 'field.html']);
    ['low-hauxley', 'hadrians-wall'].forEach((id) => expect(field.getElementById(id), id).not.toBeNull());
  });

  it('is in the footer of the home page and of the guide', () => {
    const footer = (file) => [...dom(file).querySelectorAll('.foot-links a')].map((a) => a.getAttribute('href'));
    expect(footer('index.html')).toContain('field.html');
    expect(footer('guide/index.html')).toContain('../field.html');
    expect(readFileSync(resolve(LANDING, 'field.html'), 'utf8')).toContain('<a href="field.html">From the field</a>');
  });
});
