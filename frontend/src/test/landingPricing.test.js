import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Keeps the landing pricing cards (grouped, benefit-led bullets) in agreement with the guide hub's Lite and Pro table
 * (docs/engineering/landing-guide-plan.md, G2). A bullet may advertise several table rows, so each bullet prefix maps to
 * every row it covers, and every Pro-only table row must be advertised by some Pro bullet. Reads `landing/` from disk
 * and parses it with the DOM.
 */
const LANDING = resolve(__dirname, '../../../landing');
const parse = (file) => new DOMParser().parseFromString(readFileSync(resolve(LANDING, file), 'utf8'), 'text/html');
const homeDoc = parse('index.html');
const hubDoc = parse('guide/index.html');
const text = (el) => el.textContent.replace(/\s+/g, ' ').trim();

function cardBullets(tier) {
  const card = [...homeDoc.querySelectorAll('.price')].find((c) => text(c.querySelector('.tier')) === tier);
  expect(card, `${tier} card`).toBeDefined();
  return [...card.querySelectorAll('ul li')].map(text);
}

const rows = [...hubDoc.querySelectorAll('#lite-pro tbody tr')].map((tr) => {
  const cells = [...tr.querySelectorAll('td')].map(text);
  return { feature: cells[0], lite: cells[1], pro: cells[2] };
});

function row(phrase) {
  const found = rows.filter((r) => r.feature.includes(phrase));
  expect(found, `table row for "${phrase}"`).toHaveLength(1);
  return found[0];
}

/** Bullet prefix on the landing card -> distinctive phrases of every hub table row the bullet advertises. */
const LITE_MAP = {
  'Sunrise and sunset forecasts': ['verdicts and the forecast map'],
  'Ratings for up to 3': ['Ratings (Lite'],
  'Compare the coming days': ['This week:'],
  'Plan around notable events': ['Further ahead:'],
  'Mist, cloud inversions': ['Hot topics:'],
  'Met Office weather warnings': ['Met Office weather warnings'],
};
const PRO_MAP = {
  'Full regional coverage': ['Ratings (Lite', 'Best-bet recommendations'],
  'Red Sky and Golden Hour': ['Red Sky and Golden Hour'],
  'See how a forecast has changed': ['How a forecast has changed'],
  'Preferred tides matched': ['Tide at the light'],
  'Favourite places, watched dates and departure planning': ['Your places:', 'Personalised drive times'],
  'Compare a few places': ['Plan: compare up to four places'],
  'What places are known for': ['Highlights:'],
  'Ask PhotoCast': ['Ask PhotoCast'],
  'Aurora forecasts': ['Aurora forecasts'],
};
const RATINGS = 'Ratings (Lite';

function phrasesFor(bullet, map) {
  const key = Object.keys(map).find((k) => bullet.startsWith(k));
  expect(key, `a mapped table row for bullet "${bullet}"`).toBeDefined();
  return map[key];
}

describe('landing pricing cards against the guide hub table', () => {
  const lite = cardBullets('Lite');
  const pro = cardBullets('Pro');

  it('matches every Lite bullet to rows whose Lite cell is a tick', () => {
    lite.forEach((b) => {
      phrasesFor(b, LITE_MAP).forEach((p) => {
        const r = row(p);
        expect(r.lite, `${b} -> ${p}`).toBe('✓');
        if (p === RATINGS) expect(r.feature).toContain('up to three');
      });
    });
  });

  it('matches every Pro bullet to rows whose Pro cell is a tick, Lite a dash bar the ratings', () => {
    pro.forEach((b) => {
      phrasesFor(b, PRO_MAP).forEach((p) => {
        const r = row(p);
        expect(r.pro, `${b} -> ${p}`).toBe('✓');
        if (p === RATINGS) {
          expect(r.lite, b).toBe('✓');
          expect(r.feature).toContain('up to three');
        } else {
          expect(r.lite, `${b} -> ${p}`).toBe('—');
        }
      });
    });
  });

  it('advertises every Pro-only table row in at least one Pro bullet', () => {
    const covered = new Set(pro.flatMap((b) => phrasesFor(b, PRO_MAP).map((p) => row(p).feature)));
    const uncovered = rows
      .filter((r) => r.lite === '—' && r.pro === '✓' && !covered.has(r.feature))
      .map((r) => r.feature);
    expect(uncovered, `Pro-only rows with no Pro bullet: ${uncovered.join('; ')}`).toEqual([]);
  });

  it('links "Compare Lite and Pro in full" at an id that exists on the hub', () => {
    const link = [...homeDoc.querySelectorAll('a')].find((a) => text(a) === 'Compare Lite and Pro in full →');
    expect(link).toBeDefined();
    const [page, id] = link.getAttribute('href').split('#');
    expect(page).toBe('guide/index.html');
    expect(hubDoc.getElementById(id)).not.toBeNull();
  });
});
