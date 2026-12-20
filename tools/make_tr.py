"""Construit tr.json : les formes françaises utiles au traducteur de l'appli.

Usage : python3 tools/make_tr.py Lexique383.tsv

Pour chaque mot français qui apparaît comme traduction dans words.json, on garde
depuis Lexique 3.83 :
  v : verbe -> 20 formes (présent, imparfait, futur aux 6 personnes, impératif 2s, participe passé)
  n : nom -> [genre, pluriel]
  a : adjectif -> [fém. sing., masc. plur., fém. plur.]
"""
import json, sys, re, csv

LEX = sys.argv[1]
d = json.load(open('words.json'))

def senses(f):
    f = re.sub(r'\([^)]*\)', '', f)
    return [s.strip().lower() for s in re.split(r'[,;/]', f) if s.strip()]

want = set()
for o in d:
    for s in senses(o['f']):
        ws = s.replace("'", "' ").split()
        if not ws: continue
        if ws[0] in ('se', "s'") and len(ws) > 1: ws = ws[1:]
        want.add(ws[0])
        if len(ws) == 1: want.add(s)
want |= {'être', 'avoir', 'aller', 'faire', 'vouloir', 'pouvoir', 'devoir', 'venir', 'voir', 'dire', 'prendre'}

OE = {w.replace('œ', 'oe'): w for w in want if 'œ' in w}
SLOTS = [f'{t}:{p}' for t in ('ind:pre', 'ind:imp', 'ind:fut') for p in ('1s', '2s', '3s', '1p', '2p', '3p')] + ['imp:pre:2s', 'par:pas']
verbs, nouns, adjs = {}, {}, {}
best = {}
for r in csv.DictReader(open(LEX, encoding='utf-8'), delimiter='\t'):
    o, l, c, g, n = r['ortho'], r['lemme'], r['cgram'], r['genre'], r['nombre']
    if l in OE: l, o = OE[l], o.replace('oe', 'œ')
    if l not in want: continue
    fq = float(r['freqfilms2'] or 0) + float(r['freqlivres'] or 0)
    if c in ('VER', 'AUX'):
        v = verbs.setdefault(l, {})
        for tag in filter(None, r['infover'].split(';')):
            if tag == 'par:pas' and (g == 'f' or n == 'p'): continue
            if tag in SLOTS and (tag not in v or fq > best[(l, tag)]):
                v[tag] = o; best[(l, tag)] = fq
    elif c == 'NOM':
        e = nouns.setdefault(l, {'g': {}, 'pl': {}})
        if o == l and g: e['g'][g] = e['g'].get(g, 0) + fq
        if n == 'p' and o != l: e['pl'].setdefault(g, o)
    elif c == 'ADJ':
        e = adjs.setdefault(l, {})
        if g and n and o != l: e.setdefault(g + n, o)

FIXG = {'orque': 'm', 'tour': 'f', 'livre': 'm', 'mort': 'f', 'aide': 'f', 'garde': 'm'}
out = {'v': {}, 'n': {}, 'a': {}}
for l, v in verbs.items():
    if len(v) < 6: continue
    out['v'][l] = [v.get(s, '') for s in SLOTS]
for l, e in nouns.items():
    g = FIXG.get(l) or (max(e['g'], key=e['g'].get) if e['g'] else None)
    if not g: continue
    pl = {'œil': 'yeux', 'ciel': 'cieux'}.get(l) or e['pl'].get(g) or e['pl'].get('') or (l if l[-1] in 'sxz' else l + 's')
    out['n'][l] = [g, pl]
for l, e in adjs.items():
    fs = e.get('fs') or (l if l.endswith('e') else l + 'e')
    mp = e.get('mp') or (l if l[-1] in 'sx' else l + 's')
    fp = e.get('fp') or fs + 's'
    out['a'][l] = [fs, mp, fp]
json.dump(out, open('tr.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print({k: len(v) for k, v in out.items()})
