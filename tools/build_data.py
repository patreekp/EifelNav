"""Scarica da OpenStreetMap strade, località, POI, aree (boschi, prati, abitato, acqua) ed edifici
della zona del free roam Eifel, li converte in coordinate di gioco e produce il file dati della mod.

Uso:  python tools/build_data.py [--refresh]      (--refresh riscarica tutto da Overpass)
Output: data/osm_<layer>.json (cache Overpass), ui/eifelnav-data.js (dati per la mod)

I dati provengono da OpenStreetMap (c) OpenStreetMap contributors, licenza ODbL.
"""
import json
import math
import os
import sys
import time
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "ui", "eifelnav-data.js")

# Area generosa attorno al free roam Eifel (S, W, N, E)
BBOX = (50.25, 6.75, 50.50, 7.15)
B = f"({BBOX[0]},{BBOX[1]},{BBOX[2]},{BBOX[3]})"

SERVERS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]

ROAD_TYPES = ("motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|"
              "motorway_link|trunk_link|primary_link|secondary_link|tertiary_link|service|track|raceway")

QUERIES = {
    "base": f"""
[out:json][timeout:180];
(
  way["highway"~"^({ROAD_TYPES})$"]{B};
  node["place"~"^(city|town|village|hamlet|suburb|neighbourhood|locality|isolated_dwelling)$"]{B};
  nwr["name"]["amenity"~"^(fuel|restaurant|cafe|fast_food|pub|bar|biergarten|parking|hospital|pharmacy|police|charging_station|toilets)$"]{B};
  nwr["name"]["tourism"~"^(hotel|guest_house|motel|camp_site|viewpoint|attraction|museum|artwork|information)$"]{B};
  nwr["name"]["historic"]{B};
  nwr["name"]["shop"~"^(supermarket|car|car_repair|bakery|convenience)$"]{B};
);
out geom tags;
""",
    "areas": f"""
[out:json][timeout:300];
(
  nwr["landuse"~"^(forest|residential|meadow|grass|farmland|orchard|industrial|commercial|retail|vineyard|recreation_ground)$"]{B};
  nwr["natural"~"^(wood|water|scrub|heath|grassland)$"]{B};
  nwr["leisure"~"^(park|pitch)$"]{B};
  way["waterway"~"^(river|stream)$"]{B};
);
out geom tags;
""",
    "buildings": f"""
[out:json][timeout:300];
way["building"]{B};
out geom;
""",
}

# --- Calibrazione (vedi data/calibration.json): similitudine game(x,-z) -> metri locali est/nord ---
LAT0, LON0 = 50.38, 6.92
KX = 111320 * math.cos(math.radians(LAT0))
KY = 110574
FIT = [((1376.3, 822.0), (50.382587, 6.929628)),
       ((1122.1, 693.0), (50.383771, 6.925893)),
       ((936.2, 477.3), (50.385748, 6.923298))]


def _en(lat, lon):
    return complex((lon - LON0) * KX, (lat - LAT0) * KY)


def fit_transform():
    us = [complex(x, -z) for (x, z), _ in FIT]
    ws = [_en(*ll) for _, ll in FIT]
    mu, mw = sum(us) / len(us), sum(ws) / len(ws)
    c = sum((w - mw) * (u - mu).conjugate() for u, w in zip(us, ws)) / sum(abs(u - mu) ** 2 for u in us)
    return c, mw - c * mu


C_, T_ = fit_transform()

# Preferisci la calibrazione ICP (tools/calibrate.py) se presente
_cal_path = os.path.join(ROOT, "data", "calibration.json")
if os.path.exists(_cal_path):
    with open(_cal_path, encoding="utf-8") as _f:
        _cal = json.load(_f)
    _tr = _cal.get("transform", {})
    if _tr.get("type") == "similarity":
        LAT0, LON0 = _cal["origin"]["lat0"], _cal["origin"]["lon0"]
        KX, KY = _cal["origin"]["kx"], _cal["origin"]["ky"]
        C_, T_ = complex(*_tr["c"]), complex(*_tr["t"])
    _F = _cal.get("field")
else:
    _F = None


def _field(x, z):
    """Correzione locale (est, nord) alle coordinate di gioco (x, z), interpolazione bilineare."""
    f = _F
    fx = min(max((x - f["x0"]) / f["cell"], 0), f["nx"] - 1.001)
    fz = min(max((z - f["z0"]) / f["cell"], 0), f["nz"] - 1.001)
    i, j = int(fx), int(fz)
    u, v = fx - i, fz - j
    k = j * f["nx"] + i
    ks = (k, k + 1, k + f["nx"], k + f["nx"] + 1)
    w = ((1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v)
    return complex(sum(a * f["de"][b] for a, b in zip(w, ks)), sum(a * f["dn"][b] for a, b in zip(w, ks)))


def latlon_to_game(lat, lon):
    target = _en(lat, lon)
    u = (target - T_) / C_
    if _F:
        # local = C*g + T + field(g): risolvo per g a punto fisso
        for _ in range(4):
            u = (target - _field(u.real, -u.imag) - T_) / C_
    return round(u.real, 1), round(-u.imag, 1)  # (x, z)


def fetch(query):
    data = urllib.parse.urlencode({"data": query}).encode()
    delay = 10
    for attempt in range(8):
        url = SERVERS[attempt % len(SERVERS)]
        try:
            req = urllib.request.Request(url, data=data, headers={"User-Agent": "eifel-nav-build/0.2"})
            with urllib.request.urlopen(req, timeout=400) as r:
                js = json.loads(r.read())
            if js.get("elements"):
                return js
            print("risposta vuota da", url)
        except Exception as e:  # noqa: BLE001
            print(f"tentativo {attempt + 1} fallito su {url}: {e}")
        time.sleep(delay)
        delay = min(delay * 2, 120)
    sys.exit("Overpass non disponibile, riprova più tardi.")


def layer(name, refresh):
    path = os.path.join(ROOT, "data", f"osm_{name}.json")
    if refresh or not os.path.exists(path):
        print(f"scarico '{name}' da Overpass...")
        js = fetch(QUERIES[name])
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            json.dump(js, f)
    with open(path, encoding="utf-8") as f:
        return json.load(f)


# ---------------------------------------------------------------- geometria

def to_game(geom):
    return [latlon_to_game(p["lat"], p["lon"]) for p in geom if p]


def simplify(pts, tol):
    """Douglas-Peucker su lista di (x, z)."""
    if len(pts) < 3 or tol <= 0:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        (x1, z1), (x2, z2) = pts[a], pts[b]
        dx, dz = x2 - x1, z2 - z1
        l2 = dx * dx + dz * dz
        best, idx = -1.0, -1
        for i in range(a + 1, b):
            px, pz = pts[i]
            if l2:
                t = max(0.0, min(1.0, ((px - x1) * dx + (pz - z1) * dz) / l2))
                d = math.hypot(x1 + t * dx - px, z1 + t * dz - pz)
            else:
                d = math.hypot(px - x1, pz - z1)
            if d > best:
                best, idx = d, i
        if best > tol:
            keep[idx] = True
            stack += [(a, idx), (idx, b)]
    return [p for p, k in zip(pts, keep) if k]


def flat(pts):
    out = []
    for x, z in pts:
        out += [int(round(x)), int(round(z))]
    return out


def ring_area(pts):
    return abs(sum(pts[i][0] * pts[i - 1][1] - pts[i - 1][0] * pts[i][1] for i in range(len(pts)))) / 2


def stitch(ways):
    """Unisce spezzate (liste di punti) in anelli chiusi, per i multipoligoni."""
    rings, open_ = [], [list(w) for w in ways if len(w) >= 2]
    while open_:
        cur = open_.pop()
        changed = True
        while cur[0] != cur[-1] and changed:
            changed = False
            for i, w in enumerate(open_):
                if w[0] == cur[-1]:
                    cur += w[1:]
                elif w[-1] == cur[-1]:
                    cur += w[-2::-1]
                elif w[-1] == cur[0]:
                    cur = w[:-1] + cur
                elif w[0] == cur[0]:
                    cur = w[:0:-1] + cur
                else:
                    continue
                open_.pop(i)
                changed = True
                break
        if len(cur) >= 4:
            rings.append(cur)
    return rings


def area_kind(t):
    lu, nat, le = t.get("landuse"), t.get("natural"), t.get("leisure")
    if lu == "forest" or nat in ("wood", "scrub"):
        return "f"
    if nat == "water":
        return "w"
    if lu in ("residential", "commercial", "retail"):
        return "r"
    if lu == "industrial":
        return "i"
    if lu in ("meadow", "grass", "farmland", "orchard", "vineyard", "recreation_ground") or \
            nat in ("heath", "grassland") or le in ("park", "pitch"):
        return "g"
    return None


# ---------------------------------------------------------------- strati

ROAD_RANK = {"motorway": 1, "trunk": 1, "raceway": 2, "primary": 2, "secondary": 3, "tertiary": 4,
             "unclassified": 5, "residential": 6, "living_street": 6, "service": 7, "track": 8}


def poi_category(t):
    for k in ("amenity", "tourism", "historic", "shop"):
        if k in t:
            return t[k] if k != "historic" else "historic"
    return "poi"


def center(el):
    if "lat" in el:
        return el["lat"], el["lon"]
    if "center" in el:
        return el["center"]["lat"], el["center"]["lon"]
    if "bounds" in el:
        b = el["bounds"]
        return (b["minlat"] + b["maxlat"]) / 2, (b["minlon"] + b["maxlon"]) / 2
    g = el.get("geometry") or []
    if g:
        return sum(p["lat"] for p in g) / len(g), sum(p["lon"] for p in g) / len(g)
    return None


def build_base(raw):
    roads, places, pois = [], [], []
    for el in raw["elements"]:
        t = el.get("tags", {})
        if el["type"] == "way" and "highway" in t:
            pts = to_game(el.get("geometry") or [])
            if len(pts) < 2:
                continue
            hw = t["highway"].replace("_link", "")
            road = {"n": t.get("name", ""), "r": t.get("ref", ""), "k": ROAD_RANK.get(hw, 9),
                    "o": 1 if t.get("oneway") == "yes" else 0, "p": flat(simplify(pts, 0.7))}
            if hw == "raceway":
                road["race"] = 1
            if t.get("junction") in ("roundabout", "circular"):
                road["rb"] = 1
            roads.append(road)
        elif el["type"] == "node" and "place" in t and t.get("name"):
            x, z = latlon_to_game(el["lat"], el["lon"])
            places.append({"n": t["name"], "t": t["place"], "x": int(x), "z": int(z)})
        elif t.get("name"):
            c = center(el)
            if not c:
                continue
            x, z = latlon_to_game(*c)
            pois.append({"n": t["name"], "c": poi_category(t), "x": int(x), "z": int(z)})
    return roads, places, pois


def build_junctions(raw):
    """Road junctions (OSM nodes where 3+ drivable road branches meet), flat [x, z, ...] in game coords.
    Shared OSM nodes have identical coordinates in every way that uses them."""
    degree = {}
    for el in raw["elements"]:
        t = el.get("tags", {})
        if el["type"] != "way" or "highway" not in t:
            continue
        if ROAD_RANK.get(t["highway"].replace("_link", ""), 9) > 7:
            continue
        g = [p for p in (el.get("geometry") or []) if p]
        for i, p in enumerate(g):
            k = (round(p["lat"], 7), round(p["lon"], 7))
            degree[k] = degree.get(k, 0) + (1 if i in (0, len(g) - 1) else 2)
    out = []
    for (lat, lon), d in degree.items():
        if d >= 3:
            x, z = latlon_to_game(lat, lon)
            out += [round(x, 1), round(z, 1)]
    return out


def build_areas(raw):
    areas, rivers = [], []
    for el in raw["elements"]:
        t = el.get("tags", {})
        if el["type"] == "way" and "waterway" in t:
            pts = to_game(el.get("geometry") or [])
            if len(pts) >= 2:
                rivers.append({"k": 1 if t["waterway"] == "river" else 2, "p": flat(simplify(pts, 3))})
            continue
        kind = area_kind(t)
        if not kind:
            continue
        if el["type"] == "way":
            rings = [to_game(el.get("geometry") or [])]
        elif el["type"] == "relation":
            outers = [to_game(m.get("geometry") or []) for m in el.get("members", [])
                      if m.get("type") == "way" and m.get("role") in ("outer", "")]
            rings = stitch(outers)
        else:
            continue
        for ring in rings:
            if len(ring) < 4 or ring_area(ring) < 400:
                continue
            areas.append({"t": kind, "p": flat(simplify(ring, 4))})
    # disegno: prima le aree grandi, così le piccole restano visibili sopra
    areas.sort(key=lambda a: -len(a["p"]))
    return areas, rivers


def build_buildings(raw):
    out = []
    for el in raw["elements"]:
        pts = to_game(el.get("geometry") or [])
        if len(pts) < 4 or ring_area(pts) < 15:
            continue
        out.append(flat(simplify(pts, 1.0)))
    return out


def main():
    refresh = "--refresh" in sys.argv
    base = layer("base", refresh)
    roads, places, pois = build_base(base)
    junctions = build_junctions(base)
    areas, rivers = build_areas(layer("areas", refresh))
    buildings = build_buildings(layer("buildings", refresh))
    data = {"version": 3, "source": "(c) OpenStreetMap contributors, ODbL", "built": time.strftime("%Y-%m-%d"),
            "roads": roads, "junctions": junctions, "places": places, "pois": pois, "areas": areas,
            "rivers": rivers, "buildings": buildings}
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        f.write("// Generated by tools/build_data.py. Map data (c) OpenStreetMap contributors, ODbL.\n")
        f.write("window.EIFELNAV_DATA=")
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        f.write(";\n")
    print(f"strade {len(roads)}, località {len(places)}, POI {len(pois)}, aree {len(areas)}, "
          f"fiumi {len(rivers)}, edifici {len(buildings)}, {os.path.getsize(OUT) / 1e6:.1f} MB -> {OUT}")
    print("check Addene Jong ->", latlon_to_game(50.382587, 6.929628), "(atteso 1376.3, 822.0)")


if __name__ == "__main__":
    main()
