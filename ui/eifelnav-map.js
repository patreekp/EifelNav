// EifelNav minimap renderer (canvas 2D). World = game coords: x east, z south, metres.
(function (global) {
    "use strict";

    var CELL = 250;
    var ZOOMS = [0.5, 0.8, 1.2, 1.8, 2.8, 4.5, 7];   // metres per pixel
    var STYLES = {
        standard: {
            bg: "#2a2c33", f: "#1f5a3a", g: "#2c4536", r: "#34363f", i: "#3b3842", w: "#2a5a80",
            river: "#3a74a3", building: "#474a57", casing: "#15161a",
            road: ["#f0d88a", "#f0d88a", "#e6e1cf", "#e8e9ec", "#e8e9ec", "#d4d6db", "#b9bcc4", "#8a8e98", "#8a8e98"],
            raceway: "#ff5f4d", player: "#2fd3ff", other: "#ffffff", route: "#e31710", label: "#ffffff"
        },
        night: {
            bg: "#141a26", f: "#16261f", g: "#18211f", r: "#1c2230", i: "#202233", w: "#123150",
            river: "#1d4a73", building: "#262d3d", casing: "#0b0e14",
            road: ["#f5b942", "#f5b942", "#e0a83a", "#8f9bb3", "#8f9bb3", "#6f7a90", "#5c6679", "#454d5d", "#454d5d"],
            raceway: "#ff4a3a", player: "#2fd3ff", other: "#dfe6f5", route: "#ff2a1f", label: "#dfe6f5"
        },
        light: {
            bg: "#e9e6df", f: "#b9d7a8", g: "#d4e4c0", r: "#dedad2", i: "#d7d1da", w: "#9cc6e8",
            river: "#7fb0dc", building: "#c9c2b6", casing: "#9a958c",
            road: ["#f7c856", "#f7c856", "#fbe08f", "#ffffff", "#ffffff", "#ffffff", "#ffffff", "#bdb7ab", "#bdb7ab"],
            raceway: "#e0352a", player: "#0a84c6", other: "#333740", route: "#e31710", label: "#24262b"
        }
    };
    var COLORS = STYLES.standard;
    var AUTOZOOM = { off: 0, light: 0.4, medium: 0.8, strong: 1.3 };
    // road width in pixels by rank (1 = motorway ... 8 = track), scaled a bit with zoom
    var ROAD_PX = [0, 6, 5.5, 5, 4.5, 3.6, 3.2, 2.4, 1.6];
    // POI colours and icon-font glyphs exactly as the game's map uses them (its CSS and getPoiIcon)
    var GAME_POI = {
        GenericPoi: ["#333333", "e"], ParkingLot: ["#697587", "a"], CarGarage: ["#537cbf", "f"],
        GasStation: ["#379c61", "c"], Landmark: ["#359aa3", "e"], Hotel: ["#4C3873", "i"],
        Restaurant: ["#973B4F", "j"], Statue: ["#A3874B", "k"], TimeAttack: ["#d04027", "b"],
        SprintRace: ["#16689c", "g"], Destination: ["#697587", "h"], Custom: ["#333333", "e"]
    };
    // fallback pictogram colours (when the game's icon font is not available, e.g. in a browser)
    var POI_STYLE = {
        garage: "#537cbf", fuel: "#379c61", parking: "#697587", timeattack: "#d04027",
        race: "#16689c", landmark: "#359aa3", generic: "#6a6f7a"
    };
    // the game's icon font ('icons') is loaded by the game's own CSS in the HUD page
    var ICON_FONT = !!(window.engine && window.engine.whenReady);

    function poiColor(type, name) {
        return GAME_POI[type] ? GAME_POI[type][0] : POI_STYLE[poiKind(type, name)] || POI_STYLE.generic;
    }

    // game-style marker: coloured square with the game's glyph, a small pointer below at (x, y)
    function drawGamePoi(ctx, x, y, type, name, size) {
        var g = GAME_POI[type];
        if (!ICON_FONT || !g) { drawPoiBadge(ctx, x, y - size * 0.6, poiKind(type, name), size, poiColor(type, name)); return; }
        var h = size / 2, cy = y - size * 0.6;
        ctx.fillStyle = "rgba(27,27,27,0.85)";
        ctx.beginPath();
        ctx.moveTo(x - size * 0.22, cy + h); ctx.lineTo(x, y + 1); ctx.lineTo(x + size * 0.22, cy + h);
        ctx.closePath(); ctx.fill();
        ctx.fillRect(x - h - 1.5, cy - h - 1.5, size + 3, size + 3);
        ctx.fillStyle = g[0];
        ctx.fillRect(x - h, cy - h, size, size);
        ctx.fillStyle = "#fff";
        ctx.font = Math.round(size * 0.62) + "px icons";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(g[1], x, cy + 0.5);
    }
    var POI_TYPES = { GasStation: "fuel", ParkingLot: "parking", TimeAttack: "timeattack", SprintRace: "race",
                      Garage: "garage", CarGarage: "garage", Landmark: "landmark", Restaurant: "landmark",
                      Hotel: "landmark", Statue: "landmark" };
    function poiKind(type, name) {
        if (POI_TYPES[type]) return POI_TYPES[type];
        var s = (type || "") + " " + (name || "");
        if (/garage|workshop|dealer/i.test(s)) return "garage";
        if (/gas|fuel|petrol|tank/i.test(s)) return "fuel";
        if (/parking|meet/i.test(s)) return "parking";
        if (/time.?attack|timetrial|chrono/i.test(s)) return "timeattack";
        if (/race|sprint|lobby|duel/i.test(s)) return "race";
        if (/landmark/i.test(s)) return "landmark";
        return "generic";
    }

    function roundRect(ctx, x, y, w, h, r) {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + w - r, y);
        ctx.arc(x + w - r, y + r, r, -Math.PI / 2, 0);
        ctx.lineTo(x + w, y + h - r);
        ctx.arc(x + w - r, y + h - r, r, 0, Math.PI / 2);
        ctx.lineTo(x + r, y + h);
        ctx.arc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
        ctx.lineTo(x, y + r);
        ctx.arc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
        ctx.closePath();
    }

    // Simple white pictograms (own drawings) inside a coloured rounded square, centred at (x, y)
    function drawPoiBadge(ctx, x, y, kind, size, color) {
        var h = size / 2, u = size / 16;
        roundRect(ctx, x - h, y - h, size, size, 2.5 * u);
        ctx.fillStyle = color || POI_STYLE[kind] || POI_STYLE.generic;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = "rgba(0,0,0,0.55)";
        ctx.stroke();
        ctx.fillStyle = "#fff";
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 1.3 * u;
        ctx.beginPath();
        if (kind === "garage") {           // house with door lines
            ctx.moveTo(x - 5 * u, y - 1 * u); ctx.lineTo(x, y - 5 * u); ctx.lineTo(x + 5 * u, y - 1 * u);
            ctx.lineTo(x + 5 * u, y + 5 * u); ctx.lineTo(x - 5 * u, y + 5 * u); ctx.closePath(); ctx.fill();
            ctx.strokeStyle = POI_STYLE.garage;
            ctx.beginPath();
            for (var i = 0; i < 3; i++) { ctx.moveTo(x - 3 * u, y + (1 + i * 1.6) * u); ctx.lineTo(x + 3 * u, y + (1 + i * 1.6) * u); }
            ctx.stroke();
        } else if (kind === "fuel") {      // pump + nozzle
            ctx.fillRect(x - 4.5 * u, y - 5 * u, 6 * u, 10 * u);
            ctx.beginPath();
            ctx.moveTo(x + 1.5 * u, y - 2 * u); ctx.lineTo(x + 4 * u, y); ctx.lineTo(x + 4 * u, y + 3.5 * u);
            ctx.stroke();
            ctx.fillStyle = POI_STYLE.fuel;
            ctx.fillRect(x - 3.3 * u, y - 3.8 * u, 3.6 * u, 2.6 * u);
        } else if (kind === "parking") {   // map pin
            ctx.arc(x, y - 1.5 * u, 3.6 * u, Math.PI * 0.85, Math.PI * 0.15, false);
            ctx.lineTo(x, y + 5 * u); ctx.closePath(); ctx.fill();
            ctx.fillStyle = POI_STYLE.parking;
            ctx.beginPath(); ctx.arc(x, y - 1.5 * u, 1.4 * u, 0, Math.PI * 2); ctx.fill();
        } else if (kind === "timeattack") { // stopwatch
            ctx.arc(x, y + 1 * u, 4.2 * u, 0, Math.PI * 2); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(x, y + 1 * u); ctx.lineTo(x + 1.6 * u, y - 1 * u); ctx.stroke();
            ctx.fillRect(x - 1 * u, y - 5.5 * u, 2 * u, 1.6 * u);
        } else if (kind === "race") {      // chequered flag
            ctx.moveTo(x - 4 * u, y + 5 * u); ctx.lineTo(x - 4 * u, y - 5 * u); ctx.stroke();
            for (var r = 0; r < 3; r++) for (var c = 0; c < 3; c++) {
                if ((r + c) % 2 === 0) ctx.fillRect(x + (-3 + c * 2.5) * u, y + (-5 + r * 2.2) * u, 2.5 * u, 2.2 * u);
            }
        } else if (kind === "landmark") {  // star-ish diamond
            ctx.moveTo(x, y - 5 * u); ctx.lineTo(x + 3 * u, y); ctx.lineTo(x, y + 5 * u); ctx.lineTo(x - 3 * u, y);
            ctx.closePath(); ctx.fill();
        } else {                           // dot
            ctx.arc(x, y, 2.4 * u, 0, Math.PI * 2); ctx.fill();
        }
    }

    function drawArrow(ctx, x, y, angle, size, fill, stroke) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);
        ctx.scale(size / 10, size / 10);
        ctx.beginPath();
        ctx.moveTo(0, -10); ctx.lineTo(7, 8); ctx.lineTo(0, 4); ctx.lineTo(-7, 8); ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        if (stroke) { ctx.lineWidth = 1.6 * 10 / size; ctx.strokeStyle = stroke; ctx.stroke(); }
        ctx.restore();
    }

    function Grid() { this.cells = {}; }
    Grid.prototype.addBox = function (idx, x0, z0, x1, z1) {
        for (var gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++)
            for (var gz = Math.floor(z0 / CELL); gz <= Math.floor(z1 / CELL); gz++) {
                var k = gx + "," + gz;
                (this.cells[k] || (this.cells[k] = [])).push(idx);
            }
    };
    Grid.prototype.query = function (x0, z0, x1, z1, seen, stamp, fn) {
        for (var gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++)
            for (var gz = Math.floor(z0 / CELL); gz <= Math.floor(z1 / CELL); gz++) {
                var list = this.cells[gx + "," + gz];
                if (!list) continue;
                for (var i = 0; i < list.length; i++) {
                    var idx = list[i];
                    if (seen[idx] === stamp) continue;
                    seen[idx] = stamp;
                    fn(idx);
                }
            }
    };

    function bbox(p) {
        var x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
        for (var i = 0; i < p.length; i += 2) {
            if (p[i] < x0) x0 = p[i]; if (p[i] > x1) x1 = p[i];
            if (p[i + 1] < z0) z0 = p[i + 1]; if (p[i + 1] > z1) z1 = p[i + 1];
        }
        return [x0, z0, x1, z1];
    }

    function index(list, getP) {
        var g = new Grid();
        for (var i = 0; i < list.length; i++) {
            var b = bbox(getP(list[i]));
            g.addBox(i, b[0], b[1], b[2], b[3]);
        }
        return { grid: g, seen: new Uint32Array(list.length), stamp: 0 };
    }

    function MiniMap(canvas, data, locator) {
        this.canvas = canvas;
        this.ctx = canvas.getContext("2d");
        this.data = data;
        this.locator = locator;
        this.zoom = 2;
        this.headingUp = true;
        this.heading = 0;           // radians, bearing clockwise from north
        // display options (set from the settings panel)
        this.opt = { style: "standard", autoZoom: "medium", buildings: true, labels: true, pois: true, others: true,
                     source: "game", terrain: true };
        this.tiles = new TileStore();
        this.view = null;           // last render transform, for screenToWorld
        this.pin = null;            // { x, z, until }
        this.areas = index(data.areas || [], function (a) { return a.p; });
        this.rivers = index(data.rivers || [], function (r) { return r.p; });
        this.buildings = index(data.buildings || [], function (b) { return b; });
    }

    MiniMap.ZOOMS = ZOOMS;

    MiniMap.prototype.zoomBy = function (d) {
        this.zoom = Math.max(0, Math.min(ZOOMS.length - 1, this.zoom + d));
    };

    function path(ctx, p, close) {
        ctx.moveTo(p[0], p[1]);
        for (var i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
        if (close) ctx.closePath();
    }

    // ---------------------------------------------------------------- the game's own map tiles
    // The game ships its map as two tile pyramids (layers "background" and "roads") in its package:
    // content/tracks/eifel/generated/chart/<layer>_<level>_<i>_<j>.texture, level L covering 512*2^L m
    // per tile (1024 px), tile (i, j) starting at world (i, j) * size (x east, z south: game coordinates).
    var TILE_BASE = "content/tracks/eifel/generated/chart/";
    var TILE_MAX_LEVEL = 6, TILE_CACHE = 64;

    function TileStore(onChange) {
        this.imgs = {};       // key -> { img, ok, failed, used }
        this.count = 0;
        this.loaded = 0;
        this.failed = 0;
        this.version = 0;
        this.onChange = onChange;
    }

    TileStore.prototype.get = function (layer, L, i, j) {
        var key = layer + "_" + L + "_" + i + "_" + j, t = this.imgs[key], self = this;
        if (!t) {
            t = this.imgs[key] = { img: new Image(), ok: false, failed: false, used: 0 };
            t.img.onload = function () { t.ok = true; self.loaded++; self.version++; };
            t.img.onerror = function () { t.failed = true; self.failed++; };
            t.img.src = TILE_BASE + key + ".texture";
            this.count++;
            if (this.count > TILE_CACHE) this.evict();
        }
        t.used = Date.now();
        return t;
    };

    TileStore.prototype.evict = function () {
        var keys = Object.keys(this.imgs);
        keys.sort(function (a, b) { return this.imgs[a].used - this.imgs[b].used; }.bind(this));
        for (var k = 0; k < keys.length - TILE_CACHE * 0.75; k++) { this.imgs[keys[k]].img.src = ""; delete this.imgs[keys[k]]; this.count--; }
    };

    // true when tiles can be loaded at all (false in a normal browser: no game files)
    TileStore.prototype.usable = function () { return this.loaded > 0 || this.failed < 4; };

    function tileLevel(mpp) {
        // level L has 2^(L-1) m per texture pixel: pick the one closest to the screen scale
        var L = Math.round(Math.log(Math.max(mpp, 0.25)) / Math.LN2) + 1;
        return Math.max(0, Math.min(TILE_MAX_LEVEL, L));
    }

    // draws the game's tiles; returns false if nothing could be drawn (caller falls back to OSM)
    MiniMap.prototype.drawGameTiles = function (ctx, x0, z0, x1, z1, mpp) {
        var T = this.tiles, L = tileLevel(mpp), size = 512 * Math.pow(2, L), drewAny = false;
        var layers = this.opt.terrain ? ["background", "roads"] : ["roads"];
        var i0 = Math.floor(x0 / size), i1 = Math.floor(x1 / size), j0 = Math.floor(z0 / size), j1 = Math.floor(z1 / size);
        for (var li = 0; li < layers.length; li++) {
            for (var i = i0; i <= i1; i++) for (var j = j0; j <= j1; j++) {
                var t = T.get(layers[li], L, i, j);
                if (t.ok) {
                    ctx.drawImage(t.img, i * size, j * size, size, size);
                    drewAny = true;
                } else if (!t.failed) {
                    // not loaded yet: use the coarser level meanwhile (if already there)
                    var p = L + 1 <= TILE_MAX_LEVEL ? T.imgs[layers[li] + "_" + (L + 1) + "_" + Math.floor(i / 2) + "_" + Math.floor(j / 2)] : null;
                    if (p && p.ok) {
                        var ps = size * 2;
                        ctx.drawImage(p.img, Math.floor(i / 2) * ps, Math.floor(j / 2) * ps, ps, ps);
                        drewAny = true;
                    }
                }
            }
        }
        return drewAny;
    };

    // Static layers (areas, rivers, buildings, roads). ctx must already map world coords to pixels.
    MiniMap.prototype.drawStatic = function (ctx, cx, cz, mpp, reach) {
        var opt = this.opt;
        var x0 = cx - reach, x1 = cx + reach, z0 = cz - reach, z1 = cz + reach;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        if (opt.source === "game" && this.tiles.usable()) {
            if (this.drawGameTiles(ctx, x0, z0, x1, z1, mpp)) { this.lastSource = "game"; return; }
            if (this.tiles.loaded > 0) return;   // tiles still loading: keep the plain background
        }
        this.lastSource = "osm";

        // areas, grouped by kind to minimise style changes
        var areas = this.data.areas || [], A = this.areas, kinds = { f: [], g: [], r: [], i: [], w: [] };
        A.stamp++;
        A.grid.query(x0, z0, x1, z1, A.seen, A.stamp, function (i) { var a = areas[i]; if (kinds[a.t]) kinds[a.t].push(a.p); });
        ["g", "r", "i", "f", "w"].forEach(function (k) {
            var list = kinds[k];
            if (!list.length) return;
            ctx.fillStyle = COLORS[k];
            ctx.beginPath();
            for (var i = 0; i < list.length; i++) path(ctx, list[i], true);
            ctx.fill();
        });

        // rivers
        var rivers = this.data.rivers || [], RV = this.rivers;
        RV.stamp++;
        ctx.strokeStyle = COLORS.river;
        RV.grid.query(x0, z0, x1, z1, RV.seen, RV.stamp, function (i) {
            ctx.lineWidth = (rivers[i].k === 1 ? 3 : 1.6) * mpp;
            ctx.beginPath(); path(ctx, rivers[i].p, false); ctx.stroke();
        });

        // buildings (only when zoomed in enough)
        if (opt.buildings && mpp < 3.2) {
            var bl = this.data.buildings || [], BI = this.buildings;
            BI.stamp++;
            ctx.fillStyle = COLORS.building;
            ctx.beginPath();
            BI.grid.query(x0, z0, x1, z1, BI.seen, BI.stamp, function (i) { path(ctx, bl[i], true); });
            ctx.fill();
        }

        // roads: casing pass then fill pass, minor roads first
        var byRank = [[], [], [], [], [], [], [], [], [], []];
        this.locator.forEachRoadIn(x0, z0, x1, z1, function (road) { byRank[Math.min(9, road.k)].push(road); });
        var widthF = Math.max(0.7, Math.min(1.3, 1.6 / mpp));
        if (mpp > 3) { byRank[8] = []; byRank[9] = []; }  // hide tracks when zoomed out
        if (mpp > 5) byRank[7] = [];
        var order = [9, 8, 7, 6, 5, 4, 3, 2, 1];
        var pass = function (casing) {
            for (var o = 0; o < order.length; o++) {
                var rank = order[o], list = byRank[rank];
                if (!list.length) continue;
                var px = (ROAD_PX[rank] || 1.4) * widthF;
                ctx.lineWidth = (casing ? px + 2 : px) * mpp;
                ctx.strokeStyle = casing ? COLORS.casing : (COLORS.road[rank] || COLORS.road[8]);
                ctx.beginPath();
                var race = [];
                for (var i = 0; i < list.length; i++) {
                    if (list[i].race && !casing) race.push(list[i]); else path(ctx, list[i].p, false);
                }
                ctx.stroke();
                if (race.length) {
                    ctx.strokeStyle = COLORS.raceway;
                    ctx.beginPath();
                    for (var j = 0; j < race.length; j++) path(ctx, race[j].p, false);
                    ctx.stroke();
                }
            }
        };
        pass(true);
        pass(false);
    };

    // Renders the static layers once, north-up, into an offscreen canvas around (cx, cz).
    // Each frame then only rotates/translates that image: cheap and smooth.
    MiniMap.prototype.buildCache = function (cx, cz, mpp, R, key) {
        var margin = Math.round(R * 0.7), half = Math.ceil(R * 1.2 + margin + 4), side = half * 2;
        var c = this.cache || { canvas: document.createElement("canvas") };
        if (c.canvas.width !== side || c.canvas.height !== side) { c.canvas.width = side; c.canvas.height = side; }
        var g = c.canvas.getContext("2d");
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.fillStyle = COLORS.bg;
        g.fillRect(0, 0, side, side);
        g.translate(half, half);
        g.scale(1 / mpp, 1 / mpp);
        g.translate(-cx, -cz);
        var t0 = Date.now();
        this.drawStatic(g, cx, cz, mpp, half * mpp * 1.05);
        g.setTransform(1, 0, 0, 1, 0, 0);
        c.cx = cx; c.cz = cz; c.mpp = mpp; c.half = half; c.margin = margin; c.key = key; c.R = R;
        c.ms = Date.now() - t0;
        this.cache = c;
        this.cacheBuilds = (this.cacheBuilds || 0) + 1;
        return c;
    };

    // state: { x, z, speedKmh, others: [{x,z,name}], pois: [{x,z,type,name}], route: [[x,z],...] }
    MiniMap.prototype.render = function (st) {
        var cv = this.canvas, ctx = this.ctx;
        var W = cv.clientWidth || 300, H = cv.clientHeight || 300;
        if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
        var opt = this.opt;
        COLORS = STYLES[opt.style] || STYLES.standard;
        // auto zoom: from 30 to 120 km/h widen the view
        var speedF = 1 + (AUTOZOOM[opt.autoZoom] || 0) * Math.max(0, Math.min(1, ((st.speedKmh || 0) - 30) / 90));
        var mpp = ZOOMS[this.zoom] * speedF, s = 1 / mpp;
        var rot = this.headingUp ? -this.heading : 0;
        var R = Math.min(W, H) / 2, cx = st.x, cz = st.z;
        this.view = { W: W, H: H, s: s, rot: rot, cx: cx, cz: cz };
        var reach = R * mpp * 1.45; // world radius covering the (rotated) view

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, W, H);
        ctx.save();
        ctx.beginPath();
        ctx.arc(W / 2, H / 2, R, 0, Math.PI * 2);
        ctx.clip();
        ctx.fillStyle = COLORS.bg;
        ctx.fillRect(0, 0, W, H);

        var drawn = false;
        if (this.useCache !== false) {
            try {
                var key = opt.style + "|" + (opt.buildings ? 1 : 0) + "|" + this.zoom + "|" + R + "|" + opt.source +
                    "|" + (opt.terrain ? 1 : 0) + "|" + (opt.source === "game" ? this.tiles.version : 0);
                var c = this.cache, lim;
                if (c) lim = c.margin * c.mpp;
                if (!c || c.key !== key || mpp / c.mpp > 1.15 || mpp / c.mpp < 0.87 ||
                    Math.abs(cx - c.cx) > lim || Math.abs(cz - c.cz) > lim) {
                    c = this.buildCache(cx, cz, mpp, R, key);
                }
                var k = c.mpp / mpp;
                ctx.translate(W / 2, H / 2);
                ctx.rotate(rot);
                ctx.scale(k, k);
                ctx.drawImage(c.canvas, (c.cx - cx) / c.mpp - c.half, (c.cz - cz) / c.mpp - c.half);
                ctx.setTransform(1, 0, 0, 1, 0, 0);
                drawn = true;
            } catch (e) {
                this.useCache = false;
                this.cacheError = String(e);
                ctx.setTransform(1, 0, 0, 1, 0, 0);
            }
        }
        if (!drawn) {
            ctx.translate(W / 2, H / 2);
            ctx.rotate(rot);
            ctx.scale(s, s);
            ctx.translate(-cx, -cz);
            this.drawStatic(ctx, cx, cz, mpp, reach);
            ctx.setTransform(1, 0, 0, 1, 0, 0);
        }

        // game navigation route (world coords)
        if (st.routes && st.routes.length) {
            ctx.translate(W / 2, H / 2);
            ctx.rotate(rot);
            ctx.scale(s, s);
            ctx.translate(-cx, -cz);
            ctx.lineJoin = "round";
            ctx.lineCap = "round";
            for (var pass2 = 0; pass2 < 2; pass2++) {
                ctx.strokeStyle = pass2 ? COLORS.route : "rgba(0,0,0,0.5)";
                ctx.lineWidth = (pass2 ? 4.5 : 7) * mpp;
                ctx.beginPath();
                for (var ri = 0; ri < st.routes.length; ri++) path(ctx, st.routes[ri], false);
                ctx.stroke();
            }
            ctx.setTransform(1, 0, 0, 1, 0, 0);
        }

        // --- screen-space overlays (upright) ---
        var cosR = Math.cos(rot), sinR = Math.sin(rot);
        var toScreen = function (x, z) {
            var dx = (x - cx) * s, dz = (z - cz) * s;
            return [W / 2 + dx * cosR - dz * sinR, H / 2 + dx * sinR + dz * cosR];
        };

        // place labels
        // labels: the game's own town labels (exact positions) plus OSM names the game does not have
        var gameLabels = opt.labels ? (st.labels || []) : [];
        var labelNames = {};
        for (var li = 0; li < gameLabels.length; li++) labelNames[gameLabels[li].n.toLowerCase()] = 1;
        var places = opt.labels ? gameLabels.concat((this.data.places || []).filter(function (p) {
            return !labelNames[p.n.toLowerCase()];
        })) : [];
        ctx.font = "600 12px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        for (var pi = 0; pi < places.length; pi++) {
            var pl = places[pi];
            var major = pl.t === "town" || pl.t === "city" || pl.t === "village" || pl.t === "game";
            if (!major && (mpp > 1.3 || pl.t === "isolated_dwelling")) continue;
            if (Math.abs(pl.x - cx) > reach || Math.abs(pl.z - cz) > reach) continue;
            var sp = toScreen(pl.x, pl.z);
            ctx.lineWidth = 3;
            ctx.strokeStyle = "rgba(0,0,0,0.75)";
            ctx.strokeText(pl.n, sp[0], sp[1]);
            ctx.fillStyle = major ? COLORS.label : "rgba(255,255,255,0.75)";
            ctx.fillText(pl.n, sp[0], sp[1]);
        }

        // game POIs
        var pois = opt.pois ? (st.pois || []) : [];
        for (var qi = 0; qi < pois.length; qi++) {
            var q = pois[qi], qp = toScreen(q.x, q.z);
            if (Math.abs(qp[0] - W / 2) > R + 10 || Math.abs(qp[1] - H / 2) > R + 10) continue;
            drawGamePoi(ctx, qp[0], qp[1], q.type, q.name, 16);
        }

        // other drivers: semi-transparent white arrows pointing where they drive
        var others = opt.others ? (st.others || []) : [];
        for (var oi = 0; oi < others.length; oi++) {
            var ot = others[oi], op = toScreen(ot.x, ot.z);
            if (Math.abs(op[0] - W / 2) > R + 10 || Math.abs(op[1] - H / 2) > R + 10) continue;
            var oa = isFinite(ot.angle) ? ot.angle * Math.PI / 180 + rot : null;
            if (oa === null) {
                ctx.beginPath();
                ctx.arc(op[0], op[1], 3, 0, Math.PI * 2);
                ctx.fillStyle = "rgba(255,255,255,0.6)";
                ctx.fill();
            } else drawArrow(ctx, op[0], op[1], oa, 10, "rgba(255,255,255,0.6)", "rgba(0,0,0,0.45)");
        }

        // shared-location pin (from a click on the map)
        if (this.pin && Date.now() < this.pin.until) {
            var pp = toScreen(this.pin.x, this.pin.z);
            var pdx = pp[0] - W / 2, pdy = pp[1] - H / 2, pd = Math.sqrt(pdx * pdx + pdy * pdy), lim = R - 18;
            if (pd > lim) { pp = [W / 2 + pdx / pd * lim, H / 2 + pdy / pd * lim + 10]; }   // off the map: keep it on the rim
            ctx.beginPath();
            ctx.moveTo(pp[0], pp[1]);
            ctx.lineTo(pp[0] - 6, pp[1] - 11);
            ctx.arc(pp[0], pp[1] - 14, 7, Math.PI * 0.8, Math.PI * 0.2, false);
            ctx.closePath();
            ctx.fillStyle = COLORS.route;
            ctx.fill();
            ctx.beginPath();
            ctx.arc(pp[0], pp[1] - 14, 2.6, 0, Math.PI * 2);
            ctx.fillStyle = "#ffffff";
            ctx.fill();
        }

        // player arrow
        drawArrow(ctx, W / 2, H / 2, this.headingUp ? 0 : this.heading, 10, "#e31710", "#ffffff");

        ctx.restore(); // circle clip
        // ring
        ctx.beginPath();
        ctx.arc(W / 2, H / 2, R - 1, 0, Math.PI * 2);
        ctx.lineWidth = 2;
        ctx.strokeStyle = "rgba(255,255,255,0.15)";
        ctx.stroke();
    };

    // Game world (x, z) -> canvas pixel, using the last rendered view
    MiniMap.prototype.worldToScreen = function (x, z) {
        var v = this.view;
        if (!v) return null;
        var dx = (x - v.cx) * v.s, dz = (z - v.cz) * v.s, c = Math.cos(v.rot), sn = Math.sin(v.rot);
        return [v.W / 2 + dx * c - dz * sn, v.H / 2 + dx * sn + dz * c];
    };

    // Canvas pixel -> game world (x, z), using the last rendered view
    MiniMap.prototype.screenToWorld = function (px, py) {
        var v = this.view;
        if (!v) return null;
        var sx = px - v.W / 2, sy = py - v.H / 2, c = Math.cos(v.rot), sn = Math.sin(v.rot);
        var dx = sx * c + sy * sn, dz = -sx * sn + sy * c;
        return { x: v.cx + dx / v.s, z: v.cz + dz / v.s };
    };

    MiniMap.compassLabel = function (headingRad) {
        var deg = ((headingRad * 180 / Math.PI) % 360 + 360) % 360;
        return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(deg / 45) % 8];
    };

    MiniMap.poiKind = poiKind;
    MiniMap.POI_STYLE = POI_STYLE;
    MiniMap.poiColor = poiColor;
    global.EifelNavMiniMap = MiniMap;
})(typeof window !== "undefined" ? window : this);
