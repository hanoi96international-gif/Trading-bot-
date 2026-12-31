# Counter-proof of tests: each change of the list alone must make one of the tests fail, else no test notices it.
# Usage: python3 scripts/gegenprobe.py <file in the repo> <test files, comma separated> <list.json: [[name, old, new], …]>
# Works on copies in a temporary folder; the repo is not touched. Examples: notes/pool-suche/gegenproben/.
import json, os, shutil, subprocess, sys, tempfile
repo=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
path, tests, spec = sys.argv[1], sys.argv[2].split(','), json.load(open(sys.argv[3]))
from concurrent.futures import ThreadPoolExecutor
def run(entry):
    name, old, new = entry
    base=tempfile.mkdtemp(prefix='gegen-', dir=os.environ.get('S'))
    for part in ('src','test','scripts','e2e'):
        shutil.copytree(f'{repo}/{part}', f'{base}/{part}', symlinks=True, ignore=shutil.ignore_patterns('.soldeps','metadex-slipstream-public','*-artefakte','pancake-v3-contracts','_mess','suche')) if part!='e2e' else None
    os.symlink(f'{repo}/node_modules', f'{base}/node_modules')
    for f in ('package.json','tsconfig.json'): shutil.copy(f'{repo}/{f}', base)
    s=open(f'{base}/{path}').read()
    if s.count(old)!=1: return f'?? {name}: Stelle {s.count(old)}-mal gefunden'
    open(f'{base}/{path}','w').write(s.replace(old,new))
    r=subprocess.run(['node','--import','tsx','--test',*[t if t.startswith('test/') else f'test/{t}' for t in tests]],cwd=base,capture_output=True,text=True,timeout=300)
    failed=[l[l.index(' - ')+3:] for l in r.stdout.splitlines() if l.strip().startswith('not ok')]
    shutil.rmtree(base)
    if not failed and not any(l.strip().startswith('ok ') for l in r.stdout.splitlines()): return f'?? {name}: ES LIEF KEIN TEST: {r.stderr[-200:]}'
    return ('✔ ' if failed else '✘ KEIN TEST MERKT ES: ')+name+(f' → {failed[0][:90]}' if failed else '')
with ThreadPoolExecutor(3) as pool:
    for line in pool.map(run, spec): print(line, flush=True)
