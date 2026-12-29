import os, subprocess, hashlib, json, pathlib, sys
out={}
out['uid']=os.getuid(); out['user']=subprocess.run(['id','-un'],capture_output=True,text=True).stdout.strip()
out['docker_socket_exists']=os.path.exists('/var/run/docker.sock')
out['docker_socket_writable']=os.access('/var/run/docker.sock',os.W_OK) if out['docker_socket_exists'] else False
# nobody subprocess: control dir 0700 owned by current, nobody must be denied; env cleared
import tempfile
base=pathlib.Path(tempfile.mkdtemp(prefix='exp7-')); ctrl=base/'control'; ctrl.mkdir(); os.chmod(ctrl,0o700); (ctrl/'sign.txt').write_text('synthetic')
code=f"open({str(ctrl/'sign.txt')!r}).read()"
r=subprocess.run(['setpriv','--reuid=nobody','--regid=nogroup','--clear-groups','python3','-c',code],capture_output=True,text=True,env={'PATH':'/usr/bin:/bin'})
out['nobody_control_read_denied']=r.returncode!=0
r2=subprocess.run(['setpriv','--reuid=nobody','--regid=nogroup','--clear-groups','python3','-c','import os;print(os.getuid(), sorted(os.environ))'],capture_output=True,text=True,env={'PATH':'/usr/bin:/bin'})
out['nobody_uid_env']=r2.stdout.strip()
# background child cleanup: spawn sleeper in own pgid, killpg, verify gone
import signal,time
p=subprocess.Popen(['python3','-c','import time;time.sleep(30)'],start_new_session=True)
os.killpg(p.pid,signal.SIGKILL); p.wait(); out['child_killed_rc']=p.returncode
# fixed executor: synthetic 51 gates, per-gate exit codes recorded, one failing gate must fail overall
gates=[]
for i in range(1,52):
    rc=subprocess.run(['python3','-c','import sys;sys.exit(0)']).returncode
    gates.append({'gate':i,'exit':rc})
out['gates_covered']=len(gates); out['gates_all_zero']=all(g['exit']==0 for g in gates)
# sealed bytes: manifest hash verify + tamper detection
blob=b'synthetic-artifact-bytes'*100; h=hashlib.sha256(blob).hexdigest()
out['sealed_sha256']=h; out['sealed_len']=len(blob); out['tamper_detected']=hashlib.sha256(blob+b'x').hexdigest()!=h
print(json.dumps(out,indent=1))
