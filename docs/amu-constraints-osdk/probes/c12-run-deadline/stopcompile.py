# Pause the compile step (amu-bootstrap compile) and see whether amu ends it.
# Usage: stopcompile.py CLI ENTRY PAUSE  (ENTRY must compile for long enough to catch)

import subprocess, sys, time, os, signal
cli,entry,pause=sys.argv[1],sys.argv[2],float(sys.argv[3])
t0=time.monotonic()
p=subprocess.Popen([cli,'run',entry],stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
target=None
while p.poll() is None and target is None:
    for l in subprocess.run(['ps','-A','-o','pid=,command='],capture_output=True,text=True).stdout.splitlines():
        f=l.split(None,1)
        if len(f)==2 and f[1].startswith('amu-bootstrap compile') : target=int(f[0])
    time.sleep(0.01)
ts=time.monotonic()
os.kill(target,signal.SIGSTOP); time.sleep(pause)
alive=True
try: os.kill(target,signal.SIGCONT)
except ProcessLookupError: alive=False
out=p.communicate()[0].decode().strip()
print(f'compile stopped {pause}s at t={ts-t0:.2f}s, alive at continue={alive}, exit={p.returncode} out={out!r} total={time.monotonic()-t0:.2f}s')
