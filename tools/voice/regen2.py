# Pour chaque extrait : coupe les syllabes inventées ; si la prononciation reste mauvaise,
# régénère (mot répété 3 fois puis découpé, plusieurs graphies et tirages) et garde la meilleure prise.
import warnings,sys,re,json,os,torch,numpy as np,soundfile as sf,librosa; warnings.filterwarnings('ignore')
sys.path.insert(0,'.'); import qa2
from TTS.tts.configs.xtts_config import XttsConfig
from TTS.tts.models.xtts import Xtts
OK=0.7
cfg=XttsConfig(); cfg.load_json('m/config.json'); m=Xtts.init_from_config(cfg); m.load_checkpoint(cfg,checkpoint_dir='m',use_deepspeed=False); m.eval()
lat,emb=torch.load('cond.pt'); torch.manual_seed(11)
R=json.load(open('qa.json')); G=json.load(open('regen2.json')) if os.path.exists('regen2.json') else {}
os.makedirs('out/v2',exist_ok=True)
def variants(tts):
    a=re.sub(r'ch\b','che',tts)
    b=re.sub(r'([bcdfgkmnprstvz])ue?\b',r'\1',a); b=re.sub(r'([bdfgkmnprstvz])e\b',r'\1',b)
    v=[]
    for x in (b,tts,a):
        if x not in v: v.append(x)
    return v[:2]
def gen(txt,temp):
    with torch.inference_mode(): return np.array(m.inference(txt,'fr',lat,emb,temperature=temp,repetition_penalty=5.0,speed=0.95,enable_text_splitting=False)['wav'],dtype=np.float32)
def segs(w,sr=24000):
    iv=librosa.effects.split(w,top_db=35,frame_length=1024,hop_length=256); mer=[]
    for a,b in iv:
        if mer and a-mer[-1][1]<0.2*sr: mer[-1][1]=b
        else: mer.append([a,b])
    return [w[max(0,a-1200):b+3600] for a,b in mer if b-a>0.12*sr]
cap=lambda s:s[0].upper()+s[1:]
log=open('regen2.log','a'); t0=__import__('time').time()
for n,(h,x) in enumerate(R.items()):
    if h in G: continue
    t,tts=x[0],x[1]
    w,_=sf.read(f'out/wav/{h}.wav',dtype='float32'); best=qa2.check(w,t)
    nw=len(t.split())
    if best[0]<OK:
        for v in variants(tts):
            v=cap(v.strip().rstrip('.!?')); 
            for temp in (0.5,):
                if nw<=3:
                    w=gen(' ... '.join([v+'.']*3),temp); cands=segs(w)
                else:
                    w=gen(v+'.',temp); cands=[w] if len(w)/24000<0.11*len(v)+1.5 else []
                for c in cands:
                    r=qa2.check(c,t)
                    if r[0]>best[0]+1e-3: best=r
                if best[0]>=0.9: break
            if best[0]>=0.9: break
    sf.write(f'out/v2/{h}.wav',best[1],24000); G[h]=[x[2],round(best[0],3),best[2]]
    log.write(f'{n} {h} {t} {x[2]:.2f}->{best[0]:.2f} {best[2]}\n'); log.flush()
    if n%25==0: json.dump(G,open('regen2.json','w'),ensure_ascii=False)
json.dump(G,open('regen2.json','w'),ensure_ascii=False); log.write(f'DONE {__import__("time").time()-t0:.0f}s\n')
