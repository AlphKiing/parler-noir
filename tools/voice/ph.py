import json,torch,numpy as np,soundfile as sf,sys,warnings; warnings.filterwarnings('ignore')
from transformers import Wav2Vec2ForCTC
import librosa
D='w2v'  # modèle facebook/wav2vec2-lv-60-espeak-cv-ft
V={v:k for k,v in json.load(open(D+'/vocab.json')).items()}
M=Wav2Vec2ForCTC.from_pretrained(D).eval(); torch.set_num_threads(4)
def phones(path):
    w,sr=sf.read(path,dtype='float32')
    if w.ndim>1: w=w.mean(1)
    if sr!=16000: w=librosa.resample(w,orig_sr=sr,target_sr=16000)
    w=(w-w.mean())/(w.std()+1e-7)
    with torch.inference_mode(): ids=M(torch.tensor(w)[None]).logits[0].argmax(-1).tolist()
    out=[];p=None
    for i in ids:
        if i!=p and V[i] not in ('<pad>','<s>','</s>','<unk>','|'): out.append(V[i])
        p=i
    return ' '.join(out)
if __name__=='__main__':
    for f in sys.argv[1:]: print(f.split('/')[-1], '|', phones(f))

def phones_t(w16):
    """w16 : float32 16 kHz. Renvoie [(phonème, frame début, frame fin)], 1 frame = 20 ms."""
    x=(w16-w16.mean())/(w16.std()+1e-7)
    with torch.inference_mode(): ids=M(torch.tensor(x)[None]).logits[0].argmax(-1).tolist()
    out=[];p=None
    for t,i in enumerate(ids):
        tok=V[i]
        if tok in ('<pad>','<s>','</s>','<unk>','|'): p=i; continue
        if i!=p: out.append([tok,t,t])
        else: out[-1][2]=t
        p=i
    return out
