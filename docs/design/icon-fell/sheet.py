import sys,math
# usage: python3 sheet.py <prefix> <outfile>   prefix = '' (inside icon_fell/) or 'icon_fell/' (root copy)
P=sys.argv[1]; OUT=sys.argv[2]
F=lambda n:P+'files/'+n; S=lambda n:P+'svg/'+n
rows=[l.rstrip() for l in open('/tmp/claude-0/-home-claude/a55126e5-623d-5c49-b36b-f502beaf6e24/scratchpad/icon/contrast2.txt')]
# superellipse (n=5) squircle as a clip path in a 100x100 box
pts=[]
for i in range(0,360,4):
    t=math.radians(i);c,s=math.cos(t),math.sin(t)
    pts.append(f'{50+50*math.copysign(abs(c)**(2/5),c):.2f}% {50+50*math.copysign(abs(s)**(2/5),s):.2f}%')
SQ='polygon('+','.join(pts)+')'
ph='<i class="ph"></i>'
def tabs(theme):
    return f'''<div class="bar {theme}"><div class="tab"><i class="fph"></i><span>Inbox</span></div>
<div class="tab on"><img src="{F('favicon.svg')}" width="16" height="16" alt=""><span>PhotoCast — map</span></div>
<div class="tab"><i class="fph"></i><span>Weather</span></div></div>'''
def home(os_,wall):
    ic = f'<img class="hi {os_}" src="{F("apple-touch-icon.png") if os_=="ios" else F("pwa-maskable-512x512.png")}" alt="">'
    grid=''.join(f'<div class="app">{ic if k==5 else "<i class=\"ph "+os_+"\"></i>"}<b>{"PhotoCast" if k==5 else ""}</b></div>' for k in range(12))
    return f'<div class="phone {wall} {os_}"><div class="grid">{grid}</div><p>{"iOS" if os_=="ios" else "Android"} · {wall} wallpaper</p></div>'
html=f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Icon in Fell</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Figtree:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<style>
:root{{--bg:#0E141B;--surface:#172029;--chip:#1F2A36;--ink:#EDF2F7;--ink2:#A9B6C5;--ink3:#93A1B2;--line:#26323F;--sun:#F2A94B}}
*{{box-sizing:border-box}}body{{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 Figtree,system-ui,sans-serif}}
main{{max-width:1120px;margin:0 auto;padding:40px 16px 64px}}
h1{{font-size:30px;margin:0 0 6px;font-weight:800;letter-spacing:-.01em}}h2{{font-size:19px;margin:44px 0 6px;font-weight:700}}
.lede,.note{{color:var(--ink2);max-width:70ch;margin:0 0 16px}}.note{{font-size:13px}}
.card{{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:20px}}
.row{{display:flex;flex-wrap:wrap;gap:20px;align-items:flex-end}}
.cap{{font-size:12px;color:var(--ink3);margin-top:6px;text-align:center}}
.dir{{flex:1 1 300px}}.dir .row{{gap:14px}}.dir h3{{margin:12px 0 2px;font-size:16px}}.dir p{{margin:0;color:var(--ink2);font-size:13px}}
.pick{{outline:2px solid var(--sun);outline-offset:-1px}}.tag{{display:inline-block;font-size:11px;font-weight:700;color:#0E141B;background:var(--sun);border-radius:99px;padding:1px 8px;margin-left:6px;vertical-align:2px}}
.px img{{image-rendering:pixelated}}
.sizes{{display:grid;grid-template-columns:1fr 1fr;gap:16px}}.sizes>div{{border-radius:12px;padding:20px}}
.lt{{background:#FFFFFF;color:#132030}}.dk{{background:#202124;color:#E8EAED}}.sizes .cap{{color:inherit;opacity:.7}}
.bar{{display:flex;gap:2px;padding:8px 8px 0;border-radius:10px 10px 0 0}}
.bar.light{{background:#DEE1E6}}.bar.dark{{background:#202124}}
.tab{{display:flex;align-items:center;gap:8px;height:34px;padding:0 14px;border-radius:8px 8px 0 0;font-size:12px;flex:1 1 0;min-width:0;max-width:200px;overflow:hidden;white-space:nowrap}}.tab span{{overflow:hidden;text-overflow:ellipsis}}.tab img,.tab .fph{{flex:none}}
.light .tab{{color:#3C4043}}.dark .tab{{color:#BDC1C6}}.light .tab.on{{background:#FFFFFF;color:#202124}}.dark .tab.on{{background:#35363A;color:#F1F3F4}}
.fph{{width:16px;height:16px;border-radius:4px;background:#9AA0A6;opacity:.6}}
.urlbar{{height:40px;border-radius:0 0 10px 10px}}.light+.urlbar{{background:#fff;border:1px solid #DEE1E6;border-top:0}}.dark+.urlbar{{background:#35363A}}
.tabs{{display:grid;grid-template-columns:1fr 1fr;gap:16px}}
.phones{{display:grid;grid-template-columns:repeat(4,1fr);gap:16px}}
.phone{{border-radius:28px;padding:28px 14px 14px;min-height:300px}}
.phone.light{{background:linear-gradient(160deg,#EEF1F5,#C9D3DE)}}.phone.dark{{background:linear-gradient(160deg,#232A35,#07090C)}}
.phone p{{font-size:12px;text-align:center;margin:18px 0 0}}.phone.light p{{color:#3C4652}}.phone.dark p{{color:#A9B6C5}}
.grid{{display:grid;grid-template-columns:repeat(4,1fr);gap:14px 6px;justify-items:center}}
.app{{display:flex;flex-direction:column;align-items:center;gap:4px;width:100%}}.app b{{font-size:10px;font-weight:500;height:13px;white-space:nowrap}}
.phone.light .app b{{color:#1B2026}}.phone.dark .app b{{color:#F2F4F7}}
.hi,.ph{{display:block;width:48px;height:48px}}.hi.ios,.ph.ios{{border-radius:11px}}.hi.android,.ph.android{{border-radius:50%}}
.phone.light .ph{{background:#FFFFFF;opacity:.75}}.phone.dark .ph{{background:#4A5260;opacity:.8}}
.crops{{display:grid;grid-template-columns:repeat(4,1fr);gap:20px;text-align:center}}
.crops>*,.phones>*,.grid>*{{min-width:0}}.crops img{{width:100%;max-width:200px;display:block;margin:0 auto}}
.c-circle{{border-radius:50%}}.c-squircle{{clip-path:{SQ}}}.c-tear{{border-radius:50% 50% 50% 50% / 50% 50% 50% 50%;border-top-right-radius:14%}}
.safe{{position:relative;max-width:200px;margin:0 auto}}.safe::after{{content:"";position:absolute;inset:calc(50% - 40.04%);border:2px dashed var(--sun);border-radius:50%}}
pre{{max-width:100%;background:var(--chip);border-radius:10px;padding:16px;font:12.5px/1.6 ui-monospace,Menlo,monospace;color:var(--ink);overflow-x:auto;margin:0}}
@media (max-width:820px){{.sizes,.tabs{{grid-template-columns:1fr}}.sizes>div{{padding:14px}}.sizes .row{{gap:12px}}.sizes img[width='256']{{width:150px;height:auto;border-radius:33px!important}}.sizes img[width='180']{{width:120px;height:auto;border-radius:27px!important}}.sizes img[width='128']{{width:96px}}.phone{{padding:22px 8px 10px;min-height:0}}.hi,.ph{{width:36px;height:36px}}.hi.ios,.ph.ios{{border-radius:8px}}.app b{{font-size:9px}}.phones,.crops{{grid-template-columns:1fr 1fr}}}}
</style></head><body><main>
<h1>PhotoCast icon, in Fell</h1>
<p class="lede">The sun is rising behind a fell. The amber is the same signal the app uses for "worth going". The ridge is drawn in the ink colour, on the Fell night ground. One mark is used from the 16&nbsp;px tab icon up to the 512&nbsp;px install icon. The two smallest sizes are redrawn on the pixel grid.</p>

<h2>Three directions</h2>
<p class="note">All three are flat paths with no text and no gradient. Each is shown at 512 (scaled down here), 32 and 16 px.</p>
<div class="row">
<div class="card dir"><div class="row px"><img src="{S('dirA-letter.svg')}" width="128" alt=""><img src="{S('dirA-letter.svg')}" width="32" alt=""><img src="{S('dirA-letter.svg')}" width="16" alt=""></div><h3>A · Letter</h3><p>A Figtree 800 P. It reads clearly at 16 px, but says nothing about light or landscape.</p></div>
<div class="card dir"><div class="row px"><img src="{S('dirC-letter-sun.svg')}" width="128" alt=""><img src="{S('dirC-letter-sun.svg')}" width="32" alt=""><img src="{S('dirC-letter-sun.svg')}" width="16" alt=""></div><h3>C · Letter + sun</h3><p>An amber sun in the P's counter. This is clever at 512, but at 16 px the sun becomes a 2&nbsp;px dot.</p></div>
<div class="card dir pick"><div class="row px"><img src="{S('dirB-fell-sunrise.svg')}" width="128" alt=""><img src="{F('extra-favicon-32.png')}" width="32" alt=""><img src="{F('extra-favicon-16.png')}" width="16" alt=""></div><h3>B · Fell sunrise <span class="tag">Recommended</span></h3><p>A sun behind a Lakeland ridge. It says "light + landscape forecast" with no letter. At 16 px it still reads as a warm disc and a light line.</p></div>
</div>

<h2>Sizes: 16 · 32 · 48 · 180 · 512</h2>
<p class="note">The 16 and 32 are the hand-hinted drawings, shown at 1:1 and again at ×4 to show the pixels. The 180 and 512 are the opaque square files, rounded here the way the OS rounds them.</p>
<div class="sizes">
''' + ''.join(f'''<div class="{c}"><div class="row px">
<div><img src="{F('extra-favicon-16.png')}" width="16"><div class="cap">16</div></div>
<div><img src="{F('extra-favicon-32.png')}" width="32"><div class="cap">32</div></div>
<div><img src="{F('favicon.png')}" width="48"><div class="cap">48</div></div>
<div><img src="{F('extra-favicon-16.png')}" width="64"><div class="cap">16 ×4</div></div>
<div><img src="{F('extra-favicon-32.png')}" width="128"><div class="cap">32 ×4</div></div>
</div><div class="row" style="margin-top:16px">
<div><img src="{F('apple-touch-icon.png')}" width="180" style="border-radius:40px;display:block"><div class="cap">180 apple-touch</div></div>
<div><img src="{F('pwa-512x512.png')}" width="256" style="border-radius:57px;display:block"><div class="cap">512 (shown at 256)</div></div>
</div></div>''' for c in ['lt','dk']) + f'''
</div>

<h2>Tab bars</h2>
<p class="note">The favicon has a 1&nbsp;px ink-3 rim (2&nbsp;px on the 32 grid). On light bars the dark ground separates the icon from the bar; on dark bars the rim does. One file works in both, so no prefers-color-scheme variant is needed.</p>
<div class="tabs"><div>{tabs('light')}<div class="urlbar"></div></div><div>{tabs('dark')}<div class="urlbar"></div></div></div>

<h2>Home screens</h2>
<p class="note">iOS uses apple-touch-icon.png, masked by the OS. Android uses pwa-maskable-512x512.png under a circle mask. The neighbouring icons are blank placeholders. On light wallpaper the dark tile separates the icon; on dark wallpaper the amber and the ridge do.</p>
<div class="phones">{home('ios','light')}{home('ios','dark')}{home('android','light')}{home('android','dark')}</div>

<h2>Maskable crops</h2>
<p class="note">The mark sits inside the central r&nbsp;=&nbsp;205 safe circle (its furthest point is about 182&nbsp;px from the centre), and the ground runs to the edges. Nothing important is cut off by any of the three masks.</p>
<div class="card crops">
<div><div class="safe"><img src="{F('pwa-maskable-512x512.png')}" alt=""></div><div class="cap">Full bleed · dashed = r 205 safe zone</div></div>
<div><img class="c-circle" src="{F('pwa-maskable-512x512.png')}" alt=""><div class="cap">Circle</div></div>
<div><img class="c-squircle" src="{F('pwa-maskable-512x512.png')}" alt=""><div class="cap">Squircle</div></div>
<div><img class="c-tear" src="{F('pwa-maskable-512x512.png')}" alt=""><div class="cap">Teardrop</div></div>
</div>

<h2>Measured contrast</h2>
<p class="note">WCAG relative luminance, using 3:1 for non-text graphics.</p>
<pre>{chr(10).join(rows)}</pre>
</main></body></html>'''
open(OUT,'w').write(html)
