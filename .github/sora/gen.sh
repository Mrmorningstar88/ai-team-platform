#!/usr/bin/env bash
# Temporary: x402 video tests. jobs.json lists jobs:
#  kind=image -> gpt-image stills; kind=astra -> GPT Astra writes animation code from a brief file.
# Outputs are committed encrypted to owner.pub.
set -u
B=claude/project-thread-r1exm6; D=.github/sora; W=$(mktemp -d)
git config user.name "github-actions[bot]"; git config user.email "41898699+github-actions[bot]@users.noreply.github.com"
[ -n "${OPENAI_API_KEY:-}" ] && echo "openai key: yes" || { echo "openai key: NO"; exit 1; }
RUN=$(cat $D/go.txt | tr -dc 'a-z0-9-')
mkdir -p $W/out
python3 - "$W" "$D" <<'PY'
import json,subprocess,sys,os,base64,threading
W,D=sys.argv[1],sys.argv[2]; jobs=json.load(open(f'{D}/jobs.json')); K=os.environ['OPENAI_API_KEY']
def post(url,payload,name):
  pf=f'{W}/req-{name}.json'; json.dump(payload,open(pf,'w'))
  p=subprocess.run(['curl','-sS','--max-time','1700','-w','\nHTTP%{http_code}','-H','Authorization: Bearer '+K,'-H','Content-Type: application/json','-d','@'+pf,url],capture_output=True,text=True)
  body,_,code=p.stdout.rpartition('\nHTTP')
  try: return json.loads(body),code
  except Exception: return {'raw':body[:300],'err':p.stderr[:300]},code
def run(j):
  n=j['name']
  if j['kind']=='image':
    for model in ['gpt-image-2','gpt-image-1.5','gpt-image-1']:
      r,c=post('https://api.openai.com/v1/images/generations',{'model':model,'prompt':j['prompt'],'size':j.get('size','1536x1024'),'quality':'high','n':1},n)
      if 'data' in r:
        open(f'{W}/out/{n}.png','wb').write(base64.b64decode(r['data'][0]['b64_json'])); print('ok',n,model,flush=True); return
      print('fail',n,model,c,str(r.get('error',r))[:300],flush=True)
  else:
    brief=open(f"{D}/{j['brief']}").read()
    for model in ['gpt-6.2-astra','gpt-6-astra']:
      r,c=post('https://api.openai.com/v1/responses',{'model':model,'input':brief,'reasoning':{'effort':'high'},'max_output_tokens':60000},n)
      txt=''
      for o in r.get('output',[]) or []:
        for cc in o.get('content',[]) or []:
          if cc.get('type')=='output_text': txt+=cc.get('text','')
      if txt:
        open(f'{W}/out/{n}.md','w').write(txt); print('ok',n,model,len(txt),json.dumps(r.get('usage',{}))[:300],flush=True); return
      print('fail',n,model,c,str(r.get('error',r))[:300],flush=True)
ts=[threading.Thread(target=run,args=(j,)) for j in jobs]
[t.start() for t in ts]; [t.join() for t in ts]
PY
tar -cf $W/out.tar -C $W/out .; openssl rand -hex 32 > $W/ok
openssl enc -aes-256-cbc -pbkdf2 -pass file:$W/ok -in $W/out.tar -out $D/out-$RUN.enc
openssl pkeyutl -encrypt -pubin -inkey $D/owner.pub -pkeyopt rsa_padding_mode:oaep -in $W/ok -out $D/out-$RUN.key
git add $D/out-$RUN.enc $D/out-$RUN.key; git commit -qm "sora: encrypted output $RUN"; git pull -q --rebase origin $B; git push -q origin HEAD:$B
rm -rf $W; echo done
