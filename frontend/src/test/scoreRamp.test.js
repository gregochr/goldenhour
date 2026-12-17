import {
  describe, it, expect,
} from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { CVD_DEFICIENT, deltaE76 } from './colourContrast.js';
import * as scoreRampModule from '../utils/scoreRamp.js';
import { RAMP_MIN, RAMP_MAX, rgb, ANCHORS, starFromScore, rampFor } from '../utils/scoreRamp.js';
import { STOPS_DARK, STOPS_LIGHT } from '../utils/palette.js';

// F4a: the ramp is theme-keyed; these tests pin the dark ramp, byte for byte as before.
const rampHex = rampFor('dark').hex;
const rampRgb = rampFor('dark').rgb;
const rampGradientCss = () => rampFor('dark').gradientCss;

/** WCAG relative luminance of a '#rrggbb'. */
const luminanceOf = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrastOf = (a, b) => {
  const [hi, lo] = [luminanceOf(a), luminanceOf(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
/** HSL saturation and hue (degrees) of a '#rrggbb'. */
const hslOf = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { s: 0, h: 0 };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { s, h: ((h * 60) + 360) % 360 };
};

/**
 * The ramp is the single source of the v2 colour language — the canvas kernel reads the triples,
 * the DOM consumers read the hex. Both come from one literal per stop, so these tests exist to
 * pin the literals themselves (a mistyped hex is invisible on a blurred field) and the
 * interpolation between them (a stop reordering or an off-by-one in the segment search would
 * still produce plausible colours).
 */
/**
 * `scoreFromPercent` was the linear lo/hi map Stage 1 shipped; Stage 4 found the two 0–100
 * metrics bimodal and superseded it with `starFromScore` + `ANCHORS`, and this stage deletes it.
 * A plain "does scoreRamp.js still export it" check only guards the one file that removed it —
 * this instead sweeps every source file, so a stray import left behind anywhere else fails loudly
 * rather than silently referencing a name that no longer exists. Kept alongside, not instead of,
 * the direct "scoreRamp.js itself no longer exports it" check: a function left defined-and-exported
 * but simply unreferenced would pass the sweep but not that check.
 */
describe('scoreFromPercent is fully deleted', () => {
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) return walk(p);
    return /\.(js|jsx)$/.test(entry.name) ? [p] : [];
  });

  // Matches `import { scoreFromPercent } from '...'`, `import Foo, { scoreFromPercent } ...` and
  // `export { scoreFromPercent } from '...'` (a barrel re-export) alike — anything between the
  // `import`/`export` keyword and the brace block is unconstrained but for `;`/`{`, so a default
  // import ahead of the named one does not defeat the match.
  const IMPORTS_SCORE_FROM_PERCENT = /\b(?:import|export)\b[^;{]*\{[^}]*\bscoreFromPercent\b[^}]*\}/;

  // Explicitly `node:url`'s `URL`, not the global one: jsdom's own `URL` resolves a relative
  // reference against `document.location` rather than the given base, silently turning a
  // `file:` URL into `http://localhost:3000/...` and making `fileURLToPath` throw below.
  const srcDir = fileURLToPath(new NodeURL('..', import.meta.url));
  const thisFile = fileURLToPath(import.meta.url);
  const offenders = walk(srcDir).filter((f) => {
    // Only flags an actual import/re-export of the name — this file's own doc comments and
    // string literals mention "scoreFromPercent" by name deliberately (including as regex-test
    // fixture strings below) and must not trip this, hence the self-exclusion.
    if (f === thisFile) return false;
    // Read straight through rather than stat-then-read: `walk` already returns only
    // non-directory entries, so the stat was redundant, and check-then-use on a path is a
    // file-system race CodeQL flags (js/file-system-race). Doing the operation and letting it
    // throw is both correct and the sanctioned shape.
    return IMPORTS_SCORE_FROM_PERCENT.test(readFileSync(f, 'utf8'));
  });

  it('has no surviving import anywhere in the frontend source', () => {
    expect(offenders).toEqual([]);
  });

  it('is no longer exported by scoreRamp.js itself', async () => {
    const scoreRamp = await import('../utils/scoreRamp.js');
    expect(scoreRamp.scoreFromPercent).toBeUndefined();
  });

  it('the sweep regex catches a default+named import and a barrel re-export', () => {
    // Pinning the regex's own reach: these are the two forms the plain `import\s*\{...\}` pattern
    // this test started with could not see.
    expect(IMPORTS_SCORE_FROM_PERCENT.test("import Foo, { scoreFromPercent } from '../utils/scoreRamp.js';")).toBe(true);
    expect(IMPORTS_SCORE_FROM_PERCENT.test("export { scoreFromPercent } from '../utils/scoreRamp.js';")).toBe(true);
  });
});

describe('scoreRamp colour-blind distinctness', () => {
  // 1★ to 2★ is excluded on purpose: the poor end fades into the land by design (D3, DECISIONS.md).
  it.each(['dark', 'light'])('keeps 2★ to 3★, 3★ to 4★ and 4★ to 5★ apart under deuteranopia and protanopia (%s)', (theme) => {
    const { hex } = rampFor(theme);
    for (const [vision, matrix] of Object.entries(CVD_DEFICIENT)) {
      for (const [a, b] of [[2, 3], [3, 4], [4, 5]]) {
        expect(deltaE76(hex(a), hex(b), matrix), `${theme} ${a}★ vs ${b}★ ${vision}`).toBeGreaterThanOrEqual(10);
      }
    }
  });
});

describe('scoreRamp', () => {
  describe('the eight stops', () => {
    it('is the dark theme\'s table (DECISIONS.md D3), in ascending score order', () => {
      expect(STOPS_DARK.map((s) => s.score)).toEqual([1, 2.2, 2.8, 3, 3.2, 3.9, 4.3, 5]);
      expect(STOPS_DARK.map((s) => s.hex)).toEqual([
        '#2B3A4B', '#34495F', '#4F6177', '#B0743A', '#BC7B3B', '#E8963F', '#F3AA58', '#FFC98E',
      ]);
    });

    it('exposes its own ends as RAMP_MIN / RAMP_MAX', () => {
      expect(RAMP_MIN).toBe(1);
      expect(RAMP_MAX).toBe(5);
    });

    it('returns each stop exactly, with no interpolation drift at the join', () => {
      expect(rampRgb(1)).toEqual([43, 58, 75]);
      expect(rampRgb(2.2)).toEqual([52, 73, 95]);
      expect(rampRgb(3)).toEqual([176, 116, 58]);
      expect(rampRgb(5)).toEqual([255, 201, 142]);
    });

    it('derives the same colours as hex, so the canvas and the DOM cannot disagree', () => {
      STOPS_DARK.forEach((stop) => {
        expect(rampHex(stop.score)).toBe(stop.hex);
      });
    });

    it('rises in luminance at every stop, so the best night is the brightest colour', () => {
      const lum = STOPS_DARK.map((s) => luminanceOf(s.hex));
      for (let i = 1; i < lum.length; i += 1) expect(lum[i]).toBeGreaterThan(lum[i - 1]);
    });

    it('takes black or white text at 4.5:1 or better on every stop', () => {
      STOPS_DARK.forEach((stop) => {
        const best = Math.max(contrastOf(stop.hex, '#000000'), contrastOf(stop.hex, '#FFFFFF'));
        expect(best, stop.hex).toBeGreaterThanOrEqual(4.5);
      });
    });

    it.each([['dark', STOPS_DARK], ['light', STOPS_LIGHT]])(
      'is not warm below 3 (%s): saturation at most 0.15, or a hue outside 15 to 60 degrees',
      (_theme, stops) => {
        stops.filter((st) => st.score < 3).forEach((stop) => {
          const { s, h } = hslOf(stop.hex);
          expect(s <= 0.15 || h < 15 || h > 60, stop.hex).toBe(true);
        });
      },
    );

    it.each([['dark', STOPS_DARK], ['light', STOPS_LIGHT]])(
      'is warm at 3 and above (%s): saturation above 0.15 and a hue of 15 to 60 degrees',
      (_theme, stops) => {
        stops.filter((st) => st.score >= 3).forEach((stop) => {
          const { s, h } = hslOf(stop.hex);
          expect(s > 0.15 && h >= 15 && h <= 60, stop.hex).toBe(true);
        });
      },
    );

    it('no longer exports the verdict stops or the mode machinery', () => {
      for (const name of ['STOPS_VERDICT', 'STOPS_TEMP', 'setMode', 'getMode', 'resolveMode', 'DEFAULT_MODE']) {
        expect(scoreRampModule[name], name).toBeUndefined();
      }
    });
  });

  describe('interpolation', () => {
    it('is linear at the midpoint of every segment', () => {
      // Each channel is the arithmetic mean of the bracketing stops, rounded.
      // Spacing is uneven, so the midpoint of 1 to 2.2 is 1.6, of 3.2 to 3.9 is 3.55 and so on; these
      // are fractions of each segment, not of the whole ramp.
      expect(rampRgb(1.6)).toEqual([48, 66, 85]); // (43+52)/2 = 47.5 rounds up, (58+73)/2 = 65.5, (75+95)/2
      expect(rampRgb(2.5)).toEqual([66, 85, 107]); // 2.8 stop is #4F6177: f = (2.5-2.2)/0.6 = 0.5
      expect(rampRgb(3.1)).toEqual([182, 120, 59]); // halfway between 3 and 3.2
      expect(rampRgb(4.1)).toEqual([238, 160, 75]); // halfway between 3.9 and 4.3
    });

    it('moves monotonically along a segment rather than jumping at the stop', () => {
      // 4.3 to 5 is one segment: a quarter of the way along is 4.475, three quarters 4.825.
      expect(rampRgb(4.475)).toEqual([246, 178, 101]);
      expect(rampRgb(4.825)).toEqual([252, 193, 129]);
    });

    it('returns integers — the kernel writes them straight into ImageData', () => {
      [1.1, 2.3, 3.7, 4.9].forEach((score) => {
        rampRgb(score).forEach((channel) => {
          expect(Number.isInteger(channel)).toBe(true);
          expect(channel).toBeGreaterThanOrEqual(0);
          expect(channel).toBeLessThanOrEqual(255);
        });
      });
    });
  });

  describe('clamping', () => {
    it('clamps below the bottom stop rather than extrapolating into a colour with no meaning', () => {
      expect(rampRgb(0)).toEqual([43, 58, 75]);
      expect(rampRgb(-4)).toEqual([43, 58, 75]);
      expect(rampHex(0)).toBe('#2B3A4B');
    });

    it('clamps above the top stop', () => {
      expect(rampRgb(6)).toEqual([255, 201, 142]);
      expect(rampRgb(99)).toEqual([255, 201, 142]);
      expect(rampHex(6)).toBe('#FFC98E');
    });
  });

  describe('a score that is not a number', () => {
    /**
     * The rule: an unknown reading resolves to the BOTTOM of the ramp, never the top.
     *
     * A plain clamp does not give you this, and the failure is silent and inverted. `Math.max(1,
     * Math.min(5, NaN))` is NaN, and NaN then fails every `<=` comparison — so a segment search
     * falls out of its loop and returns the LAST stop. An undefined score, a missing key, or an
     * out-of-range window index would paint the same 5★ peach as the best forecast of the week,
     * at full coverage alpha and with no mark of doubt. That is the exact false-confidence failure
     * the whole confidence channel exists to prevent, and it needs no bad data to reach — a
     * six-window array read at index 6 is enough.
     */
    it('resolves a non-finite score to the bottom of the ramp, never the top', () => {
      [NaN, undefined, Infinity, -Infinity, 'abc', {}, []].forEach((bad) => {
        expect(rampRgb(bad)).toEqual([43, 58, 75]);
        expect(rampHex(bad)).toBe('#2B3A4B');
      });
    });

    it('treats null and empty string the same way, by the same rule rather than by coercion luck', () => {
      // These two coerce to 0 and would clamp to the bottom anyway — asserted so that a future
      // guard written only for NaN cannot split the two behaviours apart.
      expect(rampRgb(null)).toEqual([43, 58, 75]);
      expect(rampRgb('')).toEqual([43, 58, 75]);
    });

    it('still reads a numeric string as its number', () => {
      // Number.isFinite('3') is false, so a numeric string takes the bottom rather than reading as
      // 3. Pinned deliberately: the ramp's contract is "a number", and a caller passing a string
      // has a bug that should show as a suspiciously dark field rather than as a plausible colour.
      expect(rampRgb('3')).toEqual([43, 58, 75]);
    });
  });

  describe('rgb', () => {
    it('renders a triple as an rgba string, opaque when no alpha is given', () => {
      expect(rgb(rampRgb(5))).toBe('rgba(255,201,142,1)');
      expect(rgb([255, 201, 142], 0.4)).toBe('rgba(255,201,142,0.4)');
    });

    it('keeps an explicit zero alpha rather than defaulting it away', () => {
      expect(rgb([1, 2, 3], 0)).toBe('rgba(1,2,3,0)');
    });
  });

  describe('ownership of the returned triple', () => {
    it('hands back a fresh array every time, so a consumer cannot corrupt the ramp', () => {
      // The kernel writes these values straight into ImageData and the DOM consumers pass them
      // around; if any code path returned the module's own storage, one careless mutation would
      // silently repaint every surface that reads the ramp.
      const first = rampRgb(5);
      first[0] = 0;
      expect(rampRgb(5)).toEqual([255, 201, 142]);

      const clamped = rampRgb(99);
      clamped[0] = 0;
      expect(rampRgb(99)).toEqual([255, 201, 142]);

      const unknown = rampRgb(NaN);
      unknown[0] = 0;
      expect(rampRgb(NaN)).toEqual([43, 58, 75]);
    });
  });

  describe('rampHex format', () => {
    it('is a six-digit upper-case hex string, zero-padded', () => {
      // A channel below 16 must not collapse to five digits — '#8aae72'.length is load-bearing
      // for anything doing string comparison against a token literal.
      // The zero-pad itself is unreachable through the ramp's own domain — its darkest channel is
      // 43 (0x2B) — so this asserts the format across the range rather than claiming to exercise it.
      [0, 1, 1.5, 2.5, 3.5, 4.5, 5, 99, NaN].forEach((score) => {
        expect(rampHex(score)).toMatch(/^#[0-9A-F]{6}$/);
      });
      expect(rampHex(1)).toHaveLength(7);
    });
  });

  describe('starFromScore', () => {
    /**
     * `starFromScore` replaces the deleted linear `scoreFromPercent` map: the two 0–100 metrics
     * are bimodal, so a frozen piecewise table per metric (`ANCHORS`) is used instead of a
     * two-point lo/hi map. See `docs/engineering/heat-scale-unification-plan.md` Stage 4.
     */
    it('maps every fiery anchor to its own star value exactly', () => {
      ANCHORS.fiery.forEach(([value, score]) => {
        expect(starFromScore(value, 'fiery')).toBe(score);
      });
    });

    it('maps every golden anchor to its own star value exactly', () => {
      ANCHORS.golden.forEach(([value, score]) => {
        expect(starFromScore(value, 'golden')).toBe(score);
      });
    });

    it('interpolates linearly at the midpoint of a fiery segment', () => {
      // Midpoint of [35, 2.4]-[50, 2.8]: 2.4 + 0.4 * (7.5/15) = 2.6.
      expect(starFromScore(42.5, 'fiery')).toBeCloseTo(2.6, 10);
    });

    it('interpolates linearly at the midpoint of a golden segment', () => {
      // Midpoint of [40, 2.4]-[55, 3]: 2.4 + 0.6 * (7.5/15) = 2.7.
      expect(starFromScore(47.5, 'golden')).toBeCloseTo(2.7, 10);
    });

    it('clamps below 0 to a star of 1', () => {
      expect(starFromScore(-1, 'fiery')).toBe(1);
      expect(starFromScore(-100, 'golden')).toBe(1);
    });

    it('clamps above 100 to a star of 5', () => {
      expect(starFromScore(101, 'fiery')).toBe(5);
      expect(starFromScore(1000, 'golden')).toBe(5);
    });

    /**
     * The most important assertion here. The reference kernel's loop falls out the bottom to a
     * trailing `return 5` for a value that fails every `<=` comparison — which is exactly what a
     * NaN does. Painting a missing reading as the ramp's hottest colour is the false-confidence
     * failure `rampRgb`'s own non-finite guard already exists to prevent; this must match it.
     */
    it('resolves a non-finite value to 1, never to 5', () => {
      [NaN, undefined, Infinity, -Infinity, 'abc', {}, []].forEach((bad) => {
        expect(starFromScore(bad, 'fiery')).toBe(1);
        expect(starFromScore(bad, 'golden')).toBe(1);
      });
    });

    it('gives fiery and golden genuinely different answers for the same reading', () => {
      // v=80 sits in fiery's [72,4]-[85,4.7] segment and golden's [70,3.8]-[85,4.6] segment.
      const fiery = starFromScore(80, 'fiery');
      const golden = starFromScore(80, 'golden');
      expect(fiery).toBeCloseTo(4.4308, 3);
      expect(golden).toBeCloseTo(4.3333, 3);
      expect(fiery).not.toBeCloseTo(golden, 3);
    });

    it('throws for an unrecognised metric rather than silently falling back to fiery', () => {
      expect(() => starFromScore(50, 'bogus')).toThrow();
      expect(() => starFromScore(50, undefined)).toThrow();
    });

    it('throws for a metric string that collides with an Object.prototype member', () => {
      // `ANCHORS[metric]` alone walks the prototype chain: 'toString', 'constructor' and
      // 'hasOwnProperty' all resolve to a truthy non-array value on a plain object, which would
      // defeat a bare truthiness guard and fall through the interpolation loop's empty body to
      // its trailing `return 5` — an unthrown top-of-ramp result for a metric that was never
      // recognised. `Object.hasOwn` is what closes this.
      ['toString', 'constructor', 'hasOwnProperty', '__proto__'].forEach((metric) => {
        expect(() => starFromScore(50, metric)).toThrow();
      });
    });

    describe('the anchor tables are monotonic in both axes', () => {
      Object.entries(ANCHORS).forEach(([metric, anchors]) => {
        it(`${metric}: value and score both strictly increase anchor to anchor`, () => {
          for (let i = 1; i < anchors.length; i += 1) {
            const [prevValue, prevScore] = anchors[i - 1];
            const [value, score] = anchors[i];
            expect(value).toBeGreaterThan(prevValue);
            expect(score).toBeGreaterThan(prevScore);
          }
        });

        it(`${metric}: starFromScore is non-decreasing across the whole 0-100 domain`, () => {
          let prev = starFromScore(0, metric);
          for (let v = 1; v <= 100; v += 1) {
            const cur = starFromScore(v, metric);
            expect(cur).toBeGreaterThanOrEqual(prev);
            prev = cur;
          }
        });
      });
    });
  });

  describe('rampGradientCss', () => {
    it('positions the stops by SCORE, not by index', () => {
      const css = rampGradientCss();
      // (score - 1) / 4 * 100 for each of the eight uneven stops.
      [['#2B3A4B', '0.0%'], ['#34495F', '30.0%'], ['#4F6177', '45.0%'], ['#B0743A', '50.0%'],
        ['#BC7B3B', '55.0%'], ['#E8963F', '72.5%'], ['#F3AA58', '82.5%'], ['#FFC98E', '100.0%']]
        .forEach(([hex, pos]) => expect(css).toContain(`${hex} ${pos}`));
    });

    it('never places the 2.2 stop at its index position', () => {
      // The regression this guards: index positioning puts 2.2 at 14%, 16pp from where it belongs.
      expect(rampGradientCss()).not.toContain('#34495F 14');
    });
  });
});
