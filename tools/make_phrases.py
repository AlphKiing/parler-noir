"""Fabrique des phrases simples pour les unités du dictionnaire (phrases.json).

Seules les règles des premières leçons de la Black Speech School sont utilisées :
  ash N = un N ; N+um (ou +m après voyelle) = le/la N ; za N = les N ;
  nombres devant le nom sans pluriel (krul N = deux N) ;
  verbe au présent + -â (sujet singulier) / -û (sujet pluriel) ;
  adjectif après le nom (ash olog A = un troll A).
Le français est accordé avec Lexique 3.83 (genre, pluriel) et conjugué avec verbecc.
"""
import json, sys, re, csv, unicodedata
LEX = sys.argv[1]
d = json.load(open('words.json'))
teach = lambda o: o['f'] != '?' and not o['f'].startswith('(') and not re.search('fix|clitic', o['p'])

nom, adj, verbs, verbf = {}, {}, set(), {}
fq = {}
for r in csv.DictReader(open(LEX, encoding='utf-8'), delimiter='\t'):
    o, l, c, g, n = r['ortho'], r['lemme'], r['cgram'], r['genre'], r['nombre']
    k = (o, 'NOM' if c == 'NOM' else 'X' if c in ('ADJ', 'VER') else '-'); fq[k] = fq.get(k, 0) + float(r['freqfilms2'] or 0) + float(r['freqlivres'] or 0)
    if c == 'NOM':
        e = nom.setdefault(l, {'g': set(), 'pl': None, 'pls': {}, 'phon': None})
        if o == l and g: e['g'].add(g)
        if o == l and not e['phon']: e['phon'] = r['phon']
        if n == 'p' and o != l: e['pls'].setdefault(g, o)
    elif c == 'VER':
        verbs.add(l)
    elif c == 'ADJ':
        e = adj.setdefault(l, {})
        if g == 'm' and n == 'p': e['mp'] = o
GENDER_FIX = {'orque': 'm', 'tour': 'f', 'livre': 'm', 'manche': 'f', 'poste': 'm', 'mode': 'f', 'voile': 'f', 'mémoire': 'f', 'page': 'f', 'vase': 'm', 'moule': 'm', 'somme': 'f', 'crêpe': 'f', 'critique': 'f', 'aide': 'f', 'garde': 'm', 'enseigne': 'f', 'pendule': 'f', 'solde': 'm', 'physique': 'm', 'mousse': 'f', 'greffe': 'f', 'faux': 'f'}
H_MUET = {'homme', 'heure', 'herbe', 'hiver', 'histoire', 'honneur', 'huile', 'habit', 'haleine', 'harmonie', 'héritage', 'hirondelle', 'horizon', 'horloge', 'humain', 'humeur', 'hymne', 'hameçon', 'hôte', 'hôpital', 'habitant', 'hermine', 'hiboux', 'hydre', 'hutte_no'}

import logging; logging.disable(logging.CRITICAL)
from verbecc import CompleteConjugator
cg = CompleteConjugator('fr')
def conj(inf):
    try:
        c = json.loads(cg.conjugate(inf).to_json())['moods']['indicatif']['présent']
        s3 = [x['c'][0] for x in c if x['pr'] == 'il'][0].split(' ', 1)[1]
        p3 = [x['c'][0] for x in c if x['pr'] == 'ils'][0].split(' ', 1)[1]
        return s3, p3
    except Exception:
        return None

def first(f):
    s = re.split(r'[,;]', f)[0].strip()
    return s if s and '(' not in s and '/' not in s else None

def noun(fr):
    ws = fr.split()
    if len(ws) > 3 or fr[0].isupper(): return None
    h = ws[0].lower(); e = nom.get(h)
    if len(ws) == 1 and fq.get((h, 'X'), 0) > fq.get((h, 'NOM'), 0): return None
    if not e: return None
    g = GENDER_FIX.get(h) or (next(iter(e['g'])) if len(e['g']) == 1 else None)
    if not g: return None
    pl = e['pls'].get(g) or e['pls'].get('') or (h if h[-1] in 'sxz' else h + 's')
    vow = (e['phon'] or 'x')[0] in 'aeiouyEOo2951@§' and (not h.startswith('h') or h in H_MUET)
    rest = ws[1:]
    if len(rest) == 1 and (rest[0] in adj or rest[0][:-1] in adj) and rest[0][-1] not in 'sx': rest = [rest[0] + 's']
    return {'g': g, 'sg': fr, 'pl': ' '.join([pl] + rest), 'v': vow}

def det_def(n):
    return ("l'" if n['v'] else 'le ' if n['g'] == 'm' else 'la ') + n['sg']
def det_ind(n):
    return ('un ' if n['g'] == 'm' else 'une ') + n['sg']
def art(w):
    return w + ('m' if w[-1] in 'aeiouâêîôûáéíóú' else 'um')

COUNT = {'people', 'race', 'animal', 'anatomy', 'building', 'tool', 'cloth', 'warfare', 'botany', 'terrain', 'technology', 'arda', 'music', 'vehicle', 'container', 'profession', 'armor'}
CONCRETE = COUNT | {'food', 'water', 'weather', 'material', 'fire', 'cosmic'}
NUMS = [('krul', 'deux'), ('krig', 'trois'), ('hant', 'quatre')]

out, stats = {}, {'n': 0, 'v': 0, 'adj': 0}
i = 0
for o in d:
    if not teach(o): continue
    w, f, p, c = o['w'], o['f'], o['p'], o['c']
    fr = first(f)
    if not fr or ' ' in w.strip('-') or w[0].isupper(): continue
    S = []
    if p == 'n' and c in CONCRETE:
        n = noun(fr)
        if n:
            if c in COUNT and fr not in ('entrailles',):
                a, b = NUMS[i % 3]; i += 1
                S.append([f'{a} {w}', f'{b} {n["pl"]}'])
            S.append([f'urukum kinâ {art(w)}', f"l'orque voit {det_def(n)}"])
            stats['n'] += 1
    elif p == 'v' and w.endswith('-'):
        inf = fr.split()[0] if len(fr.split()) == 1 else None
        if inf and inf in verbs:
            cj = conj(inf)
            if cj:
                r = w[:-1]
                S.append([f'urukum {r}â', f"l'orque {cj[0]}"])
                S.append([f'za tark {r}û', f'les humains {cj[1]}'])
                stats['v'] += 1
    elif p == 'adj' and ' ' not in fr:
        mp = adj.get(fr, {}).get('mp') or (fr if fr[-1] in 'sx' else fr + 's')
        if fr in adj:
            S.append([f'ash olog {w}', f'un troll {fr}'])
            S.append([f'za uruk {w}', f'les orques {mp}'])
            stats['adj'] += 1
    if S: out[w + '|' + f] = S
json.dump(out, open('phrases.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(out), stats)
