// The controls guard's own scanners (controlsStandard.scan.js): what they see and what they must not.
import { describe, it, expect } from 'vitest';
import { scanJs, scanCss, stripCssComments, compareToAllowlist } from './controlsStandard.scan.js';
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
    expect(scanCss('/* font-size: 7px; border-radius: 3px; @media (pointer: coarse) { */ a{color:red}')).toEqual({});
  });

  it('counts font sizes under 9px in font-size and the font shorthand, px and rem', () => {
    const counts = scanCss(`
      a { font-size: 8.5px; } b { font-size: 9px; } c { font: 600 7px/1.2 mono; } d { font: 12px mono; }
      e { font-size: 0.5rem; } f { font-size: var(--fs-meta); } g { font-family: x; }
    `);
    expect(counts['css-font-under-9']).toBe(3);
  });

  it('counts radii off the token set, and accepts every token', () => {
    const ok = scanCss('a{border-radius:0}b{border-radius:4px}c{border-radius:9px 12px}d{border-radius:999px}'
      + 'e{border-radius:50%}f{border-radius:var(--r-ctl)}g{border-radius:inherit}h{border-radius:4px 4px 0 0 !important}');
    expect(ok).toEqual({});
    const bad = scanCss('a{border-radius:7px}b{border-radius:9px 3px}c{border-radius:9999px}d{border-radius:calc(1px + 2px)}');
    expect(bad['css-radius-off-token']).toBe(4);
  });

  it('does not count the negated form inside a fine-pointer query, but counts a positive any-pointer block', () => {
    const negated = '@media (pointer: fine) and (not (any-pointer: coarse)) { a{} }';
    expect(scanCss(negated)['css-pointer-coarse']).toBeUndefined();
    const positive = '@media (any-pointer: coarse) { b{} }';
    expect(scanCss(positive)['css-pointer-coarse']).toBe(1);
    expect(scanCss(`${negated} ${positive}`)['css-pointer-coarse']).toBe(1);
  });

  it('counts coarse-pointer media blocks', () => {
    const counts = scanCss('@media (pointer: coarse) { a{} } @media (max-width: 639px) { b{} } @media (pointer:coarse){c{}}');
    expect(counts['css-pointer-coarse']).toBe(2);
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
