"""Turns the site's three Kodachrome stylesheets into Fell: tokens renamed by role and re-valued (dark default,
light by prefers-color-scheme), Figtree only, no uppercase or tracked labels. Selectors, layout and behaviour are
kept; only typography, colour and finish change. Run against a COPY of landing/."""
import re, sys, pathlib

root = pathlib.Path(sys.argv[1])
MISS=[]
def R(css,a,b):
    if a not in css: MISS.append(a[:70])
    return css.replace(a,b)
def RS(pat,rep,css,**k):
    n=len(re.findall(pat,css,flags=k.get('flags',0)))
    if not n: MISS.append('re:'+pat[:60])
    return re.sub(pat,rep,css,**k)

TOKENS = """:root{
--body:'Figtree',ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif;
/* Fell, dark (the default; matches the app's --color-* tokens) */
--bg:#0E141B;--panel:#121A22;--surface:#172029;--chip:#1F2A36;
--ink:#EDF2F7;--ink-2:#A9B6C5;--ink-3:#93A1B2;
--line:#26323F;--line-2:#33414F;--edge:#64768B;
--on:#EDF2F7;--on-ink:#0E141B;--on-hover:#FFFFFF;--focus:#8DB4FF;
/* "worth going" is the only warm colour; the three example verdicts */
--worth:#FFB35C;--worth-wash:rgba(242,169,75,.14);--maybe:#C8D1DC;--standdown:#A9B6C5;
--hatch:rgba(169,182,197,.22);--danger:#FF7B72;
--shadow:none;--scrim:rgba(8,12,17,.94);--yours:#C9A0E8;
--r:12px;--r-lg:18px
}
@media (prefers-color-scheme:light){:root{
--bg:#F2F5F8;--panel:#E9EEF3;--surface:#FFFFFF;--chip:#E5EAF0;
--ink:#132030;--ink-2:#4A5A6D;--ink-3:#5A697B;
--line:#D6DDE5;--line-2:#C3CCD6;--edge:#6F8095;
--on:#132030;--on-ink:#FFFFFF;--on-hover:#26364A;--focus:#2A64D6;
--worth:#A14A0A;--worth-wash:rgba(154,82,8,.12);--maybe:#4A5A6D;--standdown:#4A5A6D;
--hatch:rgba(74,90,109,.18);--danger:#B3261E;
--shadow:0 1px 2px rgba(19,32,48,.06),0 8px 24px rgba(19,32,48,.08);--scrim:rgba(19,32,48,.92);--yours:#7A4FB5;
}}"""

RENAME = [('--ground-2', '--panel'), ('--ground', '--bg'), ('--card-2', '--chip'), ('--card', '--surface'),
          ('--ink-soft', '--ink-2'), ('--ink-dim', '--ink-3'), ('--rule-2', '--line-2'), ('--rule', '--line'),
          ('--brand-hi', '--on-hover'), ('--brand', '--on'), ('--go-wash', '--worth-wash'), ('--maybe-wash', '--chip'),
          ('var(--go)', 'var(--worth)'), ('var(--poor)', 'var(--danger)'), ('var(--bone)', 'var(--ink)'),
          ('var(--disp)', 'var(--body)'), ('var(--mono)', 'var(--body)')]

def mono_size(px):  # a mono label at px becomes a readable Figtree label
    return 14 if px >= 12 else 13.5 if px >= 11 else 13

def fix_rule(body):
    """One declaration block. Labels that were mono caps become sentence-case Figtree at 600."""
    was_mono = 'var(--mono)' in body
    was_disp = 'var(--disp)' in body
    if was_mono:
        body = re.sub(r'font-size:(\d+(?:\.\d+)?)px', lambda m: f'font-size:{mono_size(float(m.group(1)))}px', body)
        body = re.sub(r'font:(\d{3}) (\d+(?:\.\d+)?)px var\(--mono\)', lambda m: f'font:700 {mono_size(float(m.group(2)))}px var(--body)', body)
        if 'font-weight' not in body and 'font:' not in body:
            body += ';font-weight:600'
        if 'font-variant-numeric' not in body:
            body += ';font-variant-numeric:tabular-nums'
    if was_disp and 'font-weight:500' in body:
        body = body.replace('font-weight:500', 'font-weight:800')
    body = re.sub(r';?text-transform:uppercase', '', body)
    body = re.sub(r'letter-spacing:\.\d+em', 'letter-spacing:0', body)
    return body

def transform(css):
    # rule bodies first (needs the old var names to spot mono/disp)
    css = RS(r'\{([^{}]*)\}', lambda m: '{' + fix_rule(m.group(1)) + '}', css)
    for a, b in RENAME:
        css = R(css, a, b)
    css = R(css, 'outline:2px solid var(--on)', 'outline:3px solid var(--focus)')
    return css

# ---------- photocast.css ----------
p = root / 'photocast.css'
css = p.read_text()
css = R(css, """/* TYPOGRAPHY RULE: Newsreader is for headings (h1-h3), the PhotoCast wordmark and the hero's one italic tagline.
   Every sentence you read is IBM Plex Sans. Guarded by frontend/src/test/landingTypography.test.js. */""",
"""/* TYPOGRAPHY RULE (Fell): Figtree for everything, as in the app. Headings 800, labels 600 in sentence case,
   no monospace, no uppercase, no letter-spaced caps. The hero's one italic tagline is Figtree italic.
   Guarded by frontend/src/test/landingTypography.test.js (update it with this change). */""")
css = R(css, """   Tokens are the app's own @theme (frontend/src/index.css, Kodachrome Field Guide, Option B):
   fonts IBM Plex Sans / IBM Plex Mono / Newsreader; chrome is bone, coral only in the lockup,
   verdict colours are the only colour that carries meaning. Re-sync from there, don't re-tune here. */""",
"""   Tokens are the app's Fell tokens (frontend/src/index.css), named by role. Dark is the default; light follows
   the visitor's system setting. Warm colour means "worth going" and nothing else. Re-sync from the app. */""")
css = RS(r':root\{.*?\n\}', TOKENS, css, count=1, flags=re.S)
css = transform(css)
# headings: Figtree 800, tighter
css = R(css, 'h1,h2,h3,h4{font-family:var(--body);font-weight:800;letter-spacing:-.015em;line-height:1.08;color:var(--ink)}',
                  'h1,h2,h3,h4{font-family:var(--body);font-weight:800;letter-spacing:-.02em;line-height:1.1;color:var(--ink)}')
css = R(css, 'body{background:var(--bg);color:var(--ink);font-family:var(--body);font-size:16px;line-height:1.55;',
                  'body{background:var(--bg);color:var(--ink);font-family:var(--body);font-size:16.5px;line-height:1.6;')
css = R(css, 'a{color:var(--on);text-decoration:underline;text-decoration-color:var(--line-2);text-underline-offset:3px}',
                  'a{color:var(--ink);text-decoration:underline;text-decoration-color:var(--ink-3);text-decoration-thickness:1px;text-underline-offset:3px}\na:focus-visible,button:focus-visible,summary:focus-visible{outline:3px solid var(--focus);outline-offset:2px;border-radius:4px}')
css = R(css, 'a:hover{color:var(--on-hover);text-decoration-color:var(--ink-2)}', 'a:hover{color:var(--on-hover);text-decoration-color:var(--ink)}')
# wordmark: no film spine, no coral; Figtree 800 like the app
css = re.sub(r"\.mark\{position:relative;display:flex;flex-direction:column;align-items:flex-start;padding-left:22px;",
             ".mark{position:relative;display:flex;flex-direction:column;align-items:flex-start;padding-left:0;", css)
css = RS(r"\.mark::before\{[^}]*\}", ".mark::before{content:none}", css)
css = RS(r"\.mark \.wm\{[^}]*\}", ".mark .wm{font-family:var(--body);font-size:21px;font-weight:800;line-height:1;letter-spacing:-.02em;color:var(--ink)}", css)
css = RS(r"\.mark \.kicker\{[^}]*\}", ".mark .kicker{font-family:var(--body);font-size:12.5px;font-weight:600;color:var(--ink-2);margin-top:4px;line-height:1.1}", css)
css = RS(r"@media\(min-width:640px\)\{\.mark\{padding-left:25px\}[^\n]*", "@media(min-width:640px){.mark .wm{font-size:24px}.mark .kicker{font-size:13px;margin-top:5px}}", css)
css = R(css, '@media(min-width:1024px){.mark .wm{font-family:var(--body);font-size:21px;font-weight:800;line-height:1;letter-spacing:-.02em;color:var(--ink)}}', '@media(min-width:1024px){.mark .wm{font-size:26px}}')
css = RS(r"/\* Brand lockup.*?do not re-tune them to the landing palette\. \*/", "/* Brand lockup: the app's Fell wordmark (Figtree 800, ink) with the kicker in ink-2 beneath it. The film-perforation\n   spine and the coral kicker belonged to the retired Kodachrome lockup and are gone with it. */", css, flags=re.S)
# buttons: the app's "on" control, 12px radius, 44px tall
css = RS(r"\.btn\{[^}]*\}", ".btn{font-family:var(--body);font-size:15px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;gap:9px;min-height:44px;padding:10px 20px;border-radius:var(--r);background:var(--on);color:var(--on-ink);border:1px solid transparent;text-decoration:none;transition:background .15s}", css)
css = RS(r"\.btn:hover\{[^}]*\}", ".btn:hover{background:var(--on-hover);color:var(--on-ink)}", css)
css = R(css, '.btn.sm{padding:8px 16px;font-size:13.5px}', '.btn.sm{padding:8px 16px;font-size:14.5px}')
css = RS(r"\.btn\.ghost\{[^}]*\}", ".btn.ghost{background:var(--chip);color:var(--ink);border-color:transparent}", css)
css = RS(r"\.btn\.ghost:hover\{[^}]*\}", ".btn.ghost:hover{background:var(--line-2);color:var(--ink)}", css)
# eyebrow: no trailing hairline needed but harmless; Pro pill = the app's (chip, ink-2)
css = RS(r"\.pro\{[^}]*\}", ".pro{display:inline-block;font-family:var(--body);font-size:12.5px;font-weight:600;line-height:1.4;padding:2px 8px;border-radius:6px;background:var(--chip);color:var(--ink-2);vertical-align:2px;margin-left:4px;letter-spacing:0}", css)
css = R(css, '.phead h1{font-size:clamp(38px,7vw,62px);margin-top:18px}', '.phead h1{font-size:clamp(36px,5.4vw,56px);letter-spacing:-.025em;margin-top:14px}')
css = R(css, '.doc h2{font-size:28px;margin:40px 0 12px}', '.doc h2{font-size:26px;margin:40px 0 12px}')
css = R(css, '.qa h2,.qa h3{font-family:var(--body);font-weight:800;letter-spacing:-.012em;font-size:24px;margin:0 0 8px}',
                  '.qa h2,.qa h3{font-family:var(--body);font-weight:700;letter-spacing:-.012em;font-size:21px;line-height:1.25;margin:0 0 8px}')
css = RS(r"(th\{background:var\(--panel\);[^}]*?)color:var\(--ink\);text-align:left;font-weight:400;", r"\1color:var(--ink-2);text-align:left;font-weight:700;", css)
css = R(css, '.tw{overflow-x:auto;margin:18px 0 6px;border:1px solid var(--line);border-radius:var(--r)}',
                  '.tw{overflow-x:auto;margin:18px 0 6px;border:1px solid var(--line);border-radius:var(--r);box-shadow:var(--shadow)}')
css = R(css, '.foot .tag{flex:none;white-space:nowrap;font-family:var(--body);font-style:italic;font-size:16px;color:var(--ink)}',
                  '.foot .tag{flex:none;white-space:nowrap;font-family:var(--body);font-style:italic;font-weight:500;font-size:16px;color:var(--ink)}')
css = R(css, '.viewer::backdrop{background:rgba(24,18,16,.94)}', '.viewer::backdrop{background:var(--scrim)}')
css = R(css, '.ev-chart text{font-family:var(--body);font-size:19px;fill:var(--ink-2);font-weight:600;font-variant-numeric:tabular-nums}',
                  '.ev-chart text{font-family:var(--body);font-size:19px;fill:var(--ink-2);font-weight:600;font-variant-numeric:tabular-nums}')
css = R(css, '.mast{border-bottom:1px solid var(--line);position:sticky;top:0;z-index:20;background:color-mix(in oklab,var(--bg) 92%,transparent);backdrop-filter:blur(10px)}',
                  '.mast{border-bottom:1px solid var(--line);position:sticky;top:0;z-index:20;background:color-mix(in oklab,var(--bg) 94%,transparent);backdrop-filter:blur(10px)}')
p.write_text(css)

# ---------- home.css ----------
p = root / 'home.css'
css = transform(p.read_text())
css = R(css, '.hero h1{font-size:clamp(50px,9.5vw,104px);font-weight:500;letter-spacing:-.03em;line-height:.98;margin:26px 0 0}',
                  '.hero h1{font-size:clamp(46px,8vw,76px);font-weight:800;letter-spacing:-.035em;line-height:1;margin:22px 0 0}')
css = R(css, '.hero h1 i{font-weight:400}', '.hero h1 i{font-weight:800;font-style:italic;letter-spacing:-.04em}')
css = R(css, '.hero .sub{font-family:var(--body);font-size:clamp(21px,2.6vw,28px);font-weight:400;font-style:italic;color:var(--ink);margin:24px 0 0;max-width:640px;line-height:1.3}',
                  '.hero .sub{font-family:var(--body);font-size:clamp(20px,2.3vw,25px);font-weight:500;font-style:italic;color:var(--ink);margin:22px 0 0;max-width:620px;line-height:1.35;letter-spacing:-.01em}')
css = R(css, '@media(min-width:1024px){.hero-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,500px);gap:48px;align-items:start}.hero-grid .fig{margin:26px 0 0}.hero h1{font-size:clamp(56px,5.6vw,80px)}}',
                  '@media(min-width:1024px){.hero-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,500px);gap:48px;align-items:start}.hero-grid .fig{margin:26px 0 0}.hero h1{font-size:clamp(56px,5vw,72px)}}')
# screenshot plates: a surface step, no hairline on the plate; the image keeps one hairline so dark captures sit on any ground
css = R(css, '.fig{margin:56px 0 0;border:1px solid var(--line);border-radius:var(--r-lg);background:var(--panel);padding:14px}',
                  '.fig{margin:56px 0 0;border:0;border-radius:var(--r-lg);background:var(--surface);padding:12px;box-shadow:var(--shadow)}')
css = R(css, '.fig img{display:block;width:100%;height:auto;border:1px solid var(--line);border-radius:11px;background:var(--surface)}',
                  '.fig img{display:block;width:100%;height:auto;border:1px solid var(--line);border-radius:10px;background:#0E141B}')
css = RS(r"\.figcap\{[^}]*\}", ".figcap{font-family:var(--body);font-size:14px;line-height:1.55;color:var(--ink-2);padding:12px 6px 4px;max-width:640px}", css)
css = R(css, '.shead h2{font-size:clamp(34px,5vw,56px);letter-spacing:-.025em}', '.shead h2{font-size:clamp(30px,4.2vw,46px);letter-spacing:-.03em}')
css = R(css, '.step{border:1px solid var(--line);border-radius:var(--r-lg);background:var(--panel);padding:14px;display:flex;flex-direction:column}',
                  '.step{border:0;border-radius:var(--r-lg);background:var(--surface);padding:12px;display:flex;flex-direction:column;box-shadow:var(--shadow)}')
css = R(css, '.step h3{font-size:25px}', '.step h3{font-size:22px;font-weight:700;letter-spacing:-.015em}')
css = R(css, '.feat h3{font-size:27px;margin-bottom:10px}', '.feat h3{font-size:23px;font-weight:700;letter-spacing:-.015em;margin-bottom:10px}')
css = R(css, '.js-phone .feat h3{font-size:23px}', '.js-phone .feat h3{font-size:20px}')
css = R(css, '.story{background:var(--panel);border-top:1px solid var(--line);border-bottom:1px solid var(--line);margin-top:104px;padding:88px 0}',
                  '.story{background:var(--panel);border-top:1px solid var(--line);border-bottom:1px solid var(--line);margin-top:104px;padding:88px 0}')
css = R(css, '.story-grid h2{font-size:clamp(34px,4.4vw,48px);letter-spacing:-.025em}', '.story-grid h2{font-size:clamp(30px,3.8vw,42px);letter-spacing:-.03em}')
css = R(css, '.price{border:1px solid var(--line);border-radius:var(--r-lg);background:var(--surface);padding:28px;display:flex;flex-direction:column}',
                  '.price{border:0;border-radius:var(--r-lg);background:var(--surface);padding:28px;display:flex;flex-direction:column;box-shadow:var(--shadow)}')
css = R(css, '.price .amt{font-family:var(--body);font-size:44px;font-weight:800;letter-spacing:-.025em;margin:8px 0 4px;line-height:1.05}',
                  '.price .amt{font-family:var(--body);font-size:40px;font-weight:800;letter-spacing:-.03em;margin:8px 0 4px;line-height:1.05;font-variant-numeric:tabular-nums}')
css = R(css, '.price .amt.tba{font-size:30px;font-style:italic;font-weight:400;padding:8px 0 5px}', '.price .amt.tba{font-size:28px;font-style:italic;font-weight:600;padding:8px 0 5px}')
css = R(css, '.close h2{font-size:clamp(36px,5.4vw,60px);letter-spacing:-.025em}', '.close h2{font-size:clamp(32px,4.6vw,50px);letter-spacing:-.03em}')
css = R(css, '.js-phone .feat{flex:0 0 86%;min-width:0;scroll-snap-align:start;border:1px solid var(--line);border-radius:var(--r-lg);background:var(--surface);padding:20px 18px;align-content:start}',
                  '.js-phone .feat{flex:0 0 86%;min-width:0;scroll-snap-align:start;border:0;border-radius:var(--r-lg);background:var(--surface);padding:20px 18px;align-content:start;box-shadow:var(--shadow)}')
css = R(css, '.feat .n{font-family:var(--body);font-size:14px;letter-spacing:0;color:var(--ink-2);padding-top:8px;font-weight:600;font-variant-numeric:tabular-nums}',
                  '.feat .n{font-family:var(--body);font-size:14px;letter-spacing:0;color:var(--ink-3);padding-top:6px;font-weight:700;font-variant-numeric:tabular-nums}')
p.write_text(css)

# ---------- guide/guide.css ----------
p = root / 'guide' / 'guide.css'
css = transform(p.read_text())
css = R(css, '.g-sec h2{font-size:30px;margin:0 0 14px;', '.g-sec h2{font-size:28px;letter-spacing:-.025em;margin:0 0 14px;')
css = RS(r"\.g-sec ol\.steps li::before\{[^}]*\}", ".g-sec ol.steps li::before{content:counter(s);position:absolute;left:0;top:1px;width:24px;height:24px;border-radius:50%;background:var(--chip);font:700 12.5px var(--body);font-variant-numeric:tabular-nums;color:var(--ink);display:flex;align-items:center;justify-content:center}", css)
css = RS(r"\.ui\{[^}]*\}", ".ui{font-family:var(--body);font-weight:600;font-size:.92em;color:var(--ink);background:var(--chip);border-radius:6px;padding:1px 7px;white-space:nowrap}", css)
css = R(css, '.shot img{display:block;width:100%;height:auto;border:1px solid var(--line);border-radius:var(--r)}',
                  '.shot img{display:block;width:100%;height:auto;border:1px solid var(--line);border-radius:var(--r);background:#0E141B;box-shadow:var(--shadow)}')
css = R(css, '.shot figcaption{font-size:13.5px;color:var(--ink-3);margin-top:8px;max-width:620px}', '.shot figcaption{font-size:14px;color:var(--ink-2);margin-top:10px;max-width:620px}')
css = R(css, '.pro-line{display:flex;align-items:baseline;gap:10px;font-size:14.5px!important;color:var(--ink-2);border:1px solid var(--line);border-radius:var(--r);background:var(--panel);padding:11px 14px;max-width:660px}',
                  '.pro-line{display:flex;align-items:baseline;gap:10px;font-size:15px!important;color:var(--ink-2);border:0;border-radius:var(--r);background:var(--panel);padding:12px 14px;max-width:660px}')
css = RS(r"\.v\{[^}]*\}", ".v{font-family:var(--body);font-weight:700;font-size:13.5px;padding:2px 9px;border-radius:7px;border:0;white-space:nowrap}", css)
css = RS(r"\.v\.go\{[^}]*\}", ".v.go{color:var(--worth);background:var(--worth-wash)}", css)
css = RS(r"\.v\.maybe\{[^}]*\}", ".v.maybe{color:var(--maybe);background:var(--chip)}", css)
css = RS(r"\.v\.poor\{[^}]*\}", ".v.poor{color:var(--standdown);background:repeating-linear-gradient(135deg,var(--hatch) 0 3px,transparent 3px 7px);box-shadow:inset 0 0 0 1px var(--line-2)}", css)
css = R(css, '.g-next span{font-family:var(--body);font-size:20px;color:var(--ink)}', '.g-next span{font-family:var(--body);font-size:18px;font-weight:700;color:var(--ink)}')
css = R(css, '.g-next a{display:flex;flex-direction:column;gap:4px;border:1px solid var(--line);border-radius:var(--r);padding:14px 16px;text-decoration:none;background:var(--panel)}',
                  '.g-next a{display:flex;flex-direction:column;gap:4px;border:0;border-radius:var(--r);padding:14px 16px;text-decoration:none;background:var(--surface);box-shadow:var(--shadow)}')
css = R(css, '.g-next a:hover{border-color:var(--line-2);background:var(--surface)}', '.g-next a:hover{background:var(--chip)}')
css = R(css, '.g-card{display:flex;flex-direction:column;gap:8px;border:1px solid var(--line);border-radius:var(--r-lg);background:var(--panel);padding:20px 20px 18px;text-decoration:none;color:var(--ink)}',
                  '.g-card{display:flex;flex-direction:column;gap:8px;border:0;border-radius:var(--r-lg);background:var(--surface);padding:20px 20px 18px;text-decoration:none;color:var(--ink);box-shadow:var(--shadow)}')
css = R(css, '.g-card:hover{border-color:var(--line-2);background:var(--surface);color:var(--ink)}', '.g-card:hover{background:var(--chip);color:var(--ink)}')
css = R(css, '.g-card h2{font-size:25px;margin:0;display:flex;align-items:center;gap:4px}', '.g-card h2{font-size:21px;font-weight:700;letter-spacing:-.015em;margin:0;display:flex;align-items:center;gap:4px}')
css = R(css, '.g-search input{width:100%;font:16px var(--body);color:var(--ink);background:var(--panel);border:1px solid var(--line-2);border-radius:999px;padding:13px 20px}',
                  '.g-search input{width:100%;font:16px var(--body);color:var(--ink);background:var(--surface);border:1px solid var(--edge);border-radius:var(--r);padding:12px 16px;min-height:48px}')
css = R(css, '.g-search input:focus{outline:2px solid var(--on);outline-offset:2px}', '.g-search input:focus{outline:3px solid var(--focus);outline-offset:2px}')
css = R(css, '.g-search mark{background:rgba(242,231,211,.16);color:var(--ink);border-radius:2px;padding:0 1px}', '.g-search mark{background:var(--chip);color:var(--ink);border-radius:3px;padding:0 2px;font-weight:700}')
css = R(css, '.bm{color:#C9A0E8;vertical-align:-1px}', '.bm{color:var(--yours);vertical-align:-1px}')
css = R(css, '@media(max-width:959px){.toc ol{flex-direction:row;flex-wrap:wrap;gap:6px 8px}.toc a{border:1px solid var(--line);border-radius:999px;padding:5px 12px;font-size:13px}}',
                  '@media(max-width:959px){.toc ol{flex-direction:row;flex-wrap:wrap;gap:6px 8px}.toc a{border:0;background:var(--chip);color:var(--ink);border-radius:var(--r);padding:0 12px;min-height:36px;display:flex;align-items:center;font-size:14px;font-weight:600}}')
css = R(css, '.pin{position:absolute;width:22px;height:22px;border-radius:50%;background:var(--ink);color:#181210;', '.pin{position:absolute;width:22px;height:22px;border-radius:50%;background:var(--ink);color:var(--bg);')
css = css.replace('font:700 13.5px var(--body)','font:700 12px var(--body)')
css = R(css, 'box-shadow:0 0 0 2px #181210,0 2px 8px rgba(0,0,0,.6)}', 'box-shadow:0 0 0 2px var(--bg),0 2px 8px rgba(0,0,0,.4)}')
css = R(css, '.anno-key .n{width:22px;height:22px;border-radius:50%;background:var(--ink);color:#181210;', '.anno-key .n{width:22px;height:22px;border-radius:50%;background:var(--ink);color:var(--bg);')
css = R(css, '.anno .crop{position:relative;aspect-ratio:896/360;overflow:hidden;border:1px solid var(--line);border-radius:var(--r);background:#140f0c}',
                  '.anno .crop{position:relative;aspect-ratio:896/360;overflow:hidden;border:1px solid var(--line);border-radius:var(--r);background:#0E141B}')
p.write_text(css)
print('MISSING:',*MISS,sep='\n  ')
