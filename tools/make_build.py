"""Construit tools/build_fr.json à partir de tools/bridge_build.txt (mots relus à la main).

  mot==base         -> ["m", mot Parler Noir, base]          mot existant le plus proche
  mot=base          -> idem
  mot=base+suffixe  -> ["c", mot construit, explication, nature]  (-urm -al -amb -ûrz -arz -niz)
  mot=nar+base      -> ["c", ...]  contraire
  mot=a+b           -> ["c", ...]  mot composé
Les mots construits ne sont PAS officiels : l'appli les affiche comme tels.
"""
import json, re
d = json.load(open('words.json'))
BR = json.load(open('tools/bridge_fr.json'))
teach = lambda o: o['f'] != '?' and not o['f'].startswith('(') and '?' not in o['f']
def senses(f):
    f = re.sub(r'\([^)]*\)', '', f)
    return [s.strip(' !').lower() for s in re.split(r'[,;/]', f) if s.strip(' !')]
idx = {}
out, bad = {}, []
for o in d:
    if not teach(o): continue
    for i, s in enumerate(senses(o['f'])):
        idx.setdefault(s, []).append((i, len(o['w']), o))
        if s.startswith('se ') or s.startswith("s'"): idx.setdefault(s.split(' ', 1)[-1].lstrip("s'"), []).append((i + 1, len(o['w']), o))
def res(fr):
    if fr in idx: return sorted(idx[fr], key=lambda t: (t[0], t[1]))[0][2]['w']
    if fr in BR: return BR[fr][0]
    if fr in out: return out[fr][1]   # mot déjà construit plus haut dans le fichier
    return None
SUF = {'urm': ('n', 'nom abstrait'), 'al': ('n', 'celui qui'), 'amb': ('n', 'lieu'),
       'ûrz': ('adj', 'adjectif'), 'arz': ('adv', 'adverbe'), 'niz': ('n', 'féminin')}
root = lambda w: w.strip('-')
for line in open('tools/bridge_build.txt', encoding='utf-8'):
    line = line.strip()
    if not line or line.startswith('#'): continue
    fr, rhs = line.split('=', 1)
    near = rhs.startswith('=')
    rhs = rhs.lstrip('=')
    parts = rhs.split('+')
    if len(parts) == 1:
        if rhs == fr: continue
        w = res(rhs)
        if w: out[fr] = ['m', w, rhs]
        else: bad.append(line)
        continue
    a, b = parts
    if b in SUF:
        w = res(a)
        if not w: bad.append(line); continue
        out[fr] = ['c', root(w) + b, f'{root(w)} « {a} » + -{b} ({SUF[b][1]})', SUF[b][0]]
    elif a == 'nar':
        w = res(b)
        if not w: bad.append(line); continue
        out[fr] = ['c', 'nar' + root(w), f'nar- (contraire) + {root(w)} « {b} »', 'adj']
    else:
        wa, wb = res(a), res(b)
        if not (wa and wb): bad.append(line); continue
        out[fr] = ['c', root(wa) + root(wb), f'{root(wa)} « {a} » + {root(wb)} « {b} » (mot composé)', 'n']
json.dump(out, open('tools/build_fr.json', 'w'), ensure_ascii=False, indent=0)
print('m', sum(v[0] == 'm' for v in out.values()), 'c', sum(v[0] == 'c' for v in out.values()), 'non résolus', len(bad))
print('\n'.join(bad))
