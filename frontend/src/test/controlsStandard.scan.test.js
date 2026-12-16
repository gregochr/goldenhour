// The controls guard's own scanners (controlsStandard.scan.js): what they see and what they must not.
import { describe, it, expect } from 'vitest';
import {
  scanJs, scanCss, stripCssComments, compareToAllowlist, phaseRank, NIGHT_ISLAND_SELECTORS,
} from './controlsStandard.scan.js';
import { parseTable } from './controlsStandard.allowlist.js';

describe('scanJs', () => {
  it('counts close and disclosure glyphs and arrows in JSX text and string literals', () => {
    const counts = scanJs(`
      const a = () => (<div><span>✕</span>{'▾ ▴'}{\`go → there\`}<b title="▲">x</b></div>);
    `);
    expect(counts).toEqual({ 'close-glyph': 1, 'disclosure-glyph': 3, 'arrow-go': 1 });
  });

  it('never sees comments, line or block, JS or JSX', () => {
    const counts = scanJs(`
      // ✕ ▾ →
      /* ✕ ▾ → text-[7px] */
      const a = () => (<div>{/* ✕ ▾ → */}ok</div>);
    `);
    expect(counts).toEqual({});
  });

  it('decodes entities, so &#10005; and &times; as a whole node are close marks', () => {
    const counts = scanJs('const a = () => (<div><i>&#10005;</i><b>&times;</b><u>&#9662;</u></div>);');
    expect(counts).toEqual({ 'close-glyph': 2, 'disclosure-glyph': 1 });
  });

  it('does not take × as multiplication for a close', () => {
    const counts = scanJs(`
      const a = (n, m) => (<p>{n}×{m} <span>{n}{'×'}{m}</span> 3× cost</p>);
      const b = \`\${2}× cost\`;
    `);
    expect(counts).toEqual({});
  });

  it('takes a lone {\'×\'} in its own element as a close mark', () => {
    expect(scanJs('const a = () => (<button>{\'×\'}</button>);')).toEqual({ 'close-glyph': 1 });
  });

  it('flags a button whose whole text is Close, Close · Esc or Dismiss, and nothing longer', () => {
    const counts = scanJs(`
      const a = () => (<div>
        <button>Close</button><button>  Close · Esc </button><button>Dismiss</button>
        <button>Close the map</button><p>Close</p><button>{'Close'}</button>
        <button><span>Close</span></button>
      </div>);
    `);
    expect(counts['close-text']).toBe(5);
  });

  it('checks literal CloseButton labels and ignores computed ones', () => {
    const counts = scanJs(`
      const a = (x) => (<div>
        <CloseButton label="Close the map" /><CloseButton label="Dismiss note" />
        <CloseButton label="Shut" /><CloseButton label={'Done'} /><CloseButton label={\`Nope \${x}\`} />
        <CloseButton label={\`Close \${x}\`} /><CloseButton label={x} /><CloseButton />
      </div>);
    `);
    expect(counts['close-label']).toBe(3);
  });

  it('flags Tailwind text sizes under 9px in string and template literals only', () => {
    const counts = scanJs(`
      const a = <p className="text-[8px] text-[9px] text-[10px] max-text-[7.5px]">x</p>;
      const b = \`text-[8.5px] \${1}\`;
      // text-[6px]
    `);
    expect(counts['css-font-under-9']).toBe(2);
  });
});

describe('scanCss', () => {
  it('strips block comments', () => {
    expect(stripCssComments('a{/* font-size: 7px; */color:red}')).toBe('a{color:red}');
    expect(scanCss('/* font-size: 7px; border-radius: 3px; @media (pointer: coarse) { */ a{color:inherit}')).toEqual({});
  });

  it('counts font sizes under 9px in font-size and the font shorthand, px and rem', () => {
    const counts = scanCss(`
      a { font-size: 8.5px; } b { font-size: 9px; } c { font: 600 7px/1.2 mono; } d { font: 12px mono; }
      e { font-size: 0.5rem; } f { font-size: var(--fs-meta); } g { font-family: x; }
    `);
    expect(counts['css-font-under-9']).toBe(3);
  });

  it('counts radii off the token set, and accepts every token', () => {
    const ok = scanCss('a{border-radius:0}b{border-radius:4px}c{border-radius:12px 16px 18px}d{border-radius:999px}'
      + 'e{border-radius:50%}f{border-radius:var(--r-ctl)}g{border-radius:inherit}h{border-radius:4px 4px 0 0 !important}');
    expect(ok).toEqual({});
    const bad = scanCss('a{border-radius:7px}b{border-radius:9px 3px}c{border-radius:9999px}d{border-radius:calc(1px + 2px)}');
    expect(bad['css-radius-off-token']).toBe(4);
  });

  it('rejects the old 9px control radius: the scale is 4, 12, 16, 18 and the pill', () => {
    expect(scanCss('a{border-radius:9px}')['css-radius-off-token']).toBe(1);
    expect(scanCss('a{border-radius:9px;border-radius:12px}')['css-radius-off-token']).toBe(1);
  });

  it('does not count the negated form inside a fine-pointer query, but counts a positive any-pointer block', () => {
    const negated = '@media (pointer: fine) and (not (any-pointer: coarse)) { a{} }';
    expect(scanCss(negated)['css-pointer-coarse']).toBeUndefined();
    const positive = '@media (any-pointer: coarse) { b{} }';
    expect(scanCss(positive)['css-pointer-coarse']).toBe(1);
    expect(scanCss(`${negated} ${positive}`)['css-pointer-coarse']).toBe(1);
  });

  it('counts a px font-size under 18 that is off the scale, and lets the scale and display sizes through', () => {
    const counts = scanCss('a{font-size:12px} b{font-size: 15px} c{font-size:10.5px} d{font:600 11.5px/1.2 x}'
      + ' e{font-size:9px} f{font-size:10px} g{font-size:12.5px} h{font-size:13px} i{font-size:14px}'
      + ' j{font-size:16px} k{font-size:20px} l{font-size:1.5rem} m{font-size:11px}');
    expect(counts['css-font-off-scale']).toBe(4);
  });

  it('skips calc() and var() reads with no px fallback, but an off-scale var() fallback is a hit', () => {
    const none = scanCss('b{font-size:calc(1rem - 3px)} c{font-size:var(--fs-meta)} d{font-size:var(--side-val, 11px)}');
    expect(none['css-font-off-scale']).toBeUndefined();
    const hits = scanCss('a{font-size:var(--side-val, 10.5px)} d{font-size: var(--a, var(--b, 15px))}');
    expect(hits['css-font-off-scale']).toBe(2);
  });

  it('reads a var() fallback written with extra spaces', () => {
    const spaced = scanCss('a{font-size:var( --x ,  10.5px )} b{font-size:var(--y ,   13px  )}');
    expect(spaced['css-font-off-scale']).toBe(1);
  });

  it('lists every 9px font size: plain, in a var() fallback and in the font shorthand, never 19px or 0.9em', () => {
    const counts = scanCss('a{font-size:9px} b{font-size:var(--side-k, 9px)} c{font:600 9px/1.2 x}'
      + ' d{font-size:19px} e{font-size:90%} f{font-size:10px} g{font-size:9px !important}');
    expect(counts['css-font-9']).toBe(4);
    expect(counts['css-font-off-scale']).toBeUndefined();
  });

  it('counts coarse-pointer media blocks', () => {
    const counts = scanCss('@media (pointer: coarse) { a{} } @media (max-width: 639px) { b{} } @media (pointer:coarse){c{}}');
    expect(counts['css-pointer-coarse']).toBe(2);
  });
});

describe('scanJs: the type and radius scale (U5)', () => {
  it('counts a text-[Npx] under 18, with variant prefixes, in strings and templates', () => {
    const counts = scanJs(`
      const a = 'text-[13px] sm:text-[12.5px] md:max-[639px]:text-[10px]';
      const b = (x) => \`font-mono text-[11px] \${x}\`;
    `);
    expect(counts['jsx-font-off-scale']).toBe(4);
  });

  it('lets display sizes, the named scale and non-size text- utilities through', () => {
    const counts = scanJs(`
      const a = 'text-[18px] sm:text-[25px] text-meta text-row text-ctl text-plex-text-muted text-[var(--x)] text-[#fff]';
    `);
    expect(counts['jsx-font-off-scale']).toBeUndefined();
  });

  it('does not count a text-[Npx] that is only a suffix of another class, or in a comment', () => {
    const counts = scanJs(`
      // text-[13px]
      const a = 'context-[13px] my-text-[13px]';
    `);
    expect(counts['jsx-font-off-scale']).toBeUndefined();
  });

  it('counts a rounded-[Npx] with or without a side, and lets inherit, var() and names through', () => {
    const counts = scanJs(`
      const a = 'rounded-[10px] rounded-t-[5px] rounded-tl-[2.5px] sm:rounded-[3px]';
      const b = 'rounded-[inherit] rounded-[var(--r-ctl)] rounded-ctl rounded-badge rounded-full rounded-[50%]';
    `);
    expect(counts['jsx-radius-off-token']).toBe(4);
  });

  it('counts rounded-xs, 3xl and 4xl with and without a side, and nothing on the scale', () => {
    const counts = scanJs(`
      const a = 'rounded-xs rounded-t-xs sm:rounded-xs rounded-3xl rounded-b-4xl';
      const b = \`size-2 rounded-xs \${x}\`;
      const c = 'rounded-sm rounded-badge rounded-xsl rounded-lg rounded-2xl rounded-3xls';
    `);
    expect(counts['jsx-radius-named-off-scale']).toBe(6);
  });

  it('counts an @apply of an off-scale named radius in a stylesheet', () => {
    const counts = scanCss('.a { @apply p-2 rounded-3xl border; } .b { @apply rounded-xs; } .c { @apply rounded-xl; }');
    expect(counts['css-radius-named-off-scale']).toBe(2);
  });

  it('counts literal fontSize and borderRadius properties that are off the scale', () => {
    const counts = scanJs(`
      const a = { fontSize: '10.5px', borderRadius: '7px' };
      const b = { fontSize: 15, borderRadius: 5, 'fontSize': '12px' };
      const c = { fontSize: \`17px\`, borderRadius: '2px' };
    `);
    expect(counts['jsx-inline-size']).toBe(7);
  });

  it('lets on-scale and dynamic inline sizes through', () => {
    const counts = scanJs(`
      const a = { fontSize: '10px', fontSize2: 3, borderRadius: '50%' };
      const b = { fontSize: 12.5, borderRadius: '999px', fontSize: 'var(--fs-meta)', borderRadius: 'var(--r-ctl)' };
      const c = (n) => ({ fontSize: n, borderRadius: \`\${n}px\`, fontSize: inherit, [fontSize]: '3px' });
      const d = { borderRadius: 16, borderRadius: '12px', borderRadius: 4, borderRadius: 0, borderRadius: 'inherit' };
      const e = <text fontSize="10" x="1">t</text>;
    `);
    expect(counts['jsx-inline-size']).toBeUndefined();
  });
});

describe('scanJs: units, ternaries and the length: hint (U5 review)', () => {
  it('counts rem and em text sizes under 18px and the length: hint, and lets large ones through', () => {
    const counts = scanJs(`
      const a = 'text-[0.8rem] text-[0.75em] text-[length:13px] text-[length:0.7rem] sm:text-[1rem]';
      const b = 'text-[1.5rem] text-[length:20px] text-[2em]';
    `);
    expect(counts['jsx-font-off-scale']).toBe(5);
  });

  it('counts rem and em radii, with sides', () => {
    const counts = scanJs(`const a = 'rounded-[0.5rem] rounded-tl-[0.25em] rounded-[length:4px] rounded-ctl';`);
    expect(counts['jsx-radius-off-token']).toBe(3);
  });

  it('checks both branches of a conditional and a logical value for inline sizes', () => {
    const counts = scanJs(`
      const a = (x) => ({ fontSize: x ? '10.5px' : '13px', borderRadius: x ? 5 : 16 });
      const b = (x) => ({ fontSize: x && '12px', borderRadius: x || '7px' });
      const c = (x) => ({ fontSize: x ? (x > 1 ? '14px' : '15px') : 11 });
    `);
    // 10.5, 5, 12, 7 and 15 are off the scale; 13, 16, 14 and 11 are on it.
    expect(counts['jsx-inline-size']).toBe(5);
  });

  it('lets a conditional whose branches are all on the scale or dynamic through', () => {
    const counts = scanJs('const a = (x, y) => ({ fontSize: x ? 10 : y, borderRadius: x ? \'50%\' : \'var(--r-ctl)\' });');
    expect(counts['jsx-inline-size']).toBeUndefined();
  });
});

describe('scanJs: the Fell type rules (F1)', () => {
  it('counts font-mono, font-serif and uppercase in class strings, templates and behind variants', () => {
    const counts = scanJs(`
      const a = 'font-mono text-meta';
      const b = \`font-serif \${x} text-xl\`;
      const c = 'sm:uppercase tracking-wide max-[639px]:font-mono';
      const d = ['uppercase', cond && 'text-kicker uppercase'];
    `);
    expect(counts['class-font-mono']).toBe(2);
    expect(counts['class-font-serif']).toBe(1);
    expect(counts['class-uppercase']).toBe(3);
  });

  it('never takes prose that says the word, a comment or a longer class name for a hit', () => {
    const counts = scanJs(`
      // font-mono uppercase
      const rule = { label: 'One uppercase letter' };
      const other = 'not-uppercase text-meta font-monospace';
      const jsx = <p>Use an uppercase letter</p>;
    `);
    expect(counts['class-font-mono']).toBeUndefined();
    expect(counts['class-font-serif']).toBeUndefined();
    expect(counts['class-uppercase']).toBeUndefined();
  });
});

describe('scanCss: the Fell type rules (F1)', () => {
  it('counts text-transform: uppercase and reads of the deleted font tokens, outside comments', () => {
    const counts = scanCss(`
      /* text-transform: uppercase; var(--font-mono) */
      .a { text-transform: uppercase; }
      .b { text-transform:uppercase }
      .c { font-family: var(--font-mono); }
      .d { font-family: var(--font-serif); }
      .e { text-transform: none; font-family: var(--font-sans); }
    `);
    expect(counts['css-text-transform-uppercase']).toBe(2);
    expect(counts['css-font-mono-var']).toBe(2);
  });
});

describe('scanJs: the Fell type rules, second pass', () => {
  it('counts italic as a class and a plain-word class list such as "flex uppercase"', () => {
    const counts = scanJs(`
      const a = 'flex uppercase';
      const b = 'italic text-row';
      const c = 'block italic';
      const d = 'not-italic';
    `);
    expect(counts['class-uppercase']).toBe(1);
    expect(counts['class-italic']).toBe(2);
  });

  it('still lets prose say the words', () => {
    const counts = scanJs(`const a = 'One uppercase letter'; const b = 'An italic note';`);
    expect(counts['class-uppercase']).toBeUndefined();
    expect(counts['class-italic']).toBeUndefined();
  });

  it('counts inline textTransform, small caps, italic and font families', () => {
    const counts = scanJs(`
      const a = { textTransform: 'uppercase' };
      const b = { textTransform: 'none', fontVariant: 'small-caps', fontVariantCaps: 'all-small-caps' };
      const c = { fontStyle: 'italic', fontFamily: 'ui-monospace, monospace' };
      const d = { fontFamily: 'Figtree, sans-serif', fontStyle: 'normal' };
    `);
    expect(counts['jsx-inline-uppercase']).toBe(1);
    expect(counts['jsx-inline-small-caps']).toBe(2);
    expect(counts['jsx-inline-italic']).toBe(1);
    expect(counts['jsx-inline-font-family']).toBe(1);
  });
});

describe('scanCss: the Fell type rules, second pass', () => {
  it('counts italic, small caps, @apply of the forbidden utilities and monospace or serif families', () => {
    const counts = scanCss(`
      /* font-style: italic; */
      .a { font-style: italic; }
      .b { font-style: oblique 10deg; }
      .c { font-style: normal; }
      .d { font-variant: small-caps; }
      .e { font-variant-caps: all-small-caps; }
      .f { font-variant-numeric: tabular-nums; }
      .g { @apply uppercase tracking-wide; }
      .h { @apply font-mono sm:italic text-meta; }
      .i { font-family: 'IBM Plex Mono', ui-monospace, monospace; }
      .j { font-family: Newsreader, Georgia, serif; }
      .k { font-family: var(--font-sans), system-ui, sans-serif; }
    `);
    expect(counts['css-font-style-italic']).toBe(2);
    expect(counts['css-small-caps']).toBe(2);
    expect(counts['css-apply-type']).toBe(3);
    expect(counts['css-font-family-forbidden']).toBe(2);
  });
});

describe('scanCss: the light theme blocks (F4b)', () => {
  const ISLAND = NIGHT_ISLAND_SELECTORS.join(',\n');

  it('lets the light block and the island block hold colour tokens, shadows, basemap filters and color-scheme', () => {
    const counts = scanCss(`
      :root[data-theme="light"] { color-scheme: light; --color-bg: #F2F5F8; --shadow-card: 0 1px 2px rgba(0,0,0,.1); --basemap-filter: saturate(.4); }
      ${ISLAND} { color-scheme: dark; --color-bg: #0E141B; --shadow-card: none; }
    `);
    expect(counts['light-block-content'] ?? 0).toBe(0);
    expect(counts['colour-literal'] ?? 0).toBe(0);
    expect(counts['data-theme-selector'] ?? 0).toBe(0);
  });

  it('counts a rule property, or a nested rule, inside the light block or the island block', () => {
    expect(scanCss(':root[data-theme="light"] { --color-bg: #fff; padding: 4px; }')['light-block-content']).toBe(1);
    expect(scanCss(`${ISLAND} { --color-bg: #fff; background: red; }`)['light-block-content']).toBe(1);
    expect(scanCss(':root[data-theme="light"] { --color-bg: #fff; .a { color: red } }')['light-block-content']).toBeGreaterThan(0);
  });

  it('counts a [data-theme] selector anywhere else, and a colour literal outside the blocks', () => {
    const counts = scanCss(`
      :root[data-theme="light"] .wf-card { background: #fff; }
      [data-theme='light'] .b { color: var(--color-ink); }
    `);
    expect(counts['data-theme-selector']).toBe(2);
    expect(counts['colour-literal']).toBe(1);
  });

  it('does not sanction a third island or a wider island scope', () => {
    expect(scanCss(':root[data-theme="light"] .wf-card { --color-bg: #fff; }')['data-theme-selector']).toBe(1);
    expect(scanCss(':root[data-theme="light"] .wf-map-tab[data-map-surface="night"] { --color-bg: #fff; }')['data-theme-selector']).toBe(1);
  });

  it('honours the light and island blocks in index.css only: the same text in another stylesheet is all violations', () => {
    const block = ':root[data-theme="light"] { color-scheme: light; --color-bg: #F2F5F8; }';
    expect(scanCss(block, 'index.css')['light-block-content'] ?? 0).toBe(0);
    expect(scanCss(block, 'src/components/Other.css')['data-theme-selector']).toBe(1);
    expect(scanCss(block, 'src/components/Other.css')['colour-literal']).toBeGreaterThan(0);
    expect(scanCss(`${ISLAND} { --color-bg: #0E141B; }`, 'Other.css')['data-theme-selector']).toBeGreaterThan(0);
    // `@theme` stays honoured anywhere.
    expect(scanCss('@theme static { --color-bg: #0E141B; }', 'Other.css')['colour-literal'] ?? 0).toBe(0);
  });

  it('allows --opacity-* in a light block, and nothing else that is not a token', () => {
    expect(scanCss(':root[data-theme="light"] { --opacity-away: 1; }')['light-block-content'] ?? 0).toBe(0);
    expect(scanCss(':root[data-theme="light"] { opacity: 1; }')['light-block-content']).toBe(1);
  });

  it('counts prefers-color-scheme in a stylesheet or a JS string, and a Tailwind dark: variant, never in a comment', () => {
    expect(scanCss('@media (prefers-color-scheme: light) { .a { color: var(--color-ink); } }')['prefers-color-scheme']).toBe(1);
    expect(scanCss('/* prefers-color-scheme */ .a { color: var(--color-ink); }')['prefers-color-scheme'] ?? 0).toBe(0);
    expect(scanJs("const q = window.matchMedia('(prefers-color-scheme: light)');")['prefers-color-scheme']).toBe(1);
    expect(scanJs('const c = "bg-white dark:bg-black";')['prefers-color-scheme']).toBe(1);
    expect(scanJs('const c = `p-2 hover:dark:text-ink`;')['prefers-color-scheme']).toBe(1);
    expect(scanJs('// prefers-color-scheme\nconst a = 1;')['prefers-color-scheme'] ?? 0).toBe(0);
    expect(scanJs("const c = 'dark mode';")['prefers-color-scheme'] ?? 0).toBe(0);
  });

  it('counts a [data-theme in a JS string or template, and not in a comment', () => {
    expect(scanJs("const a = ':root[data-theme=\"light\"] .x';")['data-theme-selector']).toBe(1);
    expect(scanJs('const a = `[data-theme="light"] .x`;')['data-theme-selector']).toBe(1);
    expect(scanJs('// [data-theme="light"]\nconst a = 1;')['data-theme-selector'] ?? 0).toBe(0);
  });
});

describe('compareToAllowlist', () => {
  const entry = (over = {}) => ({ file: 'a.jsx', rule: 'close-glyph', count: 2, reason: 'U2: close', ...over });

  it('passes when the counts match exactly', () => {
    expect(compareToAllowlist({ 'a.jsx': { 'close-glyph': 2 } }, [entry()], 1)).toEqual([]);
  });

  it('fails above the entry, and a file with no entry is allowed none', () => {
    const above = compareToAllowlist({ 'a.jsx': { 'close-glyph': 3 } }, [entry()], 1);
    expect(above[0]).toContain('a.jsx [close-glyph]: found 3, allowed 2');
    const missing = compareToAllowlist({ 'b.jsx': { 'arrow-go': 1 } }, [], 1);
    expect(missing[0]).toContain('b.jsx [arrow-go]: found 1, allowed 0');
  });

  it('fails BELOW the entry, and says to lower it', () => {
    const below = compareToAllowlist({ 'a.jsx': { 'close-glyph': 1 } }, [entry()], 1);
    expect(below[0]).toContain('found 1, allowed 2');
    expect(below[0]).toContain('lower the entry');
    expect(compareToAllowlist({}, [entry()], 1)[0]).toContain('found 0, allowed 2');
  });

  it('requires a reason, once per file and rule', () => {
    const found = { 'a.jsx': { 'close-glyph': 2 } };
    expect(compareToAllowlist(found, [entry({ reason: '' })], 1)[0]).toContain('no reason');
    expect(compareToAllowlist(found, [entry({ reason: undefined })], 1)[0]).toContain('no reason');
    expect(compareToAllowlist(found, [entry(), entry()], 1).join(' ')).toContain('listed twice');
  });

  it('fails a reason whose phase has arrived, and lets later and principled ones stand', () => {
    const found = { 'a.jsx': { 'close-glyph': 2 } };
    expect(compareToAllowlist(found, [entry({ reason: 'U2: close' })], 2)[0]).toContain('belongs to phase U2');
    expect(compareToAllowlist(found, [entry({ reason: 'U1: close' })], 2)[0]).toContain('belongs to phase U1');
    expect(compareToAllowlist(found, [entry({ reason: 'U3: disclosure' })], 2)).toEqual([]);
    expect(compareToAllowlist(found, [entry({ reason: 'chip remove, C5' })], 4)).toEqual([]);
  });
});

describe('the colour rules (Fell F2c)', () => {
  it('skips a literal in a comment, line, block or JSX', () => {
    const counts = scanJs(`
      // #fff rgba(0,0,0,.5) text-red-400
      /* #EDF2F7 bg-white */
      const a = () => (<div>{/* #fff */}ok</div>);
    `);
    expect(counts).toEqual({});
  });

  it('counts a hex or colour function in a JSX attribute, a string and a template', () => {
    expect(scanJs('const a = () => (<path fill="#fff" stroke="rgb(1 2 3)" />);')).toEqual({ 'colour-literal': 2 });
    expect(scanJs("const a = ['#FFAA00', '#abcd', 'hsl(10, 20%, 30%)', 'oklch(.7 .1 200)'];"))
      .toEqual({ 'colour-literal': 4 });
    expect(scanJs('const a = (x) => `rgba(${x},0,0,.5)`;')).toEqual({ 'colour-literal': 1 });
    expect(scanJs('const a = `box-shadow: 0 0 4px rgba(0,0,0,.4)`;')).toEqual({ 'colour-literal': 1 });
  });

  it('does not take a hash route, a PR number or a token read for a colour', () => {
    const counts = scanJs(`
      const a = ['#manage', '#map/tonight', 'PR #2251', '#12', 'var(--color-ink)',
        'color-mix(in oklch, var(--color-tide) 20%, transparent)'];
    `);
    expect(counts).toEqual({});
  });

  it('counts a default-palette utility in a string, with variants, opacity and arbitrary text', () => {
    const counts = scanJs(`
      const a = 'text-red-400 hover:bg-white/8 sm:!border-indigo-500/50 fill-black/28 bg-gray-900 text-white';
      const b = \`from-amber-300 \${x} accent-green-500\`;
    `);
    expect(counts).toEqual({ 'tw-palette-colour': 8 });
  });

  it('lets a token utility, an arbitrary token read and a bare keyword through', () => {
    const counts = scanJs(`
      const a = 'text-danger bg-ink-2 border-line text-ok/50 bg-wash fill-shade/30 bg-transparent text-current';
      const b = 'bg-[color-mix(in_srgb,var(--color-ink)_5%,transparent)] border-[var(--color-edge)] text-white-ish';
    `);
    expect(counts).toEqual({});
  });

  it('counts a hex, colour function and named colour in CSS, outside the theme blocks only', () => {
    const css = `
      @theme { --color-a: #fff; --color-b: rgba(0,0,0,.5); }
      @theme static { --color-c: oklch(0.7 0.1 200); --color-d: #123456; }
      .x { color: #EDF2F7; background: rgba(0, 0, 0, 0.4); border-color: hsl(10 20% 30%); }
      .y { background: linear-gradient(red, color-mix(in oklch, white 10%, var(--color-ink))); fill: Black; }
    `;
    expect(scanCss(css)).toEqual({ 'colour-literal': 6 });
  });

  it('skips a literal in a CSS comment and lets transparent, currentColor and inherit through', () => {
    const css = `
      /* #fff rgba(0,0,0,.5) white */
      .x { color: inherit; background: transparent; border-color: currentColor; fill: var(--color-red); }
      .z::after { content: "red"; }
    `;
    expect(scanCss(css)).toEqual({});
  });

  it('counts a --color-* declaration outside a theme block, and a palette utility in @apply', () => {
    const css = `
      @theme { --color-ink: #EDF2F7; }
      :root { --color-ink-3: var(--color-ink-2); }
      .btn { @apply px-2 text-gray-900 hover:bg-white/10; }
    `;
    expect(scanCss(css)).toEqual({ 'colour-literal': 1, 'tw-palette-colour': 2 });
  });
});

describe('the colour rules close the digit-only and named-colour bypasses (F2c review)', () => {
  it('counts a digit-only hex in a colour attribute, a style prop, a Tailwind arbitrary value and a canvas call', () => {
    expect(scanJs('const a = () => (<path fill="#000" stroke="#333" stopColor="#1234" color={"#111"} />);'))
      .toEqual({ 'colour-literal': 4 });
    expect(scanJs("const s = { color: '#000', fillColor: '#333', boxShadow: '0 0 4px #1234', background: '#555' };"))
      .toEqual({ 'colour-literal': 4 });
    expect(scanJs("const c = 'bg-[#000] hover:text-[#333] shadow-[0_0_4px_#1234] [color:#444]';"))
      .toEqual({ 'colour-literal': 4 });
    expect(scanJs("ctx.fillStyle = '#000'; ctx.strokeStyle = '#333'; g.addColorStop(0, '#123');"))
      .toEqual({ 'colour-literal': 3 });
  });

  it('does not count a #123 reference in prose or outside a colour position', () => {
    expect(scanJs("const a = 'Fixed in #123 and #2251'; const b = { title: '#123', id: '#1234' }; const c = '[#123]';"))
      .toEqual({});
    expect(scanJs('const a = () => (<a href="#123" id="#1234" data-x="#000">#123</a>);')).toEqual({});
  });

  it('counts a named colour in a colour attribute, a style prop and a Tailwind arbitrary value', () => {
    expect(scanJs('const a = () => (<path fill="white" stroke="red" stopColor="black" />);')).toEqual({ 'colour-literal': 3 });
    expect(scanJs("const s = { color: 'white', border: '1px solid red', background: 'linear-gradient(blue, var(--x))' };"))
      .toEqual({ 'colour-literal': 3 });
    expect(scanJs("const c = 'text-[red] bg-[color:white] hover:border-[Black]';")).toEqual({ 'colour-literal': 3 });
  });

  it('lets none, transparent, currentColor, inherit and a token through in those positions', () => {
    expect(scanJs(`
      const a = () => (<path fill="none" stroke="currentColor" stopColor="var(--color-ink)" color="inherit" />);
      const s = { color: 'inherit', background: 'transparent', fill: 'var(--color-ink)', borderColor: 'currentColor' };
      const c = 'text-[var(--color-ink)] bg-[color-mix(in_srgb,var(--color-ink)_5%,transparent)]';
    `)).toEqual({});
  });

  it('counts a fallback literal inside var(), in a string and in CSS', () => {
    expect(scanJs("const a = 'var(--color-home, #ff0000) var(--x, red)';")).toEqual({ 'colour-literal': 2 });
    expect(scanCss('.a { color: var(--color-ink, #ff0000); border-color: var(--x, red); fill: var(--y, #000); }'))
      .toEqual({ 'colour-literal': 3 });
    expect(scanCss('.a { color: var(--color-ink, var(--color-ink-2)); }')).toEqual({});
  });

  it('counts #000 anywhere in a stylesheet outside a theme block, and a hex inside @apply arbitrary values', () => {
    expect(scanCss('.a { background: #000; box-shadow: 0 0 4px #1234; border: 1px solid #333; }'))
      .toEqual({ 'colour-literal': 3 });
    expect(scanCss('@theme { --color-a: #000; } .a { @apply bg-[#000] text-[red]; }')).toEqual({ 'colour-literal': 2 });
    expect(scanCss('.a { background: url(#grad); }')).toEqual({});
  });
});

describe('phaseRank and the F series', () => {
  it('reads a letter suffix as the same phase, so an F3 entry fails at F3a', () => {
    expect(phaseRank('F3a')).toBe(phaseRank('F3'));
    expect(phaseRank('F2c')).toBe(phaseRank('F2'));
    expect(phaseRank('F3A')).toBeNull();
    const found = { 'a.js': { 'colour-literal': 2 } };
    const entry = { file: 'a.js', rule: 'colour-literal', count: 2, reason: 'F3: the ramp moves' };
    expect(compareToAllowlist(found, [entry], 'F2c')).toEqual([]);
    expect(compareToAllowlist(found, [entry], 'F3a')[0]).toContain('belongs to phase F3');
    const sub = { ...entry, reason: 'F3b: later' };
    expect(compareToAllowlist(found, [sub], 'F3a')[0]).toContain('belongs to phase F3b');
  });

  it('throws when CURRENT_PHASE is not a phase label', () => {
    expect(() => compareToAllowlist({}, [], 'F')).toThrow('not a phase label');
    expect(() => compareToAllowlist({}, [], 'phase 2')).toThrow('not a phase label');
    expect(() => compareToAllowlist({}, [], undefined)).toThrow('not a phase label');
  });

  it('orders U before F and reads a bare number as a U phase', () => {
    expect(phaseRank('U6')).toBeLessThan(phaseRank('F2'));
    expect(phaseRank('F2')).toBeLessThan(phaseRank('F3'));
    expect(phaseRank(3)).toBe(3);
    expect(phaseRank('nonsense')).toBeNull();
  });

  it('fails an F3 entry once the phase reaches F3, and lets it stand before', () => {
    const found = { 'a.js': { 'colour-literal': 2 } };
    const entry = { file: 'a.js', rule: 'colour-literal', count: 2, reason: 'F3: the ramp moves' };
    expect(compareToAllowlist(found, [entry], 'F2')).toEqual([]);
    expect(compareToAllowlist(found, [entry], 'F3')[0]).toContain('belongs to phase F3');
    expect(compareToAllowlist(found, [entry], 'F4')[0]).toContain('belongs to phase F3');
  });

  it('fails a U entry once any F phase has begun', () => {
    const found = { 'a.js': { 'colour-literal': 2 } };
    const entry = { file: 'a.js', rule: 'colour-literal', count: 2, reason: 'U6: old' };
    expect(compareToAllowlist(found, [entry], 'F2')[0]).toContain('belongs to phase U6');
  });
});

describe('parseTable', () => {
  it('parses a line into an entry and skips blank lines', () => {
    expect(parseTable('\na.jsx | close-glyph | 2 | U2: close\n\n')).toEqual([
      { file: 'a.jsx', rule: 'close-glyph', count: 2, reason: 'U2: close' },
    ]);
  });

  it('rejects a line without exactly four fields', () => {
    expect(() => parseTable('a.jsx | close-glyph | 2')).toThrow('Malformed allowlist line');
  });

  it('rejects a count that is not an integer', () => {
    expect(() => parseTable('a.jsx | close-glyph | two | reason')).toThrow('Malformed allowlist count');
  });
});

describe('scanJs on pathological input', () => {
  it('scans a long run of unclosed arbitrary-value openers in linear time', () => {
    const source = `const a = "${'-[a:'.repeat(20000)}";\nconst b = "${'x-'.repeat(20000)}";`;
    const start = Date.now();
    scanJs(source);
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it('still finds a digit-only hex in an arbitrary value', () => {
    expect(scanJs('const a = <div className="bg-[#000] [color:#333]" />;')).toMatchObject({ 'colour-literal': 2 });
  });
});
