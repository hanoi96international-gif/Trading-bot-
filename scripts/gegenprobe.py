# Counter-proof of tests: each change of the list alone must make one of the tests fail, else no test notices it.
# Usage: python3 scripts/gegenprobe.py <file in the repo> <test files, comma separated> <list.json: [[name, old, new], …]>
# Works on copies in a temporary folder; the repo is not touched. Examples: notes/pool-suche/gegenproben/.
import json, os, shutil, subprocess, sys, tempfile
repo=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
path, tests, spec = sys.argv[1], sys.argv[2].split(','), json.load(open(sys.argv[3]))
from concurrent.futures import ThreadPoolExecutor
def copy():
    base=tempfile.mkdtemp(prefix='gegen-', dir=os.environ.get('S'))
    for part in ('src','test','scripts'): shutil.copytree(f'{repo}/{part}', f'{base}/{part}', symlinks=True)
    # what some tests only read (the manual, the Java part, the web app, a mock of the chain tests): the file to change is
    # copied, the rest linked
    for part in ('anleitung','android','web','docs','e2e','notes','node_modules'):
        if path.startswith(part+'/'): shutil.copytree(f'{repo}/{part}', f'{base}/{part}', symlinks=True)
        elif os.path.exists(f'{repo}/{part}'): os.symlink(f'{repo}/{part}', f'{base}/{part}')
    for f in ('package.json','tsconfig.json','README.md'): shutil.copy(f'{repo}/{f}', base)
    return base
def play(base):
    r=subprocess.run(['node','--import','tsx','--test',*[t if t.startswith('test/') else f'test/{t}' for t in tests]],cwd=base,capture_output=True,text=True,timeout=300)
    failed=[l[l.index(' - ')+3:] for l in r.stdout.splitlines() if l.strip().startswith('not ok')]
    ran=bool(failed) or any(l.strip().startswith('ok ') for l in r.stdout.splitlines())
    shutil.rmtree(base)
    return failed, ran, r.stderr[-200:]
def run(entry):
    name, old, new = entry
    base=copy()
    s=open(f'{base}/{path}').read()
    if s.count(old)!=1:
        shutil.rmtree(base)
        return f'?? {name}: Stelle {s.count(old)}-mal gefunden'
    open(f'{base}/{path}','w').write(s.replace(old,new))
    failed, ran, error = play(base)
    if not ran: return f'?? {name}: ES LIEF KEIN TEST: {error}'
    # (a file that cannot even be loaded: the change is no valid code, and that proves nothing)
    if failed and all(f.endswith('.test.ts') for f in failed): return f'?? {name}: DIE TESTDATEI LÄDT NICHT, die Änderung ist kein gültiger Code'
    return ('✔ ' if failed else '✘ KEIN TEST MERKT ES: ')+name+(f' → {failed[0][:90]}' if failed else '')
# a test that fails without any change notices nothing: it would call every line below noticed
failed, ran, error = play(copy())
if failed or not ran: sys.exit(f'Schon ohne Änderung: {failed[0][:120] if failed else "ES LIEF KEIN TEST: "+error}')
with ThreadPoolExecutor(3) as pool:
    for line in pool.map(run, spec): print(line, flush=True)
