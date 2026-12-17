"""Calibrazione game -> WGS84 con ICP: aggancia le posizioni registrate (probe/log_*.csv e le righe
'[EifelNav] trk' nei log del gioco) alle strade OSM (data/osm_base.json). Stima una similitudine globale
e poi una griglia di correzione locale (il mondo del gioco è deformato rispetto alla realtà).

Uso:  python tools/calibrate.py [--affine] [--no-field]
Poi:  python tools/build_data.py   (applica la calibrazione ai dati della mod)
Scrive data/calibration.json (letto da tools/build_data.py).
"""
import csv
import glob
import json
import math
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LAT0, LON0 = 50.38, 6.92
PHI = math.radians(LAT0)
# metri per grado alla latitudine di riferimento (formule standard WGS84)
KY = 111132.92 - 559.82 * math.cos(2 * PHI) + 1.175 * math.cos(4 * PHI)
KX = 111412.84 * math.cos(PHI) - 93.5 * math.cos(3 * PHI) + 0.118 * math.cos(5 * PHI)
CELL = 40


def en(lat, lon):
    return (lon - LON0) * KX, (lat - LAT0) * KY


def load_roads():
    with open(os.path.join(ROOT, "data", "osm_base.json"), encoding="utf-8") as f:
        raw = json.load(f)
    segs, grid = [], {}
    for el in raw["elements"]:
        if el["type"] != "way" or "highway" not in el.get("tags", {}):
            continue
        pts = [en(p["lat"], p["lon"]) for p in el.get("geometry") or []]
        for a, b in zip(pts, pts[1:]):
            i = len(segs)
            segs.append((a, b))
            for cx in range(math.floor(min(a[0], b[0]) / CELL), math.floor(max(a[0], b[0]) / CELL) + 1):
                for cy in range(math.floor(min(a[1], b[1]) / CELL), math.floor(max(a[1], b[1]) / CELL) + 1):
                    grid.setdefault((cx, cy), []).append(i)
    return segs, grid


def nearest(segs, grid, p, rad):
    best, bd = None, rad
    cx, cy = math.floor(p[0] / CELL), math.floor(p[1] / CELL)
    r = int(rad // CELL) + 1
    for gx in range(cx - r, cx + r + 1):
        for gy in range(cy - r, cy + r + 1):
            for i in grid.get((gx, gy), ()):
                (x1, y1), (x2, y2) = segs[i]
                dx, dy = x2 - x1, y2 - y1
                l2 = dx * dx + dy * dy
                t = max(0, min(1, ((p[0] - x1) * dx + (p[1] - y1) * dy) / l2)) if l2 else 0
                q = (x1 + t * dx, y1 + t * dy)
                d = math.hypot(q[0] - p[0], q[1] - p[1])
                if d < bd:
                    bd, best = d, q
    return best, bd


GAME_LOGS = os.path.join(os.environ.get("USERPROFILE", ""), "Saved Games", "ACE", "Logs", "*.txt")


def load_samples(step=8):
    """Posizioni da probe/log_*.csv e dalle righe '[EifelNav] trk' nei log del gioco."""
    pts = set()
    for path in glob.glob(os.path.join(ROOT, "probe", "log_*.csv")):
        with open(path) as f:
            for r in csv.DictReader(f):
                if r["slot"] == "MARK" or not r["x"]:
                    continue
                x, z = float(r["x"]), float(r["z"])
                if x == 0 and z == 0:
                    continue
                pts.add((round(x, 1), round(z, 1)))
    n_csv = len(pts)
    for path in glob.glob(GAME_LOGS):
        with open(path, encoding="utf-8", errors="replace") as f:
            for line in f:
                i = line.find("[EifelNav] trk ")
                if i < 0:
                    continue
                for tok in line[i + 15:].strip().split(";"):
                    try:
                        x, z = tok.split(",")
                        pts.add((float(x), float(z)))
                    except ValueError:
                        pass
    print(f"posizioni grezze: {n_csv} da probe, {len(pts) - n_csv} dai log del gioco")
    # sfoltisci: un campione per cella di `step` metri
    seen, out = set(), []
    for x, z in sorted(pts):
        k = (round(x / step), round(z / step))
        if k not in seen:
            seen.add(k)
            out.append((x, z))
    return out


class Field:
    """Griglia di spostamenti (est, nord in metri locali) definita sulle coordinate di gioco."""

    def __init__(self, x0, z0, cell, nx, nz, de=None, dn=None):
        self.x0, self.z0, self.cell, self.nx, self.nz = x0, z0, cell, nx, nz
        self.de = de or [0.0] * (nx * nz)
        self.dn = dn or [0.0] * (nx * nz)

    def at(self, x, z):
        fx = min(max((x - self.x0) / self.cell, 0), self.nx - 1.001)
        fz = min(max((z - self.z0) / self.cell, 0), self.nz - 1.001)
        i, j = int(fx), int(fz)
        u, v = fx - i, fz - j
        k = j * self.nx + i
        w = ((1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v)
        ks = (k, k + 1, k + self.nx, k + self.nx + 1)
        return (sum(wi * self.de[ki] for wi, ki in zip(w, ks)), sum(wi * self.dn[ki] for wi, ki in zip(w, ks)))

    def to_json(self):
        return {"x0": self.x0, "z0": self.z0, "cell": self.cell, "nx": self.nx, "nz": self.nz,
                "de": [round(v, 2) for v in self.de], "dn": [round(v, 2) for v in self.dn]}


def fit_field(samples, tf, segs, grid, cell=200, sigma=180, prior=4.0):
    xs, zs = [s[0] for s in samples], [s[1] for s in samples]
    x0, z0 = math.floor((min(xs) - 1000) / cell) * cell, math.floor((min(zs) - 1000) / cell) * cell
    nx = int((max(xs) + 1000 - x0) / cell) + 2
    nz = int((max(zs) + 1000 - z0) / cell) + 2
    F = Field(x0, z0, cell, nx, nz)
    reach = int(math.ceil(2 * sigma / cell))
    for it, rad in enumerate([40, 30, 24, 18, 15, 12]):
        we, ae, an = [0.0] * (nx * nz), [0.0] * (nx * nz), [0.0] * (nx * nz)
        res = []
        for s in samples:
            p = tf(*s)
            d = F.at(*s)
            p = (p[0] + d[0], p[1] + d[1])
            q, dist = nearest(segs, grid, p, rad)
            if not q:
                continue
            res.append(dist)
            rx, ry = q[0] - p[0], q[1] - p[1]
            ci, cj = (s[0] - x0) / cell, (s[1] - z0) / cell
            for j in range(max(0, int(cj) - reach), min(nz, int(cj) + reach + 2)):
                for i in range(max(0, int(ci) - reach), min(nx, int(ci) + reach + 2)):
                    dd = ((i - ci) ** 2 + (j - cj) ** 2) * cell * cell
                    w = math.exp(-dd / (2 * sigma * sigma))
                    if w < 0.01:
                        continue
                    k = j * nx + i
                    we[k] += w
                    ae[k] += w * rx
                    an[k] += w * ry
        for k in range(nx * nz):
            if we[k] > 0:
                F.de[k] += ae[k] / (we[k] + prior)
                F.dn[k] += an[k] / (we[k] + prior)
        res.sort()
        print(f"campo iter {it}: raggio {rad} m, coppie {len(res)}, residuo mediano {res[len(res) // 2]:.2f} m, "
              f"90° perc. {res[int(len(res) * 0.9)]:.2f} m")
    mags = sorted(math.hypot(a, b) for a, b in zip(F.de, F.dn))
    print(f"correzione: max {mags[-1]:.1f} m, 95° perc. {mags[int(len(mags) * 0.95)]:.1f} m, griglia {nx}x{nz}")
    return F


def fit_similarity(pairs):
    us = [complex(x, -z) for (x, z), _ in pairs]
    ws = [complex(*q) for _, q in pairs]
    mu, mw = sum(us) / len(us), sum(ws) / len(ws)
    c = sum((w - mw) * (u - mu).conjugate() for u, w in zip(us, ws)) / sum(abs(u - mu) ** 2 for u in us)
    t = mw - c * mu
    return lambda x, z: ((c * complex(x, -z) + t).real, (c * complex(x, -z) + t).imag), \
        {"type": "similarity", "c": [c.real, c.imag], "t": [t.real, t.imag]}


def solve3(A, b):
    # Gauss per sistema 3x3
    M = [A[i][:] + [b[i]] for i in range(3)]
    for i in range(3):
        p = max(range(i, 3), key=lambda r: abs(M[r][i]))
        M[i], M[p] = M[p], M[i]
        for r in range(3):
            if r != i:
                f = M[r][i] / M[i][i]
                M[r] = [a - f * c for a, c in zip(M[r], M[i])]
    return [M[i][3] / M[i][i] for i in range(3)]


def fit_affine(pairs):
    # east = a*x + b*z + e ; north = c*x + d*z + f
    S = [[0.0] * 3 for _ in range(3)]
    be, bn = [0.0] * 3, [0.0] * 3
    for (x, z), (qe, qn) in pairs:
        v = (x, z, 1.0)
        for i in range(3):
            for j in range(3):
                S[i][j] += v[i] * v[j]
            be[i] += v[i] * qe
            bn[i] += v[i] * qn
    a, b, e = solve3(S, be)
    c, d, f = solve3(S, bn)
    return lambda x, z: (a * x + b * z + e, c * x + d * z + f), \
        {"type": "affine", "east": [a, b, e], "north": [c, d, f]}


def main():
    affine = "--affine" in sys.argv
    segs, grid = load_roads()
    samples = load_samples()
    print(f"{len(samples)} campioni, {len(segs)} segmenti stradali")
    # stima iniziale: i 3 punti di Adenau
    init = [((1376.3, 822.0), en(50.382587, 6.929628)), ((1122.1, 693.0), en(50.383771, 6.925893)),
            ((936.2, 477.3), en(50.385748, 6.923298))]
    tf, params = fit_similarity(init)
    for it, rad in enumerate([80, 60, 45, 35, 25, 20, 15, 12, 10, 10, 10, 10]):
        pairs = []
        for s in samples:
            q, d = nearest(segs, grid, tf(*s), rad)
            if q:
                pairs.append((s, q))
        tf, params = (fit_affine if affine and it > 3 else fit_similarity)(pairs)
        ds = sorted(nearest(segs, grid, tf(*s), 200)[1] for s, _ in pairs)
        print(f"iter {it:2}: raggio {rad:3} m, coppie {len(pairs):5}, residuo mediano {ds[len(ds) // 2]:.2f} m, "
              f"90° perc. {ds[int(len(ds) * 0.9)]:.2f} m")
    if params["type"] == "similarity":
        c = complex(*params["c"])
        print(f"scala {abs(c):.5f}, rotazione {math.degrees(math.atan2(c.imag, c.real)):.3f}°")
    # controllo sui punti noti
    for name, g, ll in [("Addene Jong", (1376.3, 822.0), (50.382587, 6.929628)),
                        ("Pizzeria Mediterraneo", (936.2, 477.3), (50.385748, 6.923298))]:
        e, n = tf(*g)
        print(f"  {name}: errore {math.hypot(e - en(*ll)[0], n - en(*ll)[1]):.1f} m")
    out = {"origin": {"lat0": LAT0, "lon0": LON0, "kx": KX, "ky": KY},
           "note": "game (x east, z south) -> local metres (east, north) around origin; lat = lat0 + north/ky, "
                   "lon = lon0 + east/kx. local = transform(game) + field(game)",
           "transform": params, "samples": len(samples)}
    if "--no-field" not in sys.argv:
        out["field"] = fit_field(samples, tf, segs, grid).to_json()
    with open(os.path.join(ROOT, "data", "calibration.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, indent=2)
    print("salvato data/calibration.json")


if __name__ == "__main__":
    main()
