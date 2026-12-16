import re
G='#0E141B';INK='#EDF2F7';SUN='#F2A94B';RIM='#93A1B2'
P=open('P800.txt').read()
# The mark, on the 512 grid: the sun sitting behind a Lakeland-style ridge (col + summit).
SUN_C=(236,268,120)
RIDGE="M48 378 L160 314 L250 348 L352 256 L464 348"
POLY ="M48 378 L160 314 L250 348 L352 256 L464 348 L600 620 H-90Z"
def mark(t='',sw=34):
    cx,cy,r=SUN_C
    return (f'<g{t}><circle cx="{cx}" cy="{cy}" r="{r}" fill="{SUN}"/><path d="{POLY}" fill="{G}"/>'
            f'<path d="{RIDGE}" fill="none" stroke="{INK}" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"/></g>')
def svg(body,shape):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><clipPath id="t">{shape}</clipPath></defs><g clip-path="url(#t)"><rect width="512" height="512" fill="{G}"/>{body}</g>{{RIM}}</svg>'
ROUND='<rect width="512" height="512" rx="113"/>'
SQUARE='<rect width="512" height="512"/>'
def scaled(s,dy=0):  # scale the mark about the tile centre
    return f' transform="translate({256-256*s:.1f} {256-256*s+dy:.1f}) scale({s})"'
RIMSVG=f'<rect x="16" y="16" width="480" height="480" rx="97" fill="none" stroke="{RIM}" stroke-width="32"/>'
out={}
out['favicon.svg']=svg(mark(),ROUND).replace('{RIM}',RIMSVG)          # tabs: rim for separation on dark tab bars
out['icon-any.svg']=svg(mark(),ROUND).replace('{RIM}','')               # big, rounded, no rim
out['icon-square.svg']=svg(mark(scaled(.86,-6)),SQUARE).replace('{RIM}','')   # apple-touch, pwa-any: opaque square, OS rounds it
out['icon-maskable.svg']=svg(mark(scaled(.72,-4)),SQUARE).replace('{RIM}','') # mark inside the r=205 safe circle
# hand-hinted small sizes, drawn on their own pixel grids
out['favicon-16.svg']=(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="geometricPrecision">'
  f'<rect x=".5" y=".5" width="15" height="15" rx="3.5" fill="{G}" stroke="{RIM}" stroke-width="1"/>'
  f'<clipPath id="c"><rect x="1" y="1" width="14" height="14" rx="3"/></clipPath><g clip-path="url(#c)">'
  f'<circle cx="7.5" cy="8" r="4" fill="{SUN}"/><path d="M1 12.6 L5 10.4 L8 11.5 L11.2 8.4 L15 11.4 V16 H1Z" fill="{G}"/>'
  f'<path d="M1.6 12.2 L5 10.3 L8 11.4 L11.2 8.4 L14.4 11" fill="none" stroke="{INK}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></g></svg>')
out['favicon-32.svg']=(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">'
  f'<rect x="1" y="1" width="30" height="30" rx="7" fill="{G}" stroke="{RIM}" stroke-width="2"/>'
  f'<clipPath id="c"><rect x="2" y="2" width="28" height="28" rx="6"/></clipPath><g clip-path="url(#c)">'
  f'<circle cx="14.8" cy="16.6" r="7.6" fill="{SUN}"/><path d="M3 23.6 L10 19.6 L15.6 21.8 L22 16 L29 21.6 V32 H3Z" fill="{G}"/>'
  f'<path d="M3.6 23.2 L10 19.6 L15.6 21.7 L22 16 L28.4 21.2" fill="none" stroke="{INK}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></g></svg>')
# the other two directions, for the README
def Pg(h=300,cx=256):
    s=h/700; base=256+h/2; tx=cx-(68+604)/2*s
    return f'<path fill="{INK}" fill-rule="evenodd" transform="translate({tx:.2f} {base:.2f}) scale({s:.5f} {-s:.5f})" d="{P}"/>',(tx,base,s)
p,(tx,base,s)=Pg()
out['dirA-letter.svg']=svg(p,ROUND).replace('{RIM}','')
out['dirC-letter-sun.svg']=svg(p+f'<circle cx="{tx+334*s:.1f}" cy="{base-461*s:.1f}" r="{74*s:.1f}" fill="{SUN}"/>',ROUND).replace('{RIM}','')
out['dirB-fell-sunrise.svg']=out['icon-any.svg']
import os;os.makedirs('svg',exist_ok=True)
for k,v in out.items(): open('svg/'+k,'w').write(v)
print(list(out))
# favicon.svg = the hinted 32-grid drawing in a 512 viewBox: crisp at 16 and 32 (every edge lands on the half-grid)
inner=out['favicon-32.svg'].split('>',1)[1].rsplit('</svg>',1)[0]
open('svg/favicon.svg','w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><g transform="scale(16)">{inner}</g></svg>')
