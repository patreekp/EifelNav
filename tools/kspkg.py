"""Read AC EVO .kspkg archives. (Packages are written by install/installer.ps1.)

    python kspkg.py list <archive> [filter]
    python kspkg.py extract <archive> <outdir> <path> [<path> ...]

Layout: file data (8-byte XOR-masked when flag 0x100), then a 64 MiB table of 256-byte entries
(also masked): path[0:224], flags u16 @228, path length u16 @230, FNV-style hash u64 @232,
size u64 @240, offset u64 @248. Entries are sorted by hash.
"""
import os
import sys

KEY = bytes([193, 53, 17, 125, 169, 33, 151, 159])
TABLE = 64 * 1024 * 1024


def mask(data):
    b = bytearray(data)
    for i in range(8):
        b[i::8] = bytes(x ^ KEY[i] for x in b[i::8])
    return b


def read_table(path):
    size = os.path.getsize(path)
    with open(path, "rb") as f:
        f.seek(size - TABLE)
        table = mask(f.read(TABLE))
    entries = []
    for pos in range(0, len(table), 256):
        if table[pos] == 0:
            continue
        n = int.from_bytes(table[pos + 230:pos + 232], "little")
        if n == 0 or n > 224:
            continue
        name = table[pos:pos + n].decode("utf-8", "replace").replace("/", "\\")
        entries.append({
            "path": name,
            "flags": int.from_bytes(table[pos + 228:pos + 230], "little"),
            "size": int.from_bytes(table[pos + 240:pos + 248], "little"),
            "offset": int.from_bytes(table[pos + 248:pos + 256], "little"),
        })
    return entries


def read_file(archive, entry):
    with open(archive, "rb") as f:
        f.seek(entry["offset"])
        data = f.read(entry["size"])
    return bytes(mask(data)) if entry["flags"] & 256 else data


def main():
    cmd, archive = sys.argv[1], sys.argv[2]
    entries = read_table(archive)
    if cmd == "list":
        flt = sys.argv[3].lower() if len(sys.argv) > 3 else ""
        for e in entries:
            if flt in e["path"].lower():
                print(e["size"], e["path"])
    elif cmd == "extract":
        out = sys.argv[3]
        wanted = [p.lower().replace("/", "\\") for p in sys.argv[4:]]
        for e in entries:
            if e["path"].lower() in wanted:
                dest = os.path.join(out, e["path"])
                os.makedirs(os.path.dirname(dest), exist_ok=True)
                with open(dest, "wb") as f:
                    f.write(read_file(archive, e))
                print("extracted", e["path"])


if __name__ == "__main__":
    main()
