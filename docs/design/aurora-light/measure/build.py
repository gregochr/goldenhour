import json, sys
from cmeasure import *
BG,SURF,CHIP,LAND,SEA='#F2F5F8','#FFFFFF','#E5EAF0','#E3E3E1','#CED5DA'
LR=['#5A7486','#206776','#005A56','#004C34','#003410']
OTH=['#9A5500','#A14A0A','#B86E12','#8E86D6']
WARM={'sun':'#9A5500','best-ring':'#B86E12','verdict':'#A14A0A','go':'#F2A94B','heat-3.9':'#D9772A','heat-4.3':'#BD501B','heat-5':'#A33A17'}
cvd={ {'normal':'Typical vision','deut':'Deuteranopia','prot':'Protanopia'}[k]:{'ramp':[sim(c,k) for c in LR],'others':[sim(c,k) for c in OTH]} for k in ('normal','deut','prot')}
def T(n,d,l,mn,u): return {'n':n,'d':d,'l':l,'min':mn,'u':u,'c':[round(cr(l,x),2) for x in (BG,SURF,CHIP,LAND,SEA)]}
tok=[T('aurora-ramp-1','#384262','#5A7486',3,'Field 1★; pin fill (white text 4.91:1)'),
 T('aurora-ramp-2','#2C5470','#206776',3,'Field 2★; pin fill (white 6.44:1)'),
 T('aurora-ramp-3','#1F7F78','#005A56',3,'Field 3★; pin fill (white 8.11:1)'),
 T('aurora','#3AC884','#004C34',3,'Field 4★; pin fill (white 10.08:1); moderate chip accent; breathing ring'),
 T('aurora-strong','#76FFA0','#003410',3,'Field 5★; pin fill (white 14.01:1); strong chip accent'),
 T('aurora-bright','#8CE6B6','#00683F',4.5,'Moderate text on light surfaces (window chip)'),
 T('aurora-strong-bright','#A8FFC4','#003D17',4.5,'Strong text on light surfaces'),
 T('aurora-plate','#241F33','#241F33',3,'Banner plate, unchanged: the dark island (page contrast in bg column)'),
 T('aurora-plate-edge','#4A3F6E','#4A3F6E',1,'Plate edge, unchanged; in light a shadow does the separating'),
 T('viewline-live','#EDF2F7','#132030',3,'Solid 2.5 px core on a 6 px white casing'),
 T('viewline-forecast','#FF9900','#4A5A6D',3,'Dashed 9/6 core on the same white casing'),
]
views=json.load(open('views.json'))
t=open('page_tpl.html').read().replace('%%VIEWS%%',json.dumps(views)).replace('%%CVD%%',json.dumps(cvd)).replace('%%TOK%%',json.dumps(tok))
open('Aurora in Light.html','w').write(t)
ww=min(min(de_cvd76(c,w).values()) for c in LR for w in WARM.values())
vv=min(min(de_cvd76(c,'#8E86D6').values()) for c in LR)
print('nearest warm',round(ww,1),'nearest violet',round(vv,1))
for vis in ('normal','deut','prot'): print(vis,[round(lab(sim(c,vis))[0],1) for c in LR])
