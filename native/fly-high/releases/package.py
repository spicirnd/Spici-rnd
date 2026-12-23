"""Bundle only the explicit local preview artifacts, without keys or workspace data."""
import hashlib
from pathlib import Path
import subprocess
import sys
import tempfile
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

base = Path(__file__).resolve().parents[1]
repo = base.parents[1]
android = base/'android/out/0.2.0'
output = base/'releases/out/Spici-Fly-High-preview.zip'
files = {
    'README.md': base/'releases/README.md',
    'Windows/SpiciFlyHigh-0.2.0.msi': base/'windows/out/SpiciFlyHigh-0.2.0.msi',
    'Linux/SpiciFlyHigh-x86_64.AppImage': base/'linux/out/SpiciFlyHigh-x86_64.AppImage',
    'Android/SpiciFlyHigh-debug.apk': android/'SpiciFlyHigh-debug.apk',
    'Android/SpiciFlyHigh-unsigned.aab': android/'SpiciFlyHigh-unsigned.aab',
    'Android/android-privacy.txt': repo/'public/fly-high/android-privacy.txt',
    'Android/android-terms.txt': repo/'public/fly-high/android-terms.txt',
}
for name in ['FlyHigh.swift','FlyHigh.entitlements','project.yml']:
    files['Apple/'+name] = base/'apple'/name
for name in ['manifest.json','action.js','guide.js']:
    files['TabGuide/'+name] = base/'tab-guide'/name


def add(bundle, name, data):
    info = ZipInfo(name)
    info.create_system = 3
    info.external_attr = (0o100755 if name.endswith('.AppImage') else 0o100644) << 16
    bundle.writestr(info, data, compress_type=ZIP_DEFLATED)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def build():
    subprocess.run([sys.executable, '-B', str(repo/'tests/fly-high/verify_android.py'), str(android)],check=True)
    output.parent.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        commands = Path(tmp)/'commands.json'
        subprocess.run(['node',str(base/'commands.mjs'),str(commands)],check=True)
        payload = {**files, 'Apple/commands.json':commands}
        archive = Path(tmp)/output.name
        hashes = {}
        with ZipFile(archive,'x') as bundle:
            for name, path in sorted(payload.items()):
                data = path.read_bytes()
                if not data:
                    raise ValueError(name)
                add(bundle,name,data)
                hashes[name] = digest(data)
            add(bundle,'SHA256SUMS',''.join(f'{value}  {key}\n' for key,value in hashes.items()).encode())
        with ZipFile(archive) as bundle:
            if bundle.testzip() or set(bundle.namelist()) != set(hashes) | {'SHA256SUMS'}:
                raise ValueError('Archive validation failed')
            for name, value in hashes.items():
                if digest(bundle.read(name)) != value:
                    raise ValueError(name)
        if output.exists() and output.read_bytes()!=archive.read_bytes():
            raise FileExistsError('A different preview already exists. Choose a new versioned path.')
        if not output.exists():
            archive.rename(output)
        print(len(hashes),'payloads verified',digest(output.read_bytes()))


if __name__ == '__main__':
    build()
