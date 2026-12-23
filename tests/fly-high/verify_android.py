"""Compare release payloads without installing or extracting the app."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import zipfile

root = Path(__file__).resolve().parents[2]
public = root / 'public' / 'fly-high'
folder = Path(sys.argv[1])
with tempfile.TemporaryDirectory() as temp:
    export = Path(temp) / 'commands.json'
    subprocess.run(['node', str(root/'native/fly-high/android/export.mjs'), str(export)], check=True)
    commands = json.loads(export.read_bytes())

for name, prefix in [('SpiciFlyHigh-debug.apk', ''), ('SpiciFlyHigh-unsigned.aab', 'base/')]:
    with zipfile.ZipFile(folder/name) as package:
        if package.testzip() or len(package.namelist()) != len(set(package.namelist())):
            raise ValueError('Archive integrity error')
        if any(p.lower().endswith(('.keystore','.jks','.p12','.pem','.env')) for p in package.namelist()):
            raise ValueError('Unexpected credential file')
        if not any(p.startswith(prefix+'res/drawable') and p.endswith('/spici.png') for p in package.namelist()):
            raise ValueError('Missing Spici icon')
        assets = prefix+'assets/'
        if json.loads(package.read(assets+'commands.json')) != commands:
            raise ValueError('Stale command map')
        for notice in ['android-privacy.txt','android-terms.txt']:
            if package.read(assets+notice) != (public/notice).read_bytes():
                raise ValueError('Notice mismatch: '+notice)
        print(name, 'verified icon, command map, notices and archive integrity')
