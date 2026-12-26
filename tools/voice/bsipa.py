import re,unicodedata
LONG={'â':'aː','á':'aː','ê':'eː','é':'eː','î':'iː','í':'iː','ô':'oː','ó':'oː','û':'uː','ú':'uː','ä':'a','ë':'e','ï':'i','ö':'o','ü':'u'}
DI=[('sh','ʃ'),('kh','x'),('gh','ɣ'),('th','θ'),('dh','ð'),('ch','x'),('ng','ŋɡ'),('qu','kw')]
SG={'a':'a','e':'e','i':'i','o':'o','u':'u','y':'j','g':'ɡ','r':'r','c':'k','j':'dʒ','w':'w','x':'ks','b':'b','d':'d','f':'f','h':'h','k':'k','l':'l','m':'m','n':'n','p':'p','s':'s','t':'t','v':'v','z':'z','q':'k'}
V='aeiou'
def word(w):
    w=unicodedata.normalize('NFC',w.lower())
    out=[]; i=0
    while i<len(w):
        c=w[i]
        if c in LONG: out.append(LONG[c]); i+=1; continue
        two=w[i:i+2]; m=[b for a,b in DI if a==two]
        if m: out.append(m[0]); i+=2; continue
        if c in SG: out.append(SG[c])
        i+=1
    ph=''.join(out)
    # accent sur la première syllabe (si le mot a au moins 2 syllabes)
    nv=len(re.findall('[aeiou]',ph))
    if nv>=2 or (nv==1 and len(ph)>2):
        j=re.search('[aeiou]',ph).start(); k=j
        # remonte à la consonne d'attaque
        while k>0 and ph[k-1] not in V and ph[k-1]!='ː': k-=1
        ph=ph[:k]+'ˈ'+ph[k:]
    return ph
def text(t):
    t=t.replace('-',' ')
    toks=re.split(r"(\s+|[.,!?;:…]+)",t)
    o=''
    for x in toks:
        if re.fullmatch(r"[A-Za-zÀ-ÿ']+",x or ''): o+=word(x.replace("'",''))
        elif x and x.strip()=='' : o+=' '
        elif x: o+=x.replace('…','…')
    o=re.sub(r'\s+',' ',o).strip()
    if not re.search(r'[.!?]$',o): o+='.'
    return o
if __name__=='__main__':
    for s in ['Ash nazg durbatulûk, ash nazg gimbatul, ash nazg thrakatulûk, agh burzum-ishi krimpatul.','Mash fihiz ?','Uruk','Lugbúrz','ghâsh','Uglúk u bagronk sha pushdug Saruman-glob búbhosh skai!']: print(text(s))
