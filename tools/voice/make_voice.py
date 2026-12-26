import json,os,sys,wave,unicodedata,re,subprocess,warnings; warnings.filterwarnings('ignore')
from multiprocessing import Pool
T=json.load(open('texts.json'))
def key(t):
    t=unicodedata.normalize('NFC',t.lower())
    t=re.sub(r'[-‐]',' ',t); t=re.sub(r'[.,!?:;«»"()…]',' ',t)
    return re.sub(r'\s+',' ',t).strip()
def fnv(s):
    h=0x811c9dc5
    for b in s.encode('utf-8'): h^=b; h=(h*0x01000193)&0xffffffff
    return '%08x'%h
items={}
for t,tts in T:
    k=key(t)
    if k and k not in items: items[k]=tts
NAZ="asetrate=22050*0.8,aresample=24000,atempo=0.95,asplit=3[a][b][c];[a]afftfilt=real='hypot(re\\,im)*cos((random(0)*2-1)*2*3.14)':imag='hypot(re\\,im)*sin((random(1)*2-1)*2*3.14)':win_size=256:overlap=0.75,highpass=f=250,volume=1.6[w];[b]lowpass=f=2800,volume=0.5[d];[c]asetrate=24000*0.75,aresample=24000,atempo=1.3333,lowpass=f=900,volume=0.35[s];[w][d][s]amix=inputs=3:normalize=0,aecho=0.8:0.6:70|140|260:0.35|0.25|0.15,highpass=f=60,alimiter=limit=0.9"
OUT='out'; os.makedirs(OUT+'/n',exist_ok=True); os.makedirs(OUT+'/z',exist_ok=True); os.makedirs('wav',exist_ok=True)
V=None
def init():
    global V,CFG
    from piper import PiperVoice,SynthesisConfig
    V=PiperVoice.load('fr-siwis-medium.onnx'); CFG=SynthesisConfig(length_scale=1.1,noise_scale=0.6,noise_w_scale=0.7)
def job(kv):
    k,tts=kv; h=fnv(k); wv=f'wav/{h}.wav'
    if not os.path.exists(f'{OUT}/z/{h}.ogg'):
        txt=tts.strip()
        if not re.search(r'[.!?]$',txt): txt+='.'
        with wave.open(wv,'wb') as w: V.synthesize_wav(txt,w,CFG)
        # coupe les silences au début et à la fin, normalise
        subprocess.run(['ffmpeg','-loglevel','error','-y','-i',wv,'-af','silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,apad=pad_dur=0.08,loudnorm=I=-18:TP=-2','-ar','24000','-ac','1','-c:a','libopus','-b:a','16k','-application','voip',f'{OUT}/n/{h}.ogg'],check=True)
        subprocess.run(['ffmpeg','-loglevel','error','-y','-i',wv,'-filter_complex','silenceremove=start_periods=1:start_threshold=-45dB,'+NAZ,'-ar','24000','-ac','1','-c:a','libopus','-b:a','16k',f'{OUT}/z/{h}.ogg'],check=True)
        os.remove(wv)
    return h
if __name__=='__main__':
    L=list(items.items()); n=int(sys.argv[1]) if len(sys.argv)>1 else len(L)
    with Pool(os.cpu_count(),initializer=init) as p: hs=p.map(job,L[:n],chunksize=8)
    json.dump(sorted(set(hs)),open(OUT+'/index.json','w'))
    print(len(L),'clips; done',n)
