"""Prototipo da terminale: legge la posizione dalla shared memory e mostra il banner località.

Uso:  python tools/live_banner.py          (Ctrl+C per uscire)
      python tools/live_banner.py X Z      (prova offline su una coordinata di gioco)

È un porting 1:1 di ui/eifelnav-locate.js, usato solo per provare i dati prima della mod.
"""
import json
import math
import os
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "probe"))

CELL = 250
PLACE_RADIUS = {"city": 4000, "town": 1800, "village": 900, "hamlet": 400, "suburb": 700,
                "neighbourhood": 350, "locality": 350, "isolated_dwelling": 150}
SETTLEMENT = {"city", "town", "village", "hamlet"}
STREET_MAX, POI_MAX = 30, 250


def load():
    with open(os.path.join(ROOT, "ui", "eifelnav-data.js"), encoding="utf-8") as f:
        txt = f.read()
    return json.loads(txt[txt.index("=") + 1:txt.rindex(";")])


class Locator:
    def __init__(self, data):
        self.d, self.grid = data, {}
        for r, road in enumerate(data["roads"]):
            p = road["p"]
            for i in range(0, len(p) - 3, 2):
                x1, z1, x2, z2 = p[i:i + 4]
                for cx in range(math.floor(min(x1, x2) / CELL), math.floor(max(x1, x2) / CELL) + 1):
                    for cz in range(math.floor(min(z1, z2) / CELL), math.floor(max(z1, z2) / CELL) + 1):
                        self.grid.setdefault((cx, cz), []).append((r, i))

    @staticmethod
    def label(road):
        if road["n"] and road["r"]:
            return f"{road['n']} ({road['r']})"
        return road["n"] or road["r"]

    def street(self, x, z):
        cx, cz, best, best_d = math.floor(x / CELL), math.floor(z / CELL), None, STREET_MAX
        for gx in (cx - 1, cx, cx + 1):
            for gz in (cz - 1, cz, cz + 1):
                for r, i in self.grid.get((gx, gz), ()):
                    road = self.d["roads"][r]
                    x1, z1, x2, z2 = road["p"][i:i + 4]
                    dx, dz = x2 - x1, z2 - z1
                    l2 = dx * dx + dz * dz
                    t = max(0, min(1, ((x - x1) * dx + (z - z1) * dz) / l2)) if l2 else 0
                    d = math.hypot(x1 + t * dx - x, z1 + t * dz - z)
                    score = d + (0 if self.label(road) else 6) + road["k"] * 0.5
                    if score < best_d:
                        best_d, best = score, road
        return self.label(best) if best else ""

    def place(self, x, z):
        town, ts, area, as_, near, nd = None, 1, None, 1, None, float("inf")
        for pl in self.d["places"]:
            d = math.hypot(pl["x"] - x, pl["z"] - z)
            s = d / PLACE_RADIUS.get(pl["t"], 300)
            if pl["t"] in SETTLEMENT:
                if s < ts:
                    ts, town = s, pl
                if d < nd:
                    nd, near = d, pl
            elif s < as_:
                as_, area = s, pl
        if town:
            return town["n"] + (f" – {area['n']}" if area and area["n"] != town["n"] else "")
        if area:
            return area["n"]
        deg = (math.degrees(math.atan2(near["x"] - x, -(near["z"] - z))) + 360) % 360
        return f"{nd / 1000:.1f} km {['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][round(deg / 45) % 8]} di {near['n']}"

    def poi(self, x, z):
        best = min(self.d["pois"], key=lambda p: math.hypot(p["x"] - x, p["z"] - z))
        d = math.hypot(best["x"] - x, best["z"] - z)
        return f"{best['n']} {d:.0f} m" if d < POI_MAX else ""

    def banner(self, x, z):
        return " · ".join(s for s in (self.place(x, z), self.street(x, z), self.poi(x, z)) if s)


def main():
    loc = Locator(load())
    if len(sys.argv) == 3:
        print(loc.banner(float(sys.argv[1]), float(sys.argv[2])))
        return
    from acevo_shm import Graphics, open_block, read
    mg = open_block("Local\\acevo_pmf_graphics", Graphics)
    last = ""
    while True:
        g = read(mg, Graphics)
        x, _, z = g.car_coordinates[0]
        text = loc.banner(x, z)
        if text != last:
            print(f"{time.strftime('%H:%M:%S')}  📍 {text}")
            last = text
        time.sleep(0.5)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
