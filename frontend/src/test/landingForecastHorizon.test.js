import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Pins "Could PhotoCast look further ahead?" (how-its-built.html#how-far-ahead) to the committed evidence in
 * docs/engineering/evidence/forecast-by-day-2026-12-31/ (docs/engineering/forecast-horizon-story-plan.md).
 */
const ROOT = resolve(__dirname, '../../..');
const EVIDENCE = resolve(ROOT, 'docs/engineering/evidence/forecast-by-day-2026-12-31');
const json = (f) => JSON.parse(readFileSync(resolve(EVIDENCE, f), 'utf8'));
const page = (f) => new DOMParser().parseFromString(readFileSync(resolve(ROOT, 'landing', f), 'utf8'), 'text/html');

const byDay = json('by-day.json');
const check = json('check-results.json');
const built = page('how-its-built.html');
const block = built.getElementById('how-far-ahead');
const text = () => block.textContent.replace(/\s+/g, ' ');

describe('how-its-built.html#how-far-ahead', () => {
  it('follows the "When a forecast gets it wrong" block', () => {
    expect(built.getElementById('when-wrong').nextElementSibling).toBe(block);
  });

  it('quotes the overall count, and says "most of the time" only while under half of the hints held', () => {
    const { shown, held_final_forecast: held } = byDay.hint.overall;
    expect(text()).toContain('even a single word would be wrong most of the time.');
    expect(text()).toContain(`By the final forecast on the day, only ${held} of ${shown} hints still held.`);
    expect(held).toBeLessThan(shown / 2);
  });

  it('quotes the Promising counts recorded by the early-look check', () => {
    const words = ['sunrise', 'sunset'].map((e) => check.events[e].main.screen.pooled.Promising);
    const shown = words.reduce((n, w) => n + w.shown, 0);
    const held = words.reduce((n, w) => n + Math.round(w.shown * w.observed_a), 0);
    expect(text()).toContain(`Of the ${shown} that originally said "promising", just ${held} held.`);
  });

  it('describes the days four to six hint as a potential new feature', () => {
    expect(text()).toContain(
      'I tested a potential new feature that kept things simple: one word for each sunrise and sunset four to six days ahead',
    );
    expect(text()).toContain('It would say promising, unclear or poor.');
    expect(text()).toContain(
      "That fell short of the standard I'd set beforehand, so I decided not to build the feature.",
    );
  });

  it('leaves the gap on the day and the different-day figure to the graph and its caption', () => {
    expect(text()).not.toContain('sizeable gap');
  });

  it('has a FAQ that says a forecast can still change only while the same-day gap rises at every step', () => {
    const gaps = byDay.leads.map((lead) => lead.vs_same_day.value);
    const answer = [...page('faq.html').querySelectorAll('.qa')].find((qa) => qa.querySelector('a[href$="#how-far-ahead"]'));
    expect(answer.textContent).toContain('A forecast can still change as the day gets closer');
    expect(gaps).toHaveLength(7);
    expect(gaps.slice(1).filter((gap, i) => !(gap > gaps[i]))).toEqual([]);
  });

  it('dates the comparison from the recorded target dates', () => {
    const [from, to] = byDay.target_dates.map((iso) => new Date(`${iso}T12:00:00Z`));
    const day = (d) => `${d.getUTCDate()} ${d.toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' })}`;
    expect(text()).toContain(`from ${day(from)} to ${day(to)} ${to.getUTCFullYear()}.`);
  });

  it('calls the gap similar to three days, wider at four and wider still at six only while the figures say so', () => {
    expect(text()).toContain(
      'The average gap was similar from today to three days ahead. At four days ahead it was wider, and at six days ahead wider still.',
    );
    const gaps = byDay.leads.map((lead) => lead.vs_era5.value);
    const step = (from, to) => byDay.steps.find((s) => s.from === from && s.to === to).vs_era5.ci95;
    for (const [from, to] of [[0, 1], [1, 2], [2, 3]]) {
      expect(step(from, to)[0], `${from} to ${to}`).toBeLessThan(0);
      expect(step(from, to)[1], `${from} to ${to}`).toBeGreaterThan(0);
    }
    expect(step(3, 4)[0]).toBeGreaterThan(0);
    expect(gaps[4]).toBeGreaterThan(Math.max(...gaps.slice(0, 4)));
    expect(gaps[6]).toBeGreaterThan(gaps[4]);
  });

  it('says the comparison checks only the low-cloud forecast, not the ratings', () => {
    expect(text()).toContain(
      "This checks only the low-cloud forecast, not PhotoCast's ratings. Low cloud is just one of the many pieces of "
        + 'weather data PhotoCast uses to produce a rating.',
    );
  });

  it('states the number of forecasts and viewpoints behind the comparison', () => {
    expect(block.querySelector('p.ev-note').textContent).toContain(
      `Based on ${byDay.run_count} archived forecasts, taken every second day, for ${byDay.viewpoints.length} viewpoints`,
    );
    expect(block.querySelector('p.ev-note').textContent).toContain(
      'The recorded weather is partly an estimate too, so not all of the gap is necessarily a mistake in the forecast.',
    );
  });
});

// Each drawing's zero line and vertical scale (user units per percentage point): 42 points are 150 units wide, 130 on a phone.
const DRAWINGS = [
  ['wide', { zero: 214, scale: 150 / 42 }],
  ['phone', { zero: 206, scale: 130 / 42 }],
];
const num = (el, attr) => Number(el.getAttribute(attr));

/** The points the curve passes through: each path's start, then the end of every cubic segment. */
function knots(svg) {
  const points = ['path.fh-line', 'path.fh-line-far'].map((selector) => {
    const [start, ...segments] = svg.querySelector(selector).getAttribute('d').split(' C');
    const pairs = [start.slice(1), ...segments.map((seg) => seg.split(' ').slice(-2).join(' '))];
    return pairs.map((pair) => pair.split(' ').map(Number));
  });
  // the far path starts where the near one ends
  return [...points[0], ...points[1].slice(1)];
}

describe.each(DRAWINGS)('the %s drawing', (size, { zero, scale }) => {
  const svg = block.querySelector(`figure.ev-chart svg.fh-${size}`);
  const height = (value) => zero - value * scale;
  const gaps = byDay.leads.map((lead) => lead.vs_era5.value);

  it('prints the rounded value for each day ahead, and for the different-day forecast', () => {
    const printed = [...svg.querySelectorAll('text.fh-val, text.fh-val-far')].map((t) => t.textContent);
    expect(printed).toEqual(byDay.leads.map((lead) => String(lead.vs_era5.rounded)));
    expect(svg.querySelector('text.fh-ref').textContent).toBe(
      `A different day's forecast, same month: ${byDay.reference_vs_era5.rounded}`,
    );
  });

  it('describes every value, which days are rated and the different-day figure', () => {
    const [a, b, c, d, e, f, g] = byDay.leads.map((lead) => lead.vs_era5.rounded);
    expect(svg.querySelector('desc').textContent).toBe(
      'Average gap in low cloud between the forecast and the recorded weather, pieced together afterwards, in percentage points: '
        + `today ${a}, tomorrow ${b}, 2 days ahead ${c}, 3 days ahead ${d}. These four are rated by PhotoCast. `
        + `Not rated: 4 days ahead ${e}, 5 days ahead ${f}, 6 days ahead ${g}. Using a different day's forecast `
        + `from the same month gave an average gap of ${byDay.reference_vs_era5.rounded}.`,
    );
  });

  it('fills each area up to exactly its own line', () => {
    const d = (el) => el.getAttribute('d');
    expect(d(svg.querySelector('path.fh-rated')).split(' L')[0]).toBe(d(svg.querySelector('path.fh-line')));
    expect(d(svg.querySelector(`path[fill="url(#fh-${size}-hatch)"]`)).split(' L')[0])
      .toBe(d(svg.querySelector('path.fh-line-far')));
  });

  it('labels the days in order, each under its own point', () => {
    const labels = [...svg.querySelectorAll('text.fh-near, text.fh-day-far')].filter((t) => !/rate/i.test(t.textContent));
    expect(labels.map((t) => t.textContent)).toEqual(size === 'wide'
      ? ['Today', 'Tomorrow', '2 days', '3 days', '4 days', '5 days', '6 days']
      : ['Today', '1', '2', '3', '4', '5', '6']);
    const xs = knots(svg).map(([x]) => x);
    expect(labels.map((t) => num(t, 'x'))).toEqual(xs);
    expect([...svg.querySelectorAll('text.fh-val, text.fh-val-far')].map((t) => num(t, 'x'))).toEqual(xs);
    expect(xs.slice(1).filter((x, i) => !(x > xs[i]))).toEqual([]);
  });

  it('is headed with what the heights measure', () => {
    const heading = [...svg.querySelectorAll('text.fh-muted[x="40"], text.fh-muted[x="30"]')].map((t) => t.textContent);
    expect(heading.join(' ')).toBe('How far the low-cloud forecast was from the recorded weather, on average');
    expect(heading).toHaveLength(size === 'wide' ? 1 : 2);
  });

  it('passes the curve through every value at its true height', () => {
    const points = knots(svg);
    expect(points).toHaveLength(gaps.length);
    points.forEach(([, y], i) => expect(Math.abs(y - height(gaps[i])), `day ${i}`).toBeLessThanOrEqual(0.1));
  });

  it('draws the dashed line at the reference value', () => {
    const line = svg.querySelector('line.fh-limit');
    for (const attr of ['y1', 'y2']) {
      expect(Math.abs(num(line, attr) - height(byDay.reference_vs_era5.value))).toBeLessThanOrEqual(0.1);
    }
  });

  it('starts the axis at zero, with every tick at its height', () => {
    const lines = [svg.querySelector('line.fh-base'), ...svg.querySelectorAll('line.fh-grid')];
    const ticks = [...svg.querySelectorAll('text[text-anchor="end"]')].map((t) => Number(t.textContent));
    expect(ticks).toEqual([0, 10, 20, 30, 40]);
    lines.forEach((line, i) => expect(Math.abs(num(line, 'y1') - height(ticks[i])), `tick ${ticks[i]}`).toBeLessThanOrEqual(0.06));
    const [, rated, unrated] = svg.innerHTML.match(/L[\d.]+ (\d+) L[\d.]+ \d+ Z[\s\S]*?L[\d.]+ (\d+) L/) ?? [];
    expect([Number(rated), Number(unrated)]).toEqual([zero, zero]);
  });

  it('stands the photographer between the 2 and 3 day points', () => {
    const x = Number(/translate\(([\d.]+) /.exec(svg.querySelector('g.fh-figure').getAttribute('transform'))[1]);
    const points = knots(svg);
    expect(x).toBeGreaterThan(points[2][0]);
    expect(x).toBeLessThan(points[3][0]);
  });
});

it('captions the graph with a worked gap, the dashed line, the dotted path and the photographer', () => {
  expect(block.querySelector('figure.ev-chart figcaption').textContent).toBe(
    'A gap of 25 could mean 60% low cloud was forecast, but the recorded weather shows 35%. Lower is better. The dashed '
      + 'line is the gap when I used the forecast for a different day in the same month. The dotted path is further ahead '
      + 'than PhotoCast rates. The photographer is only there for illustration.',
  );
});

it('calls it recorded weather throughout the new copy, and says once how it was made', () => {
  const answer = [...page('faq.html').querySelectorAll('.qa')].find((qa) => qa.querySelector('a[href$="#how-far-ahead"]'));
  expect(`${block.textContent} ${answer.textContent}`).not.toMatch(/reconstruct|weather record/i);
  expect(text()).toContain('the recorded weather, pieced together afterwards from observations and a weather model.');
  expect(answer.textContent).toContain('low-cloud forecasts with the recorded weather,');
});

it('keeps every id on the page unique, across both drawings', () => {
  const ids = [...built.querySelectorAll('[id]')].map((el) => el.id);
  expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
});

describe('faq.html links into Behind the forecast', () => {
  const links = [...page('faq.html').querySelectorAll('a[href^="how-its-built.html#"]')].map((a) => a.getAttribute('href'));

  it('sends the how-far-ahead answer to the full story', () => {
    expect(links).toContain('how-its-built.html#how-far-ahead');
  });

  it('every such link resolves to an element on that page', () => {
    expect(links.filter((h) => !built.getElementById(h.split('#')[1]))).toEqual([]);
  });
});

describe('landing pages and forecast lead time', () => {
  const pages = ['', 'guide/'].flatMap((dir) =>
    readdirSync(resolve(ROOT, 'landing', dir)).filter((f) => f.endsWith('.html')).map((f) => `${dir}${f}`),
  );

  it('never says a forecast is more or most reliable nearer the event', () => {
    expect(pages.length).toBeGreaterThan(10);
    expect(pages.filter((f) => /\b(more|most)\s+reliable\b/i.test(page(f).body.textContent))).toEqual([]);
  });
});
