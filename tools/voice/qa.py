import sys,numpy as np,librosa
sys.path.insert(0,'.')
import bsipa, ph
EQ={'ʁ':'r','ɹ':'r','ʀ':'r','ɾ':'r','g':'ɡ','ɣ':'ɡ','x':'k','q':'k','ɨ':'@','ə':'@','ɛ':'e','ɔ':'o','ʌ':'a','ɑ':'a','ɐ':'a','y':'u','ʊ':'u','ɪ':'i','ʒ':'ʃ','ɟ':'ɡ','θ':'t','ð':'d','ø':'@','œ':'@'}
VOW=set('aeiou@')
def n1(p): p=p.replace('ː','').rstrip('0123456789'); return EQ.get(p,p)
def exp_ph(bs): return [n1(c) for c in bsipa.text(bs).replace('ˈ','').replace('ː','') if c not in ' .,!?;:…']
def align(r,e):
    n,m=len(r),len(e); D=np.zeros((n+1,m+1),int); D[:,0]=range(n+1); D[0,:]=range(m+1)
    for i in range(1,n+1):
        for j in range(1,m+1): D[i,j]=min(D[i-1,j]+1,D[i,j-1]+1,D[i-1,j-1]+(r[i-1]!=e[j-1]))
    # dernier phonème reconnu aligné (match/subst) avec le dernier phonème attendu
    i,j=n,m; last=None
    while i>0 and j>0:
        if D[i,j]==D[i-1,j-1]+(r[i-1]!=e[j-1]):
            if last is None: last=i-1
            i-=1;j-=1
        elif D[i,j]==D[i-1,j]+1: i-=1
        else: j-=1
    return D[n,m],last
def check(w24,bs):
    """Renvoie (score 0..1, wav rogné de la syllabe parasite finale)."""
    e=exp_ph(bs); w16=librosa.resample(w24,orig_sr=24000,target_sr=16000)
    P=ph.phones_t(w16); r=[n1(p[0]) for p in P]
    if not r: return 0.0,w24,''
    d,last=align(r,e); out=w24
    # dernière consonne reconnue (le j compte : souvent un g/k mouillé)
    lc=max([i for i,t in enumerate(r) if t not in VOW] or [-1]); last=lc if lc>=0 else None
    tail=r[last+1:] if last is not None else []
    if last is not None and tail and e[-1] not in VOW and all(t in VOW for t in tail):
        cut=int((P[last][2]+1)*0.02*24000)+int(0.05*24000)
        out=w24[:cut].copy(); f=int(0.03*24000); out[-f:]*=np.linspace(1,0,f)
        d=align(r[:last+1],e)[0]
    return 1-d/max(len(e),1),out,''.join(r)
