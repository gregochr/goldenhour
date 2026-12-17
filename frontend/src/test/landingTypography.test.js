import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { declarations, landingSheets, parseRules, walk, LANDING } from './landingCss.js';

/**
 * Guards the marketing site's typography rule (Fell F6, docs/engineering/fell-restyle-plan.md): Figtree is the only typeface, as in
 * the app. No second family (the retired serif display face, the retired sans and mono), no monospace, no uppercase, no
 * letter-spaced caps. Reads `landing/` from disk, as `landingNginxConf.test.js` does.
 */
const files = walk(LANDING);
const sheets = landingSheets();

/** Every `font`/`font-family` declaration of the site as {file, selector, value}. */
function fontDeclarations() {
  const out = [];
  for (const { file, css } of sheets) {
    for (const { selector, body } of parseRules(css)) {
      declarations(body).forEach((value, prop) => {
        if (prop === 'font' || prop === 'font-family') out.push({ file, selector, value });
      });
    }
  }
  return out;
}

describe('landing typography (Figtree only)', () => {
  it('finds the landing stylesheets', () => {
    expect(sheets.length).toBeGreaterThan(2);
    expect(sheets.some((s) => s.file.endsWith('photocast.css'))).toBe(true);
  });

  it('defines one family token, Figtree, and no other family', () => {
    const root = parseRules(sheets.find((s) => s.file.endsWith('photocast.css')).css).find((r) => r.selector === ':root');
    const decls = declarations(root.body);
    expect(decls.get('--body')).toMatch(/^'Figtree'/);
    expect([...decls.keys()].filter((k) => /^--(disp|mono|serif|display)$/.test(k))).toEqual([]);
  });

  it('sets a font only through var(--body) (the Figtree token)', () => {
    const offenders = fontDeclarations().filter(({ value }) => !/var\(--body\)/.test(value) && !/^(inherit|italic|normal)$/.test(value));
    expect(offenders).toEqual([]);
  });

  it('names no other family anywhere in the site CSS: no serif, no mono, no retired face', () => {
    const named = sheets.filter(({ css }) => /newsreader|plex|georgia|monospace|ui-monospace|sf-?mono|ui-serif|var\(--(disp|mono|serif)\)/i.test(css));
    expect(named.map((s) => s.file)).toEqual([]);
  });

  it('never uppercases text or tracks letters out', () => {
    const offenders = [];
    for (const { file, css } of sheets) {
      for (const { selector, body } of parseRules(css)) {
        const d = declarations(body);
        if (/uppercase|capitalize/.test(d.get('text-transform') ?? '')) offenders.push(`${file}: ${selector} text-transform`);
        if (/small-caps/.test(`${d.get('font-variant') ?? ''}${d.get('font-variant-caps') ?? ''}`)) offenders.push(`${file}: ${selector} small-caps`);
        const ls = d.get('letter-spacing');
        if (ls && /^\.?\d*\.?\d+em$/.test(ls) && Number.parseFloat(ls) > 0) offenders.push(`${file}: ${selector} positive tracking ${ls}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('has no inline font-family in landing HTML', () => {
    const inline = files.filter((f) => f.endsWith('.html'))
      .filter((f) => /style\s*=\s*"[^"]*font(-family)?\s*:/i.test(readFileSync(f, 'utf8')));
    expect(inline).toEqual([]);
  });

  it('loads Figtree and nothing else from Google Fonts on every styled page', () => {
    const wanted = 'https://fonts.googleapis.com/css2?family=Figtree:ital,wght@0,400..800;1,400..600&display=swap';
    const offenders = [];
    files.filter((f) => f.endsWith('.html')).forEach((f) => {
      const html = readFileSync(f, 'utf8');
      const links = [...html.matchAll(/href="(https:\/\/fonts\.googleapis\.com\/css2[^"]*)"/g)].map((m) => m[1]);
      // A page that loads the site stylesheet loads Figtree exactly once; the guide's redirect stubs load neither.
      const styled = /href="[^"]*photocast\.css"/.test(html);
      const ok = styled ? links.length === 1 && links[0].replace(/&amp;/g, '&') === wanted : links.length === 0;
      if (!ok) offenders.push(f);
    });
    expect(offenders).toEqual([]);
  });

  it('credits Figtree, and no retired typeface, on the acknowledgements page', () => {
    const html = readFileSync(`${LANDING}/acknowledgements.html`, 'utf8');
    expect(html).toContain('Figtree — SIL Open Font License 1.1');
    expect(html).not.toMatch(/Plex|Newsreader/);
  });

  it('keeps the retired Kodachrome vocabulary out of the site CSS, comments included', () => {
    const banned = /newsreader|plex|kodachrome|\bbone\b|\bcoral\b|\bspine\b|--serif|--ink-dim|--ground|--rule|--bone|--coral|#181210|#F2E7D3|#E8593F|#FBF4E6/i;
    const hits = files.filter((f) => /\.(css|md)$/.test(f)).filter((f) => banned.test(readFileSync(f, 'utf8')));
    expect(hits).toEqual([]);
  });
});
