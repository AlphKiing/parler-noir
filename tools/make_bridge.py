"""Pont français -> anglais -> Parler Noir, écrit à la main pour les 3 000 mots français les plus courants
absents du dictionnaire. Usage : python3 tools/make_bridge.py  (depuis la racine du dépôt)
Entrées : tools/bridge_fr_en.txt (mot|anglais;anglais…), tools/bridge_pos.txt, tools/bridge_bridge_reject.txt
Sortie : tools/bridge_fr.json  {mot français: [mot Parler Noir, mot anglais]}"""
import json,re,sys
D='tools/'
W=json.load(open('words.json'))
pos=dict(l.split('\t') for l in open(D+'bridge_pos.txt').read().split('\n') if '\t' in l)
PM={'n':'n','v':'v','a':'adj','d':'adv'}
def enS(e):
    e=re.sub(r'\([^)]*\)','',e.lower())
    return [re.sub(r'^to ','',x.strip()) for x in re.split(r'[;,/]',e) if x.strip()]
idx={}
for o in W:
    if o['f']=='?' or not o.get('en') or o['p'] in('suffix','prefix'): continue
    for i,e in enumerate(enS(o['en'])): idx.setdefault(e,[]).append((i,o))
rej={tuple(l.split(' ',1)) for l in open(D+'bridge_reject.txt').read().split('\n') if l.strip()}
teach=lambda o:o['f']!='?' and not o['f'].startswith('(') and '?' not in o['f']
res={};miss=[]
for fn in ['bridge_fr_en.txt']:
    for l in open(D+fn).read().split('\n'):
        if '|' not in l: continue
        fr,en=l.split('|')[:2]; p=PM.get(pos.get(fr,''),'')
        hit=None
        for g in [x.strip() for x in en.split(';')]:
            c=[(i,o) for i,o in idx.get(g,[]) if teach(o) and (fr,o['w']) not in rej and p in {x.strip() for x in o['p'].split(',')}]
            if c: hit=(sorted(c,key=lambda x:x[0])[0][1],g); break
        if hit: res[fr]=[hit[0]['w'],hit[1]]
        else: miss.append((fr,en))
json.dump(res,open(D+'bridge_fr.json','w'),ensure_ascii=False,indent=0)
print('trouvés',len(res),'restants',len(miss))

