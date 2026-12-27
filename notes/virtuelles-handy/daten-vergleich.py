# Compares the data of the app before and after an update (folders pulled by update-probe.sh): python3 -I daten-vergleich.py <vorher> <nachher>
import json
import os
import sys

before, after = (os.path.join(folder, 'no_backup') for folder in sys.argv[1:3])


def files(root):
    return {os.path.relpath(os.path.join(folder, name), root) for folder, _, names in os.walk(root) for name in names}


old, new = files(before), files(after)
print('weg', sorted(old - new), 'neu', sorted(new - old))
for name in sorted(old & new):
    with open(os.path.join(before, name), 'rb') as one, open(os.path.join(after, name), 'rb') as two:
        a, b = one.read(), two.read()
    if a == b:
        print('gleich', name)
        continue
    try:
        x, y = json.loads(a), json.loads(b)
        note = str(sorted(key for key in {*x, *y} if x.get(key) != y.get(key)))[:300] if isinstance(x, dict) and isinstance(y, dict) else f'{len(x)} -> {len(y)}'
    except (ValueError, TypeError):
        note = 'kein JSON'
    print('anders', name, len(a), len(b), note)
