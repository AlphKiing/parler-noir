import sys,numpy as np,librosa
sys.path.insert(0,'.'); from qa import n1,exp_ph,VOW
import ph
def semi(r,e):
    """Alignement : tout l'attendu doit être couvert, les phonèmes reconnus en trop à la fin sont gratuits.
    Renvoie (distance, index de fin dans r)."""
    n,m=len(r),len(e); D=np.zeros((n+1,m+1)); D[:,0]=np.arange(n+1)*0.5; D[0,:]=np.arange(m+1)
    for i in range(1,n+1):
        for j in range(1,m+1): D[i,j]=min(D[i-1,j]+1,D[i,j-1]+1,D[i-1,j-1]+(0 if r[i-1]==e[j-1] else 1))
    i=int(np.argmin(D[1:,m]-np.arange(n)*1e-3))+1   # à égalité, la fin la plus tardive
    return D[i,m],i
def check(w24,bs):
    e=exp_ph(bs); w16=librosa.resample(w24,orig_sr=24000,target_sr=16000)
    P=ph.phones_t(w16); r=[n1(p[0]) for p in P]
    if not r or not e: return 0.0,w24,''
    d,i=semi(r,e); out=w24
    if i<len(r):   # syllabes inventées après le mot : on coupe juste après le dernier son attendu
        a=int((P[i-1][2]+1)*0.02*24000)+int(0.06*24000); b=int(P[i][1]*0.02*24000)
        cut=min(max(a,int((P[i-1][2]+1)*0.02*24000)+600),max(b,a)) if b>0 else a
        out=w24[:cut].copy(); f=min(int(0.03*24000),len(out)//4); out[-f:]*=np.linspace(1,0,f)
    return 1-d/len(e),out,''.join(r[:i])+('|'+''.join(r[i:]) if i<len(r) else '')
