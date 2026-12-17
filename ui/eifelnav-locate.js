// EifelNav locator: game position (x, z) -> { town, area, street, poi }.
// Pure logic, no DOM. Data: window.EIFELNAV_DATA (tools/build_data.py, (c) OpenStreetMap contributors, ODbL).
(function (global) {
    "use strict";

    var CELL = 250; // metres per grid cell
    // How far a place name "covers", by OSM place type (metres)
    var PLACE_RADIUS = { city: 4000, town: 1800, village: 900, hamlet: 400, suburb: 700,
                         neighbourhood: 350, locality: 350, isolated_dwelling: 150 };
    var SETTLEMENT = { city: 1, town: 1, village: 1, hamlet: 1 };
    var STREET_MAX = 30;   // m: beyond this you are "off road"
    var POI_MAX = 250;     // m

    function key(cx, cz) { return cx + "," + cz; }

    function Locator(data) {
        this.data = data;
        this.grid = {};
        var roads = data.roads;
        for (var r = 0; r < roads.length; r++) {
            var p = roads[r].p;
            for (var i = 0; i + 3 < p.length; i += 2) {
                var x1 = p[i], z1 = p[i + 1], x2 = p[i + 2], z2 = p[i + 3];
                var cx0 = Math.floor(Math.min(x1, x2) / CELL), cx1 = Math.floor(Math.max(x1, x2) / CELL);
                var cz0 = Math.floor(Math.min(z1, z2) / CELL), cz1 = Math.floor(Math.max(z1, z2) / CELL);
                for (var cx = cx0; cx <= cx1; cx++) for (var cz = cz0; cz <= cz1; cz++) {
                    var k = key(cx, cz);
                    (this.grid[k] || (this.grid[k] = [])).push(r, i);
                }
            }
        }
    }

    function segDist(px, pz, x1, z1, x2, z2) {
        var dx = x2 - x1, dz = z2 - z1, l2 = dx * dx + dz * dz;
        var t = l2 ? Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / l2)) : 0;
        var ex = x1 + t * dx - px, ez = z1 + t * dz - pz;
        return Math.sqrt(ex * ex + ez * ez);
    }

    function roadLabel(road) {
        if (road.n && road.r) return road.n + " (" + road.r + ")";
        return road.n || road.r || "";
    }

    // Compass direction from a to b, in game axes (x = east, z = south)
    function compass(ax, az, bx, bz) {
        var deg = (Math.atan2(bx - ax, -(bz - az)) * 180 / Math.PI + 360) % 360;
        return ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(deg / 45) % 8];
    }

    Locator.prototype.street = function (x, z) {
        var cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), best = null, bestD = STREET_MAX;
        for (var gx = cx - 1; gx <= cx + 1; gx++) for (var gz = cz - 1; gz <= cz + 1; gz++) {
            var list = this.grid[key(gx, gz)];
            if (!list) continue;
            for (var j = 0; j < list.length; j += 2) {
                var road = this.data.roads[list[j]], p = road.p, i = list[j + 1];
                var d = segDist(x, z, p[i], p[i + 1], p[i + 2], p[i + 3]);
                // small preference for named and bigger roads when nearly equidistant
                var score = d + (roadLabel(road) ? 0 : 6) + road.k * 0.5;
                if (score < bestD) { bestD = score; best = road; }
            }
        }
        return best ? { name: roadLabel(best), rank: best.k } : null;
    };

    Locator.prototype.place = function (x, z) {
        var town = null, townScore = 1, area = null, areaScore = 1, nearest = null, nearestD = Infinity;
        var places = this.data.places;
        for (var i = 0; i < places.length; i++) {
            var pl = places[i], dx = pl.x - x, dz = pl.z - z, d = Math.sqrt(dx * dx + dz * dz);
            var score = d / (PLACE_RADIUS[pl.t] || 300);
            if (SETTLEMENT[pl.t]) {
                if (score < townScore) { townScore = score; town = pl; }
                if (d < nearestD) { nearestD = d; nearest = pl; }
            } else if (score < areaScore) { areaScore = score; area = pl; }
        }
        return {
            town: town ? town.n : null,
            area: area && (!town || area.n !== town.n) ? area.n : null,
            near: !town && nearest ? { name: nearest.n, dist: Math.round(nearestD), dir: compass(x, z, nearest.x, nearest.z) } : null
        };
    };

    Locator.prototype.poi = function (x, z) {
        var best = null, bestD = POI_MAX, pois = this.data.pois;
        for (var i = 0; i < pois.length; i++) {
            var p = pois[i], dx = p.x - x, dz = p.z - z, d = Math.sqrt(dx * dx + dz * dz);
            if (d < bestD) { bestD = d; best = p; }
        }
        return best ? { name: best.n, cat: best.c, dist: Math.round(bestD) } : null;
    };

    // Nearest point on any road within maxD: { x, z, d, dx, dz } (dx, dz = unit segment direction)
    Locator.prototype.nearestRoadPoint = function (x, z, maxD) {
        var cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), best = null, bestD = maxD;
        for (var gx = cx - 1; gx <= cx + 1; gx++) for (var gz = cz - 1; gz <= cz + 1; gz++) {
            var list = this.grid[key(gx, gz)];
            if (!list) continue;
            for (var j = 0; j < list.length; j += 2) {
                var road = this.data.roads[list[j]], p = road.p, i = list[j + 1];
                if (road.k >= 8) continue; // tracks are too imprecise for calibration
                var x1 = p[i], z1 = p[i + 1], ddx = p[i + 2] - x1, ddz = p[i + 3] - z1, l2 = ddx * ddx + ddz * ddz;
                if (!l2) continue;
                var t = Math.max(0, Math.min(1, ((x - x1) * ddx + (z - z1) * ddz) / l2));
                var qx = x1 + t * ddx, qz = z1 + t * ddz, d = Math.sqrt((qx - x) * (qx - x) + (qz - z) * (qz - z));
                if (d < bestD) {
                    var l = Math.sqrt(l2);
                    bestD = d;
                    best = { x: qx, z: qz, d: d, dx: ddx / l, dz: ddz / l, road: road };
                }
            }
        }
        return best;
    };

    // Calls fn(road) once for every road with at least one segment in the box (game coords).
    Locator.prototype.forEachRoadIn = function (x0, z0, x1, z1, fn) {
        var stamp = this._stamp = (this._stamp || 0) + 1;
        var seen = this._seen || (this._seen = new Uint32Array(this.data.roads.length));
        for (var gx = Math.floor(x0 / CELL); gx <= Math.floor(x1 / CELL); gx++) {
            for (var gz = Math.floor(z0 / CELL); gz <= Math.floor(z1 / CELL); gz++) {
                var list = this.grid[key(gx, gz)];
                if (!list) continue;
                for (var j = 0; j < list.length; j += 2) {
                    var r = list[j];
                    if (seen[r] === stamp) continue;
                    seen[r] = stamp;
                    fn(this.data.roads[r]);
                }
            }
        }
    };

    Locator.prototype.locate = function (x, z) {
        var pl = this.place(x, z);
        return { town: pl.town, area: pl.area, near: pl.near, street: this.street(x, z), poi: this.poi(x, z) };
    };

    // Banner text, e.g. "Adenau · Hauptstraße (B258) · Pizzeria Mediterraneo 40 m"
    Locator.format = function (loc) {
        var parts = [];
        if (loc.town) parts.push(loc.town + (loc.area ? " – " + loc.area : ""));
        else if (loc.area) parts.push(loc.area);
        else if (loc.near) parts.push((loc.near.dist / 1000).toFixed(1) + " km " + loc.near.dir + " di " + loc.near.name);
        if (loc.street && loc.street.name) parts.push(loc.street.name);
        if (loc.poi) parts.push(loc.poi.name + " " + loc.poi.dist + " m");
        return parts.join(" · ");
    };

    global.EifelNavLocator = Locator;
})(typeof window !== "undefined" ? window : this);
