# Time each phase of `amu-cli run` by watching its descendant processes.
# Usage: phases.py CLI ENTRY LOCK|- RUNS

import subprocess, sys, time, os
cli,entry,lock,n=sys.argv[1],sys.argv[2],sys.argv[3],int(sys.argv[4])
def tree(pid):
    rows=[]
    for l in subprocess.run(['ps','-A','-o','pid=,ppid=,command='],capture_output=True,text=True).stdout.splitlines():
        f=l.split(None,2)
        if len(f)>=2 and f[0].isdigit(): rows.append((int(f[0]),int(f[1]),f[2] if len(f)>2 else ''))
    kids={pid}; changed=True
    while changed:
        changed=False
        for a,b,c in rows:
            if b in kids and a not in kids: kids.add(a); changed=True
    return [(a,c) for a,b,c in rows if a in kids and a!=pid]
for k in range(n):
    load=os.getloadavg()[0]
    t0=time.monotonic()
    p=subprocess.Popen([cli,'run',entry]+(['--source-lock',lock] if lock!='-' else []),stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
    first={}; last={}
    while p.poll() is None:
        now=time.monotonic()
        for a,c in tree(p.pid):
            name=(c.split()[0].rsplit('/',1)[-1] if c else '?')+(' '+c.split()[1] if len(c.split())>1 and 'bootstrap' in c else '')
            first.setdefault(name,now-t0); last[name]=now-t0
        time.sleep(0.005)
    t1=time.monotonic(); out=p.stdout.read().decode().strip()
    ph=' '.join(f'{k2}[{first[k2]:.2f}-{last[k2]:.2f}]' for k2 in sorted(first,key=first.get))
    print(f'run {k}: out={out!r} load1={load:.0f} total={t1-t0:.2f}s {ph}')
