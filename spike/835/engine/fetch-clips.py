import json,sys,urllib.request,subprocess,os
out=sys.argv[1]; picks=[]
for off in range(0,2600,200):
    u=f"https://datasets-server.huggingface.co/rows?dataset=openslr%2Flibrispeech_asr&config=clean&split=test&offset={off}&length=40"
    try: rows=json.load(urllib.request.urlopen(u))["rows"]
    except Exception as e: print(off,e); continue
    for r in rows:
        x=r["row"]; raw=f"{out}/{x['id']}.src"
        n=len(x["text"].split())
        if not 24<=n<=34: continue
        urllib.request.urlretrieve(x["audio"][0]["src"],raw)
        wav=f"{out}/{x['id']}.wav"
        subprocess.run(["ffmpeg","-v","error","-y","-i",raw,"-ar","16000","-ac","1","-c:a","pcm_s16le",wav],check=True)
        os.remove(raw); d=(os.path.getsize(wav)-44)/32000
        if 9.3<=d<=10.0:
            subprocess.run(["ffmpeg","-v","error","-y","-i",wav,"-af","apad=whole_dur=10","-t","10","-c:a","pcm_s16le","-bitexact",wav+".p.wav"],check=True)
            os.replace(wav+".p.wav",wav); picks.append({"id":x["id"],"speech":round(d,2),"text":x["text"]}); print(x["id"],d); break
        os.remove(wav)
json.dump(picks,open(f"{out}/clips.json","w"),indent=1)
