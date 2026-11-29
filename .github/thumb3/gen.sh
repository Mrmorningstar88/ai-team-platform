#!/usr/bin/env bash
# Handshake: publish a one-time public key, wait for encrypted inputs, call OpenAI,
# publish outputs encrypted to owner.pub. Nothing readable is ever committed or logged.
set -u
B=claude/project-thread-s4c5b5; D=.github/thumb3; W=$(mktemp -d)
git config user.name "github-actions[bot]"; git config user.email "41898699+github-actions[bot]@users.noreply.github.com"
[ -n "${OPENAI_API_KEY:-}" ] && echo "openai key: yes" || { echo "openai key: NO"; exit 1; }
RUN=$(cat $D/go.txt | tr -dc 'a-z0-9-')
openssl genrsa -out $W/r.key 3072 2>/dev/null; openssl rsa -in $W/r.key -pubout -out $D/runner-$RUN.pub 2>/dev/null
git add $D/runner-$RUN.pub; git commit -qm "thumb3: runner key $RUN"; git pull -q --rebase origin $B; git push -q origin HEAD:$B
for i in $(seq 1 80); do
  sleep 15; git pull -q --rebase origin $B
  [ -f $D/in-$RUN.enc ] && [ -f $D/in-$RUN.key ] && break
done
[ -f $D/in-$RUN.enc ] || { echo "no inputs"; exit 1; }
openssl pkeyutl -decrypt -inkey $W/r.key -pkeyopt rsa_padding_mode:oaep -in $D/in-$RUN.key -out $W/k
openssl enc -d -aes-256-cbc -pbkdf2 -pass file:$W/k -in $D/in-$RUN.enc -out $W/in.tar
mkdir -p $W/in $W/out; tar -xf $W/in.tar -C $W/in
python3 - "$W" <<'PY'
import json,base64,subprocess,sys,os
W=sys.argv[1]; jobs=json.load(open(f'{W}/in/jobs.json'))
for j in jobs:
  for model in ['gpt-image-2','gpt-image-1.5','gpt-image-1']:
    args=['curl','-s','https://api.openai.com/v1/images/edits','-H','Authorization: Bearer '+os.environ['OPENAI_API_KEY'],
      '-F','model='+model,'-F','size='+j['size'],'-F','quality=high','-F','n='+str(j.get('n',2)),'-F','input_fidelity=high',
      '--form-string','prompt='+j['prompt'],'-o',f'{W}/resp.json','--max-time','900']
    for f in j['images']: args[9:9]=['-F',f'image[]=@{W}/in/{f}']
    if j.get('mask'): args[9:9]=['-F',f"mask=@{W}/in/{j['mask']}"]
    subprocess.run(args)
    try: r=json.load(open(f'{W}/resp.json'))
    except Exception as e: print('bad json',j['name'],model); continue
    if 'data' not in r: print('fail',j['name'],model,str(r.get('error',{}).get('code')),str(r.get('error',{}).get('message'))[:200]); continue
    for i,d in enumerate(r['data']): open(f"{W}/out/{j['name']}-{i}.png",'wb').write(base64.b64decode(d['b64_json']))
    print('ok',j['name'],model,len(r['data'])); break
PY
rm -f $W/resp.json
tar -cf $W/out.tar -C $W/out .; openssl rand -hex 32 > $W/ok
openssl enc -aes-256-cbc -pbkdf2 -pass file:$W/ok -in $W/out.tar -out $D/out-$RUN.enc
openssl pkeyutl -encrypt -pubin -inkey $D/owner.pub -pkeyopt rsa_padding_mode:oaep -in $W/ok -out $D/out-$RUN.key
git rm -q $D/in-$RUN.enc $D/in-$RUN.key $D/runner-$RUN.pub; git add $D/out-$RUN.enc $D/out-$RUN.key
git commit -qm "thumb3: encrypted output $RUN"; git pull -q --rebase origin $B; git push -q origin HEAD:$B
rm -rf $W; echo done
