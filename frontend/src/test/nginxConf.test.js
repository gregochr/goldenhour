import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describeLogRedaction } from './nginxLogRedaction.js';

/**
 * Pins the parts of the repo-root `nginx.conf` the login/registration series depends on (plan §2 #8
 * and §1 #8, R6).
 *
 * <p>The syntax of the file is CI's `nginx -t` step; this file pins what a syntactically valid file
 * can still get wrong, and which nothing else would notice:
 *
 * <ul>
 *   <li>`navigator.geolocation` rejects in the document while its `Permissions-Policy` says
 *       `geolocation=()` — "Use my location" is dead with no error anywhere. The directive must read
 *       `geolocation=(self)` on EVERY response that sets it.
 *   <li>nginx's `add_header` inheritance: a location that sets ANY header inherits none, so the AASA
 *       block must repeat the whole security set, and must state its own type and cache policy.
 * </ul>
 *
 * <p>Comments are stripped before anything is matched, so prose quoting a directive (the file's own
 * notes do) can neither satisfy nor fail an assertion.
 */
const conf = readFileSync(resolve(process.cwd(), '../nginx.conf'), 'utf8');
const code = conf
  .split('\n')
  .map((line) => line.replace(/^\s*#.*$/, ''))
  .join('\n');

/** The body of `location <selector> { ... }`; the blocks in this file contain no nested braces. */
const block = (selector) => {
  const start = code.indexOf(`location ${selector} {`);
  expect(start, `location ${selector} must exist in nginx.conf`).toBeGreaterThan(-1);
  const open = code.indexOf('{', start);
  const close = code.indexOf('}', open);
  return code.slice(open + 1, close);
};

const directives = (body) =>
  body
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

describeLogRedaction('nginx.conf', code, block('/assets/'));

const AASA = '= /.well-known/apple-app-site-association';
const PERMISSIONS =
  'add_header Permissions-Policy "geolocation=(self), camera=(), microphone=(), payment=(), usb=()" always;';

const SECURITY_HEADERS = [
  'add_header X-Content-Type-Options "nosniff" always;',
  'add_header X-Frame-Options "DENY" always;',
  'add_header Referrer-Policy "strict-origin" always;',
  PERMISSIONS,
  'add_header Cross-Origin-Opener-Policy "same-origin" always;',
  'add_header Content-Security-Policy $csp always;',
  'add_header Cross-Origin-Resource-Policy "same-origin" always;',
];

describe('nginx.conf compression', () => {
  const lines = directives(code);

  it('compresses for a request that came through a proxy, which nginx by default does not', () => {
    expect(lines.filter((l) => l.startsWith('gzip_proxied'))).toEqual(['gzip_proxied any;']);
    expect(lines).toContain('gzip on;');
    expect(lines).toContain('gzip_vary on;');
  });

  it('compresses API JSON and never the SSE streams, which compression would buffer', () => {
    const types = lines.filter((l) => l.startsWith('gzip_types'));
    expect(types).toHaveLength(1);
    expect(types[0]).toContain('application/json');
    expect(types[0]).not.toContain('text/event-stream');
    expect(types[0]).not.toContain('*');
  });
});

describe('nginx.conf permissions policy', () => {
  it('allows geolocation for the page itself, in every Permissions-Policy line', () => {
    const lines = directives(code).filter((l) => l.startsWith('add_header Permissions-Policy'));
    expect(lines).toHaveLength(3);
    for (const line of lines) {
      expect(line).toBe(PERMISSIONS);
    }
  });

  it('never leaves geolocation disabled or open to every origin anywhere', () => {
    expect(code).not.toContain('geolocation=()');
    expect(code).not.toMatch(/geolocation=\(\s*\*/);
    expect(code).not.toContain('geolocation=*');
  });

  it('keeps the other powerful features switched off', () => {
    for (const feature of ['camera=()', 'microphone=()', 'payment=()', 'usb=()']) {
      expect(code.split(feature)).toHaveLength(4);
    }
  });

  it.each(['/assets/', '/', AASA])('sends the policy from location %s', (selector) => {
    expect(directives(block(selector))).toContain(PERMISSIONS);
  });
});

describe('nginx.conf referrer policy', () => {
  it('sends strict-origin on every response block that sets it, and never the broader policy', () => {
    const lines = directives(code).filter((l) => l.startsWith('add_header Referrer-Policy'));
    expect(lines).toHaveLength(3);
    for (const line of lines) {
      expect(line).toBe('add_header Referrer-Policy "strict-origin" always;');
    }
    expect(code).not.toContain('strict-origin-when-cross-origin');
  });

  it('is also set by a meta tag in index.html, for a precached page that replays old headers', () => {
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
    expect(html).toContain('<meta name="referrer" content="strict-origin" />');
  });
});

describe('nginx.conf apple-app-site-association location', () => {
  it('is an exact-match location, so no prefix block (and not the SPA fallback) can answer it', () => {
    expect(code).toContain(`location ${AASA} {`);
    // The only location naming .well-known is the exact one (a `^~` or plain prefix twin is refused).
    expect(code.match(/^\s*location\s[^{]*\.well-known[^{]*\{/gm)).toHaveLength(1);
    expect(code).not.toMatch(/location\s+~/);
  });

  it('serves the file as application/json with revalidation, and nothing else of its own', () => {
    expect(directives(block(AASA))).toEqual([
      'default_type application/json;',
      'add_header Cache-Control "no-cache";',
      ...SECURITY_HEADERS,
    ]);
  });

  it('repeats the full security set the root block repeats, because it inherits none', () => {
    const aasa = directives(block(AASA));
    const root = directives(block('/'));
    for (const header of SECURITY_HEADERS) {
      expect(root).toContain(header);
      expect(aasa).toContain(header);
    }
  });

  it('does not rewrite to index.html, which would answer Apple with HTML', () => {
    expect(block(AASA)).not.toContain('try_files');
    expect(block(AASA)).not.toContain('index.html');
  });

  it('keeps the SPA fallback on the root location, untouched', () => {
    expect(directives(block('/'))).toContain('try_files $uri $uri/ /index.html;');
  });
});

describe('nginx.conf Content-Security-Policy frame-src', () => {
  const csp = (code.match(/set \$csp "([^"]*)"/) ?? [])[1] ?? '';
  const directive = (name) => csp.split(';').map((d) => d.trim()).find((d) => d.startsWith(`${name} `));

  it('allows Turnstile and the in-app guide (G2), and nothing else, to be framed', () => {
    expect(directive('frame-src')).toBe('frame-src https://challenges.cloudflare.com https://photocast.online');
  });

  it('still forbids framing the app itself', () => {
    expect(directive('frame-ancestors')).toBe("frame-ancestors 'none'");
  });
});

describe('nginx.conf enforced strict CSP, CORP and cross-origin isolation', () => {
  const policy = (name) => (code.match(new RegExp(`set \\$${name} "([^"]*)"`)) ?? [])[1] ?? '';
  const directiveMap = (text) =>
    Object.fromEntries(
      text
        .split(';')
        .map((d) => d.trim())
        .filter(Boolean)
        .map((d) => [d.split(' ')[0], d]),
    );
  const enforced = directiveMap(policy('csp'));

  it.each(['/assets/', '/', AASA])('sends CORP and the enforced CSP from location %s', (selector) => {
    const body = directives(block(selector));
    expect(body).toContain('add_header Cross-Origin-Resource-Policy "same-origin" always;');
    expect(body).toContain('add_header Content-Security-Policy $csp always;');
  });

  it('sets the CSP and CORP exactly once per header-setting location', () => {
    const count = (prefix) => directives(code).filter((l) => l.startsWith(prefix)).length;
    expect(count('add_header Content-Security-Policy $csp')).toBe(3);
    expect(count('add_header Cross-Origin-Resource-Policy')).toBe(3);
  });

  it("limits the enforced style-src to 'self': no unsafe-inline, no unsafe-eval", () => {
    expect(enforced['style-src']).toBe("style-src 'self'");
    expect(enforced['style-src']).not.toContain('unsafe-inline');
    expect(enforced['style-src']).not.toContain('unsafe-eval');
  });

  it('has no Report-Only header and no report-only variable left', () => {
    expect(code.toLowerCase()).not.toContain('content-security-policy-report-only');
    expect(code).not.toContain('csp_report_only');
  });

  it('never sets Cross-Origin-Embedder-Policy, in the policy or as a header', () => {
    expect(code.toLowerCase()).not.toContain('cross-origin-embedder-policy');
    expect(policy('csp').toLowerCase()).not.toContain('embedder');
  });
});
