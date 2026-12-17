// EifelNav turn-by-turn: turns the game's navigation route into manoeuvres (turns at OSM junctions,
// roundabout exits) and tracks progress along it.
(function () {
    "use strict";
    var JCELL = 100;
    var JUNCTION_NEAR = 11;   // m: a junction this close to the route is passed through
    var LOOK = 28;            // m before/after a junction used to measure the turn angle
    var OFF_ROUTE = 45;       // m

    function Guide(data, locator) {
        this.locator = locator;
        this.jgrid = {};
        var j = data.junctions || [];
        for (var i = 0; i < j.length; i += 2) {
            var k = Math.floor(j[i] / JCELL) + "," + Math.floor(j[i + 1] / JCELL);
            (this.jgrid[k] || (this.jgrid[k] = [])).push(j[i], j[i + 1]);
        }
        this.route = null;
    }

    function bearing(ax, az, bx, bz) { return Math.atan2(bx - ax, -(bz - az)); }
    function angDiff(a, b) {
        var d = b - a;
        while (d > Math.PI) d -= 2 * Math.PI;
        while (d < -Math.PI) d += 2 * Math.PI;
        return d;
    }

    // lines: polylines in map-data frame; carX/Z: car in the same frame (to orient the route)
    // dest (optional {x, z}): where the destination is known to be. The game recomputes the route
    // all the time: the destination end stays put while the start follows the car, so the end
    // nearest to the known destination is the far end. Only without it the car decides.
    Guide.prototype.setRoute = function (lines, carX, carZ, dest) {
        var pts = [];
        for (var i = 0; i < lines.length; i++) {
            var l = lines[i];
            for (var k = 0; k + 1 < l.length; k += 2) {
                var n = pts.length;
                if (n >= 2 && Math.abs(pts[n - 2] - l[k]) < 0.5 && Math.abs(pts[n - 1] - l[k + 1]) < 0.5) continue;
                pts.push(l[k], l[k + 1]);
            }
        }
        if (pts.length < 4) { this.route = null; return; }
        var n2 = pts.length;
        var dFirst = Math.hypot(pts[0] - carX, pts[1] - carZ), dLast = Math.hypot(pts[n2 - 2] - carX, pts[n2 - 1] - carZ);
        var reverse = dLast < dFirst;
        if (dest) {
            var eFirst = Math.hypot(pts[0] - dest.x, pts[1] - dest.z), eLast = Math.hypot(pts[n2 - 2] - dest.x, pts[n2 - 1] - dest.z);
            // trusted only if the destination really sits at one end of the route
            if (Math.min(eFirst, eLast) < 250 && Math.abs(eFirst - eLast) > 20) reverse = eFirst < eLast;
        }
        this.reversed = reverse;
        if (reverse) {
            var rev = [];
            for (var r = n2 - 2; r >= 0; r -= 2) rev.push(pts[r], pts[r + 1]);
            pts = rev;
        }
        var cum = [0];
        for (var c = 2; c < pts.length; c += 2) cum.push(cum[cum.length - 1] + Math.hypot(pts[c] - pts[c - 2], pts[c + 1] - pts[c - 1]));
        this.route = { p: pts, cum: cum, len: cum[cum.length - 1] };
        this.progress = 0;
        this.seg = 0;
        this.maneuvers = this.computeManeuvers();
    };

    // point at route distance s
    Guide.prototype.at = function (s) {
        var R = this.route, cum = R.cum, p = R.p;
        s = Math.max(0, Math.min(R.len, s));
        var lo = 0, hi = cum.length - 1;
        while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (cum[mid] <= s) lo = mid; else hi = mid; }
        var segLen = cum[hi] - cum[lo] || 1, t = (s - cum[lo]) / segLen;
        return [p[lo * 2] + (p[hi * 2] - p[lo * 2]) * t, p[lo * 2 + 1] + (p[hi * 2 + 1] - p[lo * 2 + 1]) * t];
    };

    Guide.prototype.headingAt = function (s0, s1) {
        var a = this.at(s0), b = this.at(s1);
        return bearing(a[0], a[1], b[0], b[1]);
    };

    Guide.prototype.roadAt = function (s) {
        var q = this.at(s), r = this.locator.nearestRoadPoint(q[0], q[1], 9);
        return r ? r.road : null;
    };

    function roadLabel(road) {
        if (!road) return "";
        if (road.n && road.r) return road.n + " (" + road.r + ")";
        return road.n || road.r || "";
    }

    Guide.prototype.computeManeuvers = function () {
        var R = this.route, p = R.p, hits = [];
        // junctions passed by the route, with their route distance
        for (var i = 0; i + 3 < p.length; i += 2) {
            var x1 = p[i], z1 = p[i + 1], x2 = p[i + 2], z2 = p[i + 3], dx = x2 - x1, dz = z2 - z1, l2 = dx * dx + dz * dz;
            if (!l2) continue;
            var gx0 = Math.floor((Math.min(x1, x2) - JUNCTION_NEAR) / JCELL), gx1 = Math.floor((Math.max(x1, x2) + JUNCTION_NEAR) / JCELL);
            var gz0 = Math.floor((Math.min(z1, z2) - JUNCTION_NEAR) / JCELL), gz1 = Math.floor((Math.max(z1, z2) + JUNCTION_NEAR) / JCELL);
            for (var gx = gx0; gx <= gx1; gx++) for (var gz = gz0; gz <= gz1; gz++) {
                var list = this.jgrid[gx + "," + gz];
                if (!list) continue;
                for (var j = 0; j < list.length; j += 2) {
                    var t = Math.max(0, Math.min(1, ((list[j] - x1) * dx + (list[j + 1] - z1) * dz) / l2));
                    var qx = x1 + t * dx, qz = z1 + t * dz;
                    if (Math.hypot(qx - list[j], qz - list[j + 1]) < JUNCTION_NEAR) hits.push(R.cum[i / 2] + t * Math.sqrt(l2));
                }
            }
        }
        hits.sort(function (a, b) { return a - b; });
        var js = [];
        for (var h = 0; h < hits.length; h++) if (!js.length || hits[h] - js[js.length - 1] > 10) js.push(hits[h]);

        // route samples on roundabouts
        var rb = [];
        for (var s = 0; s <= R.len; s += 5) {
            var road = this.roadAt(s);
            var on = !!(road && road.rb);
            if (on) {
                var last = rb[rb.length - 1];
                if (last && s - last.out <= 10) last.out = s; else rb.push({ inn: s, out: s });
            }
        }

        var out = [];
        for (var b = 0; b < rb.length; b++) {
            var ring = rb[b], exits = 0;
            for (var q = 0; q < js.length; q++) if (js[q] > ring.inn + 4 && js[q] <= ring.out + 8) exits++;
            var a = angDiff(this.headingAt(ring.inn - LOOK, ring.inn - 3), this.headingAt(ring.out + 3, ring.out + LOOK));
            out.push({ s: ring.inn, type: "roundabout", exit: Math.max(1, exits), angle: a, road: roadLabel(this.roadAt(ring.out + 25)) });
        }
        for (var m = 0; m < js.length; m++) {
            var sj = js[m], inRing = false;
            for (var b2 = 0; b2 < rb.length; b2++) if (sj >= rb[b2].inn - 12 && sj <= rb[b2].out + 12) inRing = true;
            if (inRing || sj < 15 || sj > R.len - 10) continue;
            var ang = angDiff(this.headingAt(sj - LOOK, sj - 3), this.headingAt(sj + 3, sj + LOOK));
            var deg = Math.abs(ang) * 180 / Math.PI;
            if (deg < 28) continue;
            var before = this.roadAt(sj - 20), after = this.roadAt(sj + 22);
            // the road itself bends at the junction: no instruction (common on Eifel roads)
            if (before && after && (before === after ||
                ((before.n || before.r) && before.n === after.n && before.r === after.r)) && deg < 75) continue;
            var type = deg < 50 ? "slight" : deg < 140 ? "turn" : deg < 165 ? "sharp" : "uturn";
            out.push({ s: sj, type: type, dir: ang < 0 ? "left" : "right", angle: ang, road: roadLabel(after) });
        }
        out.push({ s: R.len, type: "arrive", angle: 0, road: "" });
        out.sort(function (a, b) { return a.s - b.s; });
        return out;
    };

    // x, z: car in map-data frame. Returns { next, after, dist, remaining, off }
    Guide.prototype.update = function (x, z) {
        var R = this.route;
        if (!R) return null;
        var p = R.p, n = p.length / 2, best = Infinity, bestS = this.progress, bestSeg = this.seg;
        var from = Math.max(0, this.seg - 20), to = Math.min(n - 1, this.seg + 200);
        for (var pass = 0; pass < 2; pass++) {
            for (var i = from; i < to; i++) {
                var x1 = p[i * 2], z1 = p[i * 2 + 1], dx = p[i * 2 + 2] - x1, dz = p[i * 2 + 3] - z1, l2 = dx * dx + dz * dz;
                var t = l2 ? Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / l2)) : 0;
                var d = Math.hypot(x1 + t * dx - x, z1 + t * dz - z);
                if (d < best) { best = d; bestS = R.cum[i] + t * Math.sqrt(l2); bestSeg = i; }
            }
            if (best < OFF_ROUTE) break;
            from = 0; to = n - 1;   // lost: search the whole route
        }
        this.progress = bestS;
        this.seg = bestSeg;
        var ms = this.maneuvers, next = null, after = null;
        for (var k = 0; k < ms.length; k++) {
            if (ms[k].s > bestS + 3) { next = ms[k]; after = ms[k + 1] || null; break; }
        }
        return { next: next, after: after, dist: next ? next.s - bestS : 0, remaining: R.len - bestS, off: best > OFF_ROUTE };
    };

    // ---------------------------------------------------------------- icon
    function arrowHead(ctx, x, y, a, size) {
        ctx.beginPath();
        ctx.moveTo(x + Math.sin(a) * size, y - Math.cos(a) * size);
        ctx.lineTo(x + Math.sin(a + 2.4) * size * 0.8, y - Math.cos(a + 2.4) * size * 0.8);
        ctx.lineTo(x + Math.sin(a - 2.4) * size * 0.8, y - Math.cos(a - 2.4) * size * 0.8);
        ctx.closePath();
        ctx.fill();
    }

    // Draws a Google-Maps-like manoeuvre icon in a square canvas
    Guide.drawIcon = function (canvas, m) {
        var ctx = canvas.getContext("2d"), S = canvas.width, c = S / 2;
        ctx.clearRect(0, 0, S, S);
        if (!m) return;
        ctx.strokeStyle = "#fff";
        ctx.fillStyle = "#fff";
        ctx.lineWidth = S * 0.1;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        var head = S * 0.17;
        if (m.type === "arrive") {
            ctx.beginPath();
            ctx.arc(c, S * 0.4, S * 0.2, Math.PI * 0.75, Math.PI * 2.25);
            ctx.lineTo(c, S * 0.85);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = "#1a73e8";
            ctx.beginPath();
            ctx.arc(c, S * 0.4, S * 0.08, 0, Math.PI * 2);
            ctx.fill();
            return;
        }
        if (m.type === "roundabout") {
            var r = S * 0.17, cy = S * 0.42;
            ctx.beginPath();
            ctx.arc(c, cy, r, 0, Math.PI * 2);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(c, S * 0.92);
            ctx.lineTo(c, cy + r);
            ctx.stroke();
            var a = m.angle, ex = c + Math.sin(a) * r, ey = cy - Math.cos(a) * r;
            var tx = c + Math.sin(a) * S * 0.38, ty = cy - Math.cos(a) * S * 0.38;
            ctx.beginPath();
            ctx.moveTo(ex, ey);
            ctx.lineTo(tx, ty);
            ctx.stroke();
            arrowHead(ctx, tx + Math.sin(a) * head * 0.6, ty - Math.cos(a) * head * 0.6, a, head);
            return;
        }
        if (m.type === "uturn") {
            var sx = m.dir === "left" ? c + S * 0.12 : c - S * 0.12, ox = m.dir === "left" ? c - S * 0.14 : c + S * 0.14;
            ctx.beginPath();
            ctx.moveTo(sx, S * 0.9);
            ctx.lineTo(sx, S * 0.38);
            ctx.arc((sx + ox) / 2, S * 0.38, Math.abs(sx - ox) / 2, 0, Math.PI, m.dir !== "left");
            ctx.lineTo(ox, S * 0.55);
            ctx.stroke();
            arrowHead(ctx, ox, S * 0.68, Math.PI, head);
            return;
        }
        var ang = m.angle || 0, jx = c, jy = S * 0.55;
        ctx.beginPath();
        ctx.moveTo(c, S * 0.95);
        ctx.lineTo(jx, jy);
        var len = S * 0.3, ex2 = jx + Math.sin(ang) * len, ey2 = jy - Math.cos(ang) * len;
        ctx.lineTo(ex2, ey2);
        ctx.stroke();
        arrowHead(ctx, ex2 + Math.sin(ang) * head * 0.55, ey2 - Math.cos(ang) * head * 0.55, ang, head);
    };

    window.EifelNavGuide = Guide;
})();
