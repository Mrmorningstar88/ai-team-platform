#!/usr/bin/env bash
# Temporary: generate B-roll with OpenAI Sora from prompts.json, publish outputs encrypted to owner.pub.
set -u
B=claude/project-thread-r1exm6; D=.github/sora; W=$(mktemp -d)
git config user.name "github-actions[bot]"; git config user.email "41898699+github-actions[bot]@users.noreply.github.com"
[ -n "${OPENAI_API_KEY:-}" ] && echo "openai key: yes" || { echo "openai key: NO"; exit 1; }
RUN=$(cat $D/go.txt | tr -dc 'a-z0-9-')
mkdir -p $W/out
python3 - "$W" "$D/prompts.json" <<'PY'
import json,subprocess,sys,os,time
W,P=sys.argv[1],sys.argv[2]; jobs=json.load(open(P)); K=os.environ['OPENAI_API_KEY']
def api(*a):
  p=subprocess.run(['curl','-sS','-w','\nHTTP%{http_code}','-H','Authorization: Bearer '+K,*a],capture_output=True,text=True)
  r=p.stdout; body,_,code=r.rpartition('\nHTTP')
  try: return json.loads(body)
  except Exception: return {'raw':body[:300],'code':code,'err':p.stderr[:300]}
ids={}
for j in jobs:
  for model in [j.get('model','sora-2-pro'),'sora-2']:
    r=api('https://api.openai.com/v1/videos','-F','model='+model,'--form-string','prompt='+j['prompt'],'-F','size='+j.get('size','1280x720'),'-F','seconds='+str(j.get('seconds',8)))
    if r.get('id'): ids[j['name']]=r['id']; print('started',j['name'],model,flush=True); break
    print('fail start',j['name'],model,str(r.get('error',r))[:300],flush=True)
t0=time.time()
while ids and time.time()-t0<2400:
  time.sleep(20)
  for n,i in list(ids.items()):
    r=api('https://api.openai.com/v1/videos/'+i)
    s=r.get('status')
    if s=='completed':
      subprocess.run(['curl','-s','-L','-H','Authorization: Bearer '+K,'https://api.openai.com/v1/videos/'+i+'/content','-o',f'{W}/out/{n}.mp4'])
      print('ok',n,os.path.getsize(f'{W}/out/{n}.mp4'),flush=True); del ids[n]
    elif s=='failed': print('failed',n,str(r.get('error'))[:300],flush=True); del ids[n]
print('left',list(ids))
PY
tar -cf $W/out.tar -C $W/out .; openssl rand -hex 32 > $W/ok
openssl enc -aes-256-cbc -pbkdf2 -pass file:$W/ok -in $W/out.tar -out $D/out-$RUN.enc
openssl pkeyutl -encrypt -pubin -inkey $D/owner.pub -pkeyopt rsa_padding_mode:oaep -in $W/ok -out $D/out-$RUN.key
git add $D/out-$RUN.enc $D/out-$RUN.key; git commit -qm "sora: encrypted output $RUN"; git pull -q --rebase origin $B; git push -q origin HEAD:$B
rm -rf $W; echo done
