import sys, json
sys.path.insert(0, sys.path[0])
from cmeasure import *

# Light theme surfaces and the basemap (Esri World Light Gray Base; ESTIMATES, see README).
BG, SURF, CHIP = '#F2F5F8', '#FFFFFF', '#E5EAF0'
LAND, SEA = '#E3E3E1', '#CED5DA'
INK, INK2 = '#132030', '#4A5A6D'
WARM = {'sun': '#9A5500', 'best-ring': '#B86E12', 'verdict': '#A14A0A', 'go': '#F2A94B',
        'heat-3.9': '#D9772A', 'heat-4.3': '#BD501B', 'heat-5': '#A33A17'}
VIOLET = {'night-glow': '#8E86D6'}

ramp = sys.argv[1].split(',')
report = {'ramp': []}
ok = True
prevL = {k: None for k in ('normal', 'deut', 'prot')}
for i, h in enumerate(ramp, 1):
    row = {'stop': i, 'hex': h.upper(), 'L': round(L(h), 3), 'L*': round(lab(h)[0], 1),
           'vs_land': round(cr(h, LAND), 2), 'vs_sea': round(cr(h, SEA), 2),
           'white': round(cr(h, '#FFFFFF'), 2), 'ink': round(cr(h, INK), 2)}
    row['pin_ink'] = 'white' if row['white'] >= 4.5 else ('ink' if row['ink'] >= 4.5 else 'FAIL')
    # monotonic L* under each vision
    for k in prevL:
        Ls = lab(sim(h, k))[0]
        if prevL[k] is not None and not Ls < prevL[k]:
            row.setdefault('order_fail', []).append(k); ok = False
        prevL[k] = Ls
    worst_warm = min((min(de_cvd76(h, w).values()), n) for n, w in WARM.items())
    worst_vio = min(de_cvd76(h, VIOLET['night-glow']).values())
    row['min_dE_warm'] = (round(worst_warm[0], 1), worst_warm[1])
    row['min_dE_violet'] = round(worst_vio, 1)
    if i > 1:
        row['min_dE_prev'] = round(min(de_cvd76(h, ramp[i - 2]).values()), 1)
    report['ramp'].append(row)
    if row['vs_land'] < 3 or row['vs_sea'] < 3 or row['pin_ink'] == 'FAIL': ok = False
    if worst_warm[0] < 10 or worst_vio < 10: ok = False
    if i > 1 and row['min_dE_prev'] < 6: ok = False
for r in report['ramp']:
    print(r)
print('ALL PASS' if ok else 'SOME FAIL')
