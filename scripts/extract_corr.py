import re,sys,json
lines=open(sys.argv[1],encoding='utf-8',errors='replace').read().split('\n')
out=[]
i=0
while i<len(lines):
    m=re.match(r'^MFS ([A-Za-z]+\d+) Plate-wide correlation',lines[i])
    if m:
        code=m.group(1); j=i+1; buf=[]
        while j<len(lines) and not re.match(r'^(MFS [A-Za-z]+\d+\s*$|Table \d|MFS [A-Za-z]+\d+:|\d+$)',lines[j]) and j<i+80:
            buf.append(lines[j]); j+=1
        # join continuation lines
        entries=[]
        for l in buf:
            if re.match(r'^[A-Z][A-Za-z .\-/()]{1,40}:',l): entries.append(l.strip())
            elif entries: entries[-1]+=' '+l.strip()
        for e in entries:
            c,_,t=e.partition(':'); out.append((code,c.strip(),t.strip()))
        i=j
    else: i+=1
json.dump(out,open(sys.argv[2],'w'),indent=0,ensure_ascii=False)
from collections import Counter
print(len(out)); print(Counter(c for _,c,_ in out).most_common(60))
print(len(set(c for c,_,_ in out)))
