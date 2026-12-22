"""Build a small, flat, uncompressed SquashFS 4 image with a pinned type-2 runtime."""
import hashlib
from pathlib import Path
import struct
import subprocess
import sys
import tempfile

BASE = Path(__file__).resolve().parent
RUNTIME_SHA256 = '617aa77314d57c8b8e4fae9c3f0b35af7b30d5529cb69e98f64f92510ed98a46'


def pack(fmt, *values):
    return struct.pack('<' + fmt, *values)


def metadata(block):
    if len(block) > 8192:
        raise ValueError('Metadata exceeds one block')
    return pack('H', len(block) | 0x8000) + block


def filesystem(files):
    # v4 basic inodes, one block per file, one directory, UID/GID 0.
    data = bytearray(96)
    inodes = bytearray()
    listing = bytearray(pack('III', len(files)-1, 0, 1))
    for number, (name, content) in enumerate(sorted(files.items()), 1):
        if not 0 < len(content) <= 131072:
            raise ValueError('Payload exceeds single block limit')
        key = name.encode('ascii')
        listing += pack('HhHH', len(inodes), number-1, 2, len(key)-1) + key
        mode = 0o755 if name == 'AppRun' else 0o644
        inodes += pack('4H7I', 2, mode, 0, 0, 0, number, len(data), 0xffffffff,
                       0, len(content), 0x1000000 | len(content))
        data += content
    count = len(files)+1
    root = len(inodes)
    inodes += pack('4H4I2HI', 1, 0o755, 0, 0, 0, count, 0, 2, len(listing)+3, 0, count+1)
    inode_start = len(data)
    data += metadata(inodes)
    directory_start = len(data)
    data += metadata(listing)
    id_start = len(data)
    data += metadata(pack('I', 0))
    index = len(data)
    data += pack('Q', id_start)
    absent = 0xffffffffffffffff
    data[:96] = pack('5I6H8Q', 0x73717368, count, 0, 131072, 0, 1, 17, 0xA13, 1, 4, 0,
                     root, len(data), index, absent, inode_start, directory_start, index, absent)
    return bytes(data) + bytes(-len(data) % 4096)


def build(runtime_file, output, reader_dir):
    runtime = runtime_file.read_bytes()
    if hashlib.sha256(runtime).hexdigest() != RUNTIME_SHA256:
        raise ValueError('Unexpected runtime')
    sys.path.insert(0, str(reader_dir.resolve()))
    from PySquashfsImage import SquashFsImage
    with tempfile.TemporaryDirectory() as temp:
        commands = Path(temp) / 'commands.json'
        subprocess.run(['node', str(BASE.parent / 'commands.mjs'), str(commands)], check=True)
        files = {'AppRun': (BASE/'panel.py').read_text(encoding='utf8').encode(),
                 'commands.json': commands.read_bytes(),
                 'spici.desktop': (BASE/'spici.desktop').read_text(encoding='utf8').encode(),
                 'spici.png': (BASE.parents[2]/'public/spici-icon-192.png').read_bytes()}
    image = filesystem(files)
    check = SquashFsImage.from_bytes(image)
    try:
        for name, expected in files.items():
            entry = check.find(name)
            if entry is None or entry.read_bytes() != expected:
                raise ValueError('Invalid payload '+name)
            if name == 'AppRun' and not entry.mode & 0o111:
                raise ValueError('Missing executable bit')
    finally:
        check.close()
    with output.open('xb') as stream:
        stream.write(runtime)
        stream.write(image)
    output.chmod(0o755)
    print('Verified', len(files), 'files in', output)


if __name__ == '__main__':
    build(*map(Path, sys.argv[1:]))
