# Pause the guest (process named amu-program) shortly after it starts and see
# whether amu still ends it at 5 s. Usage: stopguest.py CLI loop.kotoba PAUSE
import subprocess, sys, time, os, signal, resource
cli, entry, pause = sys.argv[1], sys.argv[2], float(sys.argv[3])
r0 = resource.getrusage(resource.RUSAGE_CHILDREN)
t0 = time.monotonic()
p = subprocess.Popen([cli, 'run', entry], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
guest = None
while p.poll() is None and guest is None:
    for l in subprocess.run(['ps', '-A', '-o', 'pid=,command='], capture_output=True, text=True).stdout.splitlines():
        f = l.split(None, 1)
        if len(f) == 2 and f[1].startswith('amu-program'):
            guest, tg = int(f[0]), time.monotonic()
    time.sleep(0.01)
time.sleep(0.5)
os.kill(guest, signal.SIGSTOP)
time.sleep(pause)
try:
    os.kill(guest, signal.SIGCONT); alive = True
except ProcessLookupError:
    alive = False
out = p.communicate()[0].decode().strip()
r1 = resource.getrusage(resource.RUSAGE_CHILDREN)
cpu = (r1.ru_utime - r0.ru_utime) + (r1.ru_stime - r0.ru_stime)
print(f'pause={pause}s alive_at_continue={alive} exit={p.returncode} out={out!r} '
      f'guest_wall={time.monotonic() - tg:.2f}s child_cpu={cpu:.2f}s')
