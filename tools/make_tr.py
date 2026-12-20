"""Construit tr.json : les formes françaises utiles au traducteur de l'appli.

Usage : python3 tools/make_tr.py Lexique383.tsv thes_fr.dat fra-eng.tei

  x : mots français absents du dictionnaire, retrouvés autrement :
      ["e", mot Parler Noir, mot anglais]   par le dictionnaire français-anglais FreeDict (GPL)
      ["s", synonyme français]              par le dictionnaire des synonymes de LibreOffice (LGPL)
      ["f", mot Parler Noir + niz, masculin] féminin construit avec le suffixe -niz
      ["m", mot Parler Noir, glose]         mot le plus proche, relu à la main (tools/bridge_*.txt)
      ["c", mot construit, explication, nature] dérivé non officiel (tools/bridge_build.txt)

Pour chaque mot français qui apparaît comme traduction dans words.json, on garde
depuis Lexique 3.83 :
  v : verbe -> 20 formes (présent, imparfait, futur aux 6 personnes, impératif 2s, participe passé)
  n : nom -> [genre, pluriel]
  a : adjectif -> [fém. sing., masc. plur., fém. plur.]
"""
import json, sys, re, csv

LEX, THES, TEI = sys.argv[1:4]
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

# ---- mots manquants : anglais, synonymes, féminin en -niz
POSOF = lambda p: {x.strip() for x in p.split(',')}
sensP = {}
for o in d:
    if o['f'] == '?' or o['p'] in ('suffix', 'prefix'): continue
    for s_ in senses(o['f']):
        sensP.setdefault(s_, set()).update(POSOF(o['p']))
LP = {'NOM': 'n', 'VER': 'v', 'ADJ': 'adj', 'ADV': 'adv', 'AUX': 'v'}
lexl = {}
fem = {}
for r in csv.DictReader(open(LEX, encoding='utf-8'), delimiter='\t'):
    c = LP.get(r['cgram'])
    if not c: continue
    k = (r['lemme'], c)
    lexl[k] = max(lexl.get(k, 0), float(r['freqlemfilms2'] or 0) + float(r['freqlemlivres'] or 0))
    if c == 'n' and r['genre'] == 'f' and r['ortho'] != r['lemme'] and r['nombre'] != 'p': fem.setdefault(r['ortho'], r['lemme'])
missing = [(l, c) for (l, c), fq in sorted(lexl.items(), key=lambda x: -x[1]) if fq >= 2 and c not in sensP.get(l, set())
           and not (l in sensP and c == 'v') and ' ' not in l]
def enS(e):
    e = re.sub(r'\([^)]*\)', '', e.lower())
    return [re.sub(r'^to ', '', x.strip()) for x in re.split(r'[;,/]', e) if x.strip()]
enIdx = {}
for o in d:
    if o['f'] == '?' or not o.get('en') or o['p'] in ('suffix', 'prefix'): continue
    for i, e in enumerate(enS(o['en'])):
        enIdx.setdefault(e, []).append((i, o))
tei = open(TEI, encoding='utf-8').read()
fd = {}
FDP = {'n': 'n', 'v': 'v', 'adj': 'adj', 'adv': 'adv'}
for ent in re.findall(r'<entry.*?</entry>', tei, re.S):
    orth = re.search(r'<orth>(.*?)</orth>', ent)
    pos = re.search(r'<pos>(.*?)</pos>', ent)
    if not orth: continue
    qs = [re.sub(r'^to ', '', q.strip().lower()) for q in re.findall(r'<quote>(.*?)</quote>', ent)]
    fd.setdefault(orth.group(1).strip().lower(), []).append((FDP.get(pos.group(1) if pos else '', ''), qs))
thes = {}
lines = open(THES, encoding='utf-8').read().split('\n')
i = 1
while i < len(lines):
    if '|' not in lines[i]: i += 1; continue
    w, n = lines[i].split('|')[:2]
    try: n = int(n)
    except ValueError: i += 1; continue
    for j in range(n):
        parts = lines[i + 1 + j].split('|')
        tag = {'(Nom)': 'n', '(Verbe)': 'v', '(Adjectif)': 'adj', '(Adverbe)': 'adv'}.get(parts[0], '')
        thes.setdefault(w, []).append((tag, parts[1:]))
    i += 1 + n
FEMPAIRS = {'sœur': 'frère', 'mère': 'père', 'fille': 'fils', 'reine': 'roi', 'tante': 'oncle', 'nièce': 'neveu', 'épouse': 'époux',
            'grand-mère': 'grand-père', 'princesse': 'prince', 'déesse': 'dieu', 'jument': 'cheval', 'vache': 'taureau', 'louve': 'loup',
            'chienne': 'chien', 'servante': 'serviteur', 'sorcière': 'sorcier', 'guerrière': 'guerrier', 'esclave_no': ''}
FEMCAT = {'people', 'race', 'animal', 'profession'}
X = {}
# pont relu à la main (tools/make_bridge.py) : prioritaire ; les mots examinés sans équivalent ne reçoivent rien d'automatique
BR = json.load(open('tools/bridge_fr.json'))
REVIEWED = {l.split('|')[0] for l in open('tools/bridge_fr_en.txt').read().split('\n') if '|' in l}
for l, (bw, en) in BR.items(): X[l] = ['m', bw, en]
# mots construits avec les suffixes officiels (tools/make_build.py) : marqués non officiels dans l'appli
for l, v in json.load(open('tools/build_fr.json')).items():
    if l not in X: X[l] = v
def bsFor(fr, c):
    for o in d:
        if o['f'] != '?' and fr in senses(o['f']) and c in POSOF(o['p']): return o
    return None
for l, c in missing:
    if l in X or l in REVIEWED: continue
    best = None
    for fp, qs in fd.get(l, []):
        if fp and fp != c: continue
        for qi, q in enumerate(qs[:4]):
            for ei, o in enIdx.get(q, []):
                if c in POSOF(o['p']):
                    sc = qi * 3 + ei
                    if best is None or sc < best[0]: best = (sc, o, q)
    if best:
        syn_all = {x for tag, ss in thes.get(l, []) for x in ss}
        ok_syn = bool(set(senses(best[1]['f'])) & (syn_all | {l}))
        if ok_syn or best[0] == 0: X[l] = ['e', best[1]['w'], best[2]]; continue
    m = FEMPAIRS.get(l) or (c == 'n' and fem.get(l))
    if m:
        o = bsFor(m, 'n')
        if o and (l in FEMPAIRS or o['c'] in FEMCAT): X[l] = ['f', o['w'].rstrip('-') + 'niz', m]; continue
    for tag, syns in thes.get(l, []):
        if tag and tag != c: continue
        hit = next((s_ for s_ in syns[:3] if c in sensP.get(s_, set()) and any(l in ss[:5] for t2, ss in thes.get(s_, []) if not t2 or t2 == c)), None)
        if hit: X[l] = ['s', hit]; break
want |= set(X)
print('mots retrouvés :', {k: sum(1 for v in X.values() if v[0] == k) for k in 'mcesf'})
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
out = {'v': {}, 'n': {}, 'a': {}, 'x': X}
for l, v in verbs.items():
    if len(v) < 6: continue
    out['v'][l] = [v.get(s, '') for s in SLOTS]
for l, e in nouns.items():
    g = FIXG.get(l) or (max(e['g'], key=e['g'].get) if e['g'] else None)
    if not g and l in X: g = 'm'
    if not g: continue
    pl = {'œil': 'yeux', 'ciel': 'cieux'}.get(l) or e['pl'].get(g) or e['pl'].get('') or (l if l[-1] in 'sxz' else l + 's')
    out['n'][l] = [g, pl]
for l, e in adjs.items():
    fs = e.get('fs') or (l if l.endswith('e') else l + 'e')
    mp = e.get('mp') or (l if l[-1] in 'sx' else l + 's')
    fp = e.get('fp') or fs + 's'
    out['a'][l] = [fs, mp, fp]
json.dump(out, open('tr.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print({k: len(v) for k, v in out.items()}, 'manquants examinés :', len(missing))
