// EifelNav: location banner, minimap, turn-by-turn and quick search for AC EVO Eifel Free Roam.
(function () {
    "use strict";
    var VERSION = "0.7.1";
    var H = window.EifelNavHost, log = H.log, store = H.store;
    var BANNER_MS = 400;
    var GAME_POI_MAX = 150;   // m: prefer the game's own POIs (they match in-game signage)
    var GUIDE_FRESH_MS = 12000, GUIDE_NEAR = 1200;
    var NAV_DEST_POI = "FreeRoamNavigationDest_TO_POI", NAV_DEST_DRIVER = "FreeRoamNavigationDest_TO_DRIVER";
    var NAV_FAST = "FreeRoamNavigationType_FAST";
    var locator = null, guide = null;
    var seenPoiTypes = {}, guidByName = {}, carsSource = "";

    // ------------------------------------------------------------------ settings
    var SPECS = [
        { type: "section", label: "Minimap" },
        { key: "showMap", type: "toggle", label: "Show minimap", value: true },
        { key: "source", type: "choice", label: "Map", value: "game", options: ["game", "osm"],
          labels: { game: "Game", osm: "OpenStreetMap" } },
        { key: "terrain", type: "toggle", label: "Game map: terrain layer", value: true },
        { key: "style", type: "choice", label: "Map style", value: "standard", options: ["standard", "night", "light"],
          labels: { standard: "Standard", night: "Night", light: "Light" } },
        { key: "headingUp", type: "toggle", label: "Rotate map with car", value: true },
        { key: "autoZoom", type: "choice", label: "Auto zoom", value: "medium", options: ["off", "light", "medium", "strong"],
          labels: { off: "Off", light: "Light", medium: "Med", strong: "Strong" } },
        { key: "buildings", type: "toggle", label: "Buildings", value: true },
        { key: "labels", type: "toggle", label: "Town names", value: true },
        { key: "pois", type: "toggle", label: "Game POIs", value: true },
        { key: "others", type: "toggle", label: "Other drivers", value: true },
        { key: "mapSize", type: "range", label: "Map size", value: 1, min: 0.6, max: 1.6, step: 0.1 },
        { key: "opacity", type: "range", label: "Opacity", value: 1, min: 0.3, max: 1, step: 0.1 },
        { type: "section", label: "Navigation" },
        { key: "route", type: "toggle", label: "Show route on map", value: true },
        { key: "guide", type: "toggle", label: "Turn-by-turn directions", value: true },
        { type: "section", label: "Location banner" },
        { key: "showStreet", type: "toggle", label: "Street", value: true },
        { key: "showPoi", type: "toggle", label: "Nearest POI", value: true },
        { key: "lang", type: "choice", label: "Language", value: "en", options: ["en", "it", "de"],
          labels: { en: "EN", it: "IT", de: "DE" } },
        { type: "section", label: "Map alignment" },
        { key: "autoAlign", type: "toggle", label: "Auto-align while driving", value: true },
        { key: "resetAlign", type: "action", label: "Forget learned alignment", button: "Reset" },
        { key: "collect", type: "toggle", label: "Log driving lines (anonymous, local)", value: false },
        { type: "info", label: "EifelNav " + VERSION + " · Map data © OpenStreetMap contributors (ODbL)" }
    ];
    var opts = {};
    (function () {
        var saved = store.get("opts", {}) || {};
        // before 0.7 driving-line logging was on by default: from now on it is opt-in
        if (!store.get("optsV", 0)) { delete saved.collect; store.set("optsV", 2); }
        SPECS.forEach(function (s) { if (s.key && "value" in s) opts[s.key] = s.key in saved ? saved[s.key] : s.value; });
    })();
    function setOpt(key, value) {
        opts[key] = value;
        var out = {};
        SPECS.forEach(function (s) { if (s.key && "value" in s) out[s.key] = opts[s.key]; });
        store.set("opts", out);
    }

    var TEXT = {
        en: { me: "I'm in ", pt: "Meet me at ", near: "near ", send: "SEND TO CHAT", sent: "Sent to chat",
              pinOff: "Pin removed", navOff: "Navigation cleared", navTo: "Navigating to ", noNav: "The game could not start the navigation – pin set", navVia: "{n}: navigating to {p} ({d} away) – pin on the spot",
              search: "Search place, POI or driver", settings: "Settings", follow: "Following ",
              left: "left", right: "right", turn: "Turn {d}", slight: "Keep {d}", sharp: "Sharp {d}", uturn: "Make a U-turn",
              rb: "Roundabout: exit {n}", arrive: "Arrive", onto: " onto " },
        it: { me: "Sono a ", pt: "Ci vediamo a ", near: "vicino a ", send: "INVIA IN CHAT", sent: "Inviato in chat",
              pinOff: "Segnaposto rimosso", navOff: "Navigazione annullata", navTo: "Navigazione verso ", noNav: "Il gioco non ha avviato la navigazione – segnaposto messo", navVia: "{n}: navigazione verso {p} (a {d}) – segnaposto sul punto",
              search: "Cerca località, POI o pilota", settings: "Impostazioni", follow: "Segui ",
              left: "a sinistra", right: "a destra", turn: "Svolta {d}", slight: "Tieni {d}", sharp: "Svolta decisa {d}",
              uturn: "Inversione a U", rb: "Rotonda: {n}ª uscita", arrive: "Arrivo", onto: " su " },
        de: { me: "Ich bin in ", pt: "Treffpunkt: ", near: "bei ", send: "IN DEN CHAT", sent: "Im Chat gesendet",
              pinOff: "Markierung entfernt", navOff: "Navigation beendet", navTo: "Navigation zu ", noNav: "Das Spiel hat die Navigation nicht gestartet – Markierung gesetzt", navVia: "{n}: Navigation zu {p} ({d} entfernt) – Markierung am Ort",
              search: "Ort, POI oder Fahrer suchen", settings: "Einstellungen", follow: "Folge ",
              left: "links", right: "rechts", turn: "{d} abbiegen", slight: "Leicht {d}", sharp: "Scharf {d}",
              uturn: "Wenden", rb: "Kreisverkehr: {n}. Ausfahrt", arrive: "Ziel", onto: " auf " }
    };
    function tr() { return TEXT[opts.lang] || TEXT.en; }

    // ------------------------------------------------------------------ data helpers
    function getLocator() {
        if (!locator && window.EIFELNAV_DATA && window.EifelNavLocator) {
            var t0 = Date.now(), d = window.EIFELNAV_DATA;
            locator = new window.EifelNavLocator(d);
            guide = new window.EifelNavGuide(d, locator);
            log("data v" + d.version + ": " + d.roads.length + " roads, " + (d.junctions || []).length / 2 + " junctions, " +
                d.places.length + " places, index " + (Date.now() - t0) + " ms");
        }
        return locator;
    }

    function fmtDist(m) {
        if (m >= 10000) return Math.round(m / 1000) + " km";
        if (m >= 1000) return (m / 1000).toFixed(1) + " km";
        return (m >= 300 ? Math.round(m / 50) * 50 : Math.round(m / 10) * 10) + " m";
    }

    function setText(el, text) {
        if (el.textContent !== text) el.textContent = text;
        el.style.display = text ? "" : "none";
    }

    function poiGuid(p) {
        if (p.guid !== undefined && p.guid !== null && p.guid !== 0 && p.guid !== "0" && p.guid !== "") return p.guid;
        return guidByName[p.name] !== undefined ? guidByName[p.name] : null;
    }

    // Game POIs split into real POIs and town labels (poi_type "Label"), in game coordinates
    function gamePoisAndLabels() {
        var fr = window.ModelUIFreeRoamState, list = fr && fr.poi, pois = [], labels = [];
        if (list) {
            for (var i = 0; i < list.length; i++) {
                var p = list[i];
                if (!p || !p.name || (!p.pos_x && !p.pos_z)) continue;
                if (!seenPoiTypes[p.poi_type]) {
                    seenPoiTypes[p.poi_type] = 1;
                    log("poi type '" + p.poi_type + "' e.g. '" + p.name + "' guid=" + p.guid + " id='" + p.id + "'");
                }
                if (p.poi_type === "Label") labels.push({ n: p.name, name: p.name, x: p.pos_x, z: p.pos_z, t: "game", guid: poiGuid(p) });
                else pois.push({ x: p.pos_x, z: p.pos_z, name: p.name, type: p.poi_type, id: p.id, guid: poiGuid(p) });
            }
        }
        return { pois: pois, labels: labels };
    }

    // Cars in the session, as plain copies (the game's model elements must not be kept).
    // Since the December 2026 game update they live in ModelUIFreeRoamCars: positions[i] (coordinates, angle,
    // is_player) and details[i] (names, car, number) share the index. Before: ModelUIFreeRoamState.cars_on_freeroam.
    function freeRoamCars() {
        var model = window.ModelUIFreeRoamCars, fr = window.ModelUIFreeRoamState;
        var split = !!(model && model.positions);
        var pos = split ? model.positions : fr && fr.cars_on_freeroam, det = split ? model.details : pos, out = [];
        var source = split ? "ModelUIFreeRoamCars" : pos ? "cars_on_freeroam" : "none";
        if (source !== carsSource) { carsSource = source; log("drivers: source " + source + ", cars " + (pos ? pos.length : 0)); }
        if (!pos) return out;
        for (var i = 0; i < pos.length; i++) {
            var p = pos[i], d = (det && det[i]) || {};
            if (!p || (!p.coord_x && !p.coord_y)) continue;
            out.push({
                x: p.coord_x, z: p.coord_y, angle: p.car_angle, isPlayer: !!p.is_player,
                name: d.player_name, car: d.car_name, guid: d.car_guid,
                // car_guid is the car, not the person: the game tells drivers apart by car number
                key: d.car_number ? "#" + d.car_number : d.player_name || d.car_guid || "i" + i
            });
        }
        return out;
    }

    function others() {
        var all = freeRoamCars(), out = [], mine = null;
        for (var i = 0; i < all.length; i++) { if (all[i].isPlayer) mine = all[i]; else out.push(all[i]); }
        return { list: out, mine: mine };
    }

    // ------------------------------------------------------------------ automatic alignment
    // Per 200 m cell, least squares on the perpendicular distance between the car and the OSM road it drives along.
    var calib = (function () {
        var CELL = 200, LAMBDA = 4, DECAY = 0.998, MAXW = 400;
        var cells = store.get("align", {}) || {};
        var dirty = false, lastSave = 0, samples = 0;
        function key(i, j) { return i + "," + j; }
        function add(x, z, nx, nz, d) {
            var k = key(Math.floor(x / CELL), Math.floor(z / CELL)), c = cells[k] || (cells[k] = [0, 0, 0, 0, 0]);
            for (var i = 0; i < 5; i++) c[i] *= DECAY;
            if (c[0] + c[2] < MAXW) { c[0] += nx * nx; c[1] += nx * nz; c[2] += nz * nz; c[3] += nx * d; c[4] += nz * d; }
            dirty = true;
            samples++;
        }
        function offset(x, z) {
            var fx = x / CELL - 0.5, fz = z / CELL - 0.5, i0 = Math.floor(fx), j0 = Math.floor(fz), u = fx - i0, v = fz - j0;
            var A = [0, 0, 0, 0, 0], ws = [[0, 0, (1 - u) * (1 - v)], [1, 0, u * (1 - v)], [0, 1, (1 - u) * v], [1, 1, u * v]];
            for (var n = 0; n < 4; n++) {
                var c = cells[key(i0 + ws[n][0], j0 + ws[n][1])];
                if (!c) continue;
                for (var m = 0; m < 5; m++) A[m] += c[m] * ws[n][2];
            }
            var a = A[0] + LAMBDA, b = A[1], dd = A[2] + LAMBDA, det = a * dd - b * b;
            if (det <= 0) return { x: 0, z: 0 };
            return { x: (dd * A[3] - b * A[4]) / det, z: (a * A[4] - b * A[3]) / det };
        }
        function save(now) {
            if (!dirty || now - lastSave < 30000) return;
            lastSave = now; dirty = false;
            var out = {};
            for (var k in cells) out[k] = cells[k].map(function (v) { return Math.round(v * 1000) / 1000; });
            store.set("align", out);
        }
        function reset() { cells = {}; dirty = false; store.set("align", {}); log("alignment reset"); }
        return { add: add, offset: offset, save: save, reset: reset,
                 stats: function () { return { cells: Object.keys(cells).length, samples: samples }; } };
    })();

    // one observation: a true game position (x, z) lies on a road running in direction (dx, dz)
    function alignPoint(loc, x, z, dx, dz, off) {
        var r = loc.nearestRoadPoint(x + off.x, z + off.z, 14);
        if (!r) return false;
        if (Math.abs(dx * r.dx + dz * r.dz) < 0.93) return false;    // not along this road
        var nx = -r.dz, nz = r.dx;
        calib.add(x, z, nx, nz, nx * (r.x - x) + nz * (r.z - z));
        return true;
    }

    function alignSample(loc, x, z, heading, speedKmh, off) {
        if (speedKmh < 25) return;
        alignPoint(loc, x, z, Math.sin(heading), -Math.cos(heading), off);
    }

    // The game's route follows the game's roads exactly: every ~15 m of it is an alignment observation.
    function alignRoute(loc, lines, off) {
        var used = 0;
        for (var i = 0; i < lines.length; i++) {
            var p = lines[i], acc = 15;
            for (var k = 0; k + 3 < p.length; k += 2) {
                var dx = p[k + 2] - p[k], dz = p[k + 3] - p[k + 1], l = Math.hypot(dx, dz);
                if (l < 0.5) continue;
                acc += l;
                if (acc < 15) continue;
                acc = 0;
                if (alignPoint(loc, (p[k] + p[k + 2]) / 2, (p[k + 1] + p[k + 3]) / 2, dx / l, dz / l, off)) used++;
            }
        }
        return used;
    }

    // ------------------------------------------------------------------ descriptions / sharing
    // x, z: map-data frame; gx, gz: same point in game coords (for game POIs)
    function describe(x, z, gx, gz) {
        var r = getLocator().locate(x, z);
        var town = r.town ? r.town + (r.area ? " – " + r.area : "") :
            r.area ? r.area : r.near ? fmtDist(r.near.dist) + " " + r.near.dir + " · " + r.near.name : "";
        var gp = null, gd = GAME_POI_MAX, gl = gamePoisAndLabels().pois;
        for (var i = 0; i < gl.length; i++) {
            var d = Math.hypot(gl[i].x - gx, gl[i].z - gz);
            if (d < gd) { gd = d; gp = { name: gl[i].name, dist: d }; }
        }
        return { town: town, street: r.street && r.street.name ? r.street.name : "", poi: gp || r.poi, r: r };
    }

    function shareText(desc, meetingPoint) {
        var t = tr(), s = (meetingPoint ? t.pt : t.me);
        s += desc.r.town || desc.r.area || (desc.r.near ? desc.r.near.name : "Eifel");
        if (desc.street) s += ", " + desc.street;
        if (desc.poi) s += " (" + t.near + desc.poi.name + ")";
        return s;
    }

    // ------------------------------------------------------------------ navigation
    function navName(st, nav, gpois) {
        if (st.navTarget && Date.now() - st.navTarget.t < 600000) return st.navTarget.name;
        var raw = String(nav.destination_name || ""), normd = raw.toLowerCase().replace(/-/g, "_");
        for (var i = 0; i < gpois.length; i++) {
            var id = String(gpois[i].id || "").toLowerCase().replace(/-/g, "_");
            if (id && normd.indexOf(id) >= 0) return gpois[i].name;
        }
        var pretty = raw.replace(/^poi_[a-z]+_/i, "").replace(/[_-]+/g, " ").trim();
        return pretty.charAt(0).toUpperCase() + pretty.slice(1);
    }

    // the game POI (or town label) the navigation leads to, if it can be identified
    function findDestPoi(st, nav, gpl) {
        var all = gpl.pois.concat(gpl.labels), i;
        if (st.navTarget && st.navTarget.guid !== undefined && st.navTarget.guid !== null) {
            for (i = 0; i < all.length; i++) if (String(all[i].guid) === String(st.navTarget.guid)) return all[i];
        }
        var normd = String(nav.destination_name || "").toLowerCase().replace(/-/g, "_");
        for (i = 0; i < all.length; i++) {
            var id = String(all[i].id || "").toLowerCase().replace(/-/g, "_");
            if (id && normd.indexOf(id) >= 0) return all[i];
        }
        var name = navName(st, nav, gpl.pois).toLowerCase();
        for (i = 0; i < all.length; i++) if (String(all[i].name).toLowerCase() === name) return all[i];
        return null;
    }

    function instruction(m) {
        var t = tr();
        if (!m) return "";
        if (m.type === "arrive") return t.arrive;
        if (m.type === "roundabout") return t.rb.replace("{n}", m.exit) + (m.road ? t.onto + m.road : "");
        if (m.type === "uturn") return t.uturn;
        var d = t[m.dir] || "";
        return t[m.type].replace("{d}", d).replace(/^./, function (c) { return c.toUpperCase(); }) + (m.road ? t.onto + m.road : "");
    }

    // SVG route (svg x = game x, svg y = game z) -> polylines [[x,z,...], ...]
    function parseRouteSvg(svg) {
        var lines = [], m, re = /\sd="([^"]+)"|\spoints="([^"]+)"/g;
        while ((m = re.exec(svg)) !== null) {
            if (m[2]) {
                var nums = m[2].trim().split(/[\s,]+/).map(Number), pl = [];
                for (var k = 0; k + 1 < nums.length; k += 2) pl.push(nums[k], nums[k + 1]);
                if (pl.length >= 4) lines.push(pl);
                continue;
            }
            var toks = m[1].match(/[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) || [], cmd = "M", cur = [0, 0], line = [], i = 0;
            var flush = function () { if (line.length >= 4) lines.push(line); line = []; };
            var num = function () { return parseFloat(toks[i++]); };
            while (i < toks.length) {
                if (/[a-zA-Z]/.test(toks[i])) { cmd = toks[i++]; if (cmd === "Z" || cmd === "z") { flush(); continue; } }
                var rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase(), x = cur[0], y = cur[1];
                if (C === "M" || C === "L" || C === "T") { x = num(); y = num(); if (rel) { x += cur[0]; y += cur[1]; } }
                else if (C === "H") { x = num(); if (rel) x += cur[0]; }
                else if (C === "V") { y = num(); if (rel) y += cur[1]; }
                else if (C === "C") { i += 4; x = num(); y = num(); if (rel) { x += cur[0]; y += cur[1]; } }
                else if (C === "S" || C === "Q") { i += 2; x = num(); y = num(); if (rel) { x += cur[0]; y += cur[1]; } }
                else if (C === "A") { i += 5; x = num(); y = num(); if (rel) { x += cur[0]; y += cur[1]; } }
                else { i++; continue; }
                if (isNaN(x) || isNaN(y)) break;
                if (C === "M") { flush(); cmd = cmd === "m" ? "l" : "L"; }
                line.push(x, y);
                cur = [x, y];
            }
            flush();
        }
        return lines;
    }

    // name: what the user chose; toast: optional message instead of "Navigating to <name>"
    function navigatePoi(st, guid, name, onFail, toast) {
        st.cleared = null;
        H.request("FreeRoamRequestNavigateTo", { dest_type: NAV_DEST_POI, type: NAV_FAST, poi_id: guid }, function (r) {
            log("navigate to poi " + guid + " (" + name + "): " + (r ? r.response : "no response"));
            if (r && r.response === "OK") {
                st.navTarget = { name: name, t: Date.now(), guid: guid };
                showToast(st, toast || tr().navTo + name, 3500, null);
            } else if (onFail) onFail();
        });
    }

    // Nearest navigable game POI or town to (gx, gz) within maxD (Infinity: anywhere)
    function nearestNavPoi(gx, gz, maxD) {
        var gl = gamePoisAndLabels(), all = gl.pois.concat(gl.labels), best = null, bd = maxD;
        for (var i = 0; i < all.length; i++) {
            if (all[i].guid === null || all[i].guid === undefined) continue;
            var d = Math.hypot(all[i].x - gx, all[i].z - gz);
            if (d < bd) { bd = d; best = all[i]; }
        }
        return best;
    }

    function choose(st, it) {
        closeSheet(st);
        var map = st.map;
        if (it.kind === "player") {
            if (map) map.pin = { x: it.x + (st.roff || st.off).x, z: it.z + (st.roff || st.off).z, until: Infinity, follow: it.key, name: it.name };
            H.request("FreeRoamRequestNavigateTo", { dest_type: NAV_DEST_DRIVER, type: NAV_FAST, driver_guid: it.guid },
                function (r) {
                    log("navigate to driver " + it.guid + ": " + (r ? r.response : "no response"));
                    if (r && r.response === "OK") { st.navTarget = { name: it.name, t: Date.now() }; showToast(st, tr().navTo + it.name, 2500, null); }
                    else showToast(st, tr().follow + it.name, 3000, null);
                });
            return;
        }
        var gx = it.gx !== undefined ? it.gx : it.x, gz = it.gz !== undefined ? it.gz : it.z;
        log("search choice: " + it.kind + " '" + it.name + "' guid=" + it.guid);
        // the game navigates only to its own POIs and towns: for anything else (OSM places, shops...)
        // navigate to the game point nearest to it and put a pin on the exact spot
        var fallback = function () {
            var p = nearestNavPoi(gx, gz, Infinity);
            if (map) map.pin = { x: gx + (st.roff || st.off).x, z: gz + (st.roff || st.off).z, until: Infinity };
            if (p && String(p.guid) !== String(it.guid)) {
                var d = Math.hypot(p.x - gx, p.z - gz);
                var msg = d < 150 ? tr().navTo + it.name : tr().navVia.replace("{p}", p.name).replace("{d}", fmtDist(d)).replace("{n}", it.name);
                navigatePoi(st, p.guid, d < 150 ? it.name : p.name, function () { showToast(st, tr().noNav, 3500, null); }, msg);
            } else showToast(st, tr().noNav, 3500, null);
        };
        if (it.guid !== null && it.guid !== undefined) {
            if (map) map.pin = null;
            navigatePoi(st, it.guid, it.name, fallback);
        } else fallback();
    }

    function clearNavigation(st) {
        var nav = window.ModelUIFreeRoamState && window.ModelUIFreeRoamState.navigation;
        if (nav) st.cleared = { key: String(nav.destination_name), svg: (nav.svg_content || "").length };
        st.guideBox.style.display = "none";
        H.request("FreeRoamRequestClearNavigation", { request: true }, function (r) {
            log("clear navigation: " + (r ? r.response : "no response"));
        });
        st.navTarget = null;
        if (st.map) st.map.pin = null;
        showToast(st, tr().navOff, 2000, null);
    }

    // ------------------------------------------------------------------ search
    function searchItems(st) {
        var items = [], gl = gamePoisAndLabels(), names = {}, off = st.off, i;
        for (i = 0; i < gl.labels.length; i++) {
            var l = gl.labels[i];
            names[l.name.toLowerCase()] = 1;
            items.push({ name: l.name, kind: "town", x: l.x, z: l.z, guid: l.guid });
        }
        for (i = 0; i < gl.pois.length; i++) {
            var p = gl.pois[i];
            items.push({ name: p.name, kind: "poi", poiKind: window.EifelNavMiniMap.poiKind(p.type, p.name),
                         color: window.EifelNavMiniMap.poiColor(p.type, p.name), x: p.x, z: p.z, guid: p.guid });
        }
        var o = others().list;
        for (i = 0; i < o.length; i++) if (o[i].name) items.push({ name: o[i].name, kind: "player", x: o[i].x, z: o[i].z, guid: o[i].guid, key: o[i].key, sub: o[i].car });
        var d = window.EIFELNAV_DATA;
        for (i = 0; i < d.places.length; i++) {
            var pl = d.places[i];
            if (names[pl.n.toLowerCase()]) continue;
            items.push({ name: pl.n, kind: "place", x: pl.x - off.x, z: pl.z - off.z });
        }
        for (i = 0; i < d.pois.length; i++) items.push({ name: d.pois[i].n, kind: "osm", x: d.pois[i].x - off.x, z: d.pois[i].z - off.z });
        return items;
    }

    function renderResults(st) {
        var res = window.EifelNavSearch.search(st.searchItems || [], st.input.value, st.x, st.z, 7);
        st.results = res;
        if (st.sel >= res.length) st.sel = res.length - 1;
        if (st.sel < 0 && res.length) st.sel = 0;
        var styles = window.EifelNavMiniMap.POI_STYLE, html = "";
        for (var i = 0; i < res.length; i++) {
            var it = res[i], color = it.kind === "player" ? "#ffffff" : it.kind === "town" || it.kind === "place" ? "#e31710" :
                it.kind === "osm" ? "#6a6f7a" : (it.color || styles[it.poiKind] || styles.generic);
            html += '<div class="enav-res' + (i === st.sel ? " sel" : "") + '" data-i="' + i + '">' +
                '<span class="enav-dot' + (it.kind === "player" ? " enav-dot-player" : "") + '" style="background:' + color + '"></span>' +
                '<span class="enav-res-name"></span><span class="enav-res-dist">' + fmtDist(it.dist || 0) + '</span></div>';
        }
        st.list.innerHTML = html;
        var rows = st.list.querySelectorAll(".enav-res");
        for (var r = 0; r < rows.length; r++) {
            rows[r].querySelector(".enav-res-name").textContent = res[r].name + (res[r].sub ? " · " + res[r].sub : "");
            rows[r].addEventListener("mousedown", function (e) { e.stopPropagation(); e.preventDefault(); });
            rows[r].addEventListener("click", function (e) {
                e.stopPropagation();
                choose(st, st.results[Number(this.getAttribute("data-i"))]);
            });
        }
    }

    function openSearch(st) {
        st.sheetMode = "search";
        st.sheetTitle.textContent = tr().search;
        st.sheetBody.innerHTML = "";
        st.sheetBody.appendChild(st.searchBox);
        st.sheet.style.display = "flex";
        st.searchItems = searchItems(st);
        st.input.value = "";
        st.input.setAttribute("placeholder", tr().search);
        st.sel = 0;
        renderResults(st);
        setTimeout(function () { try { st.input.focus(); } catch (e) { /* ignore */ } }, 30);
    }

    function closeSheet(st) {
        st.sheet.style.display = "none";
        st.sheetMode = "";
        try { st.input.blur(); } catch (e) { /* ignore */ }
        H.keyboardCapture(false);
    }

    // ------------------------------------------------------------------ settings panel
    function openSettings(st) {
        st.sheetMode = "settings";
        st.sheetTitle.textContent = tr().settings;
        st.sheet.style.display = "flex";
        renderSettings(st);
    }

    function renderSettings(st) {
        var body = st.sheetBody;
        body.innerHTML = "";
        SPECS.forEach(function (s) {
            var row = document.createElement("div");
            if (s.type === "section") { row.className = "enav-sec"; row.textContent = s.label; body.appendChild(row); return; }
            if (s.type === "info") { row.className = "enav-info"; row.textContent = s.label; body.appendChild(row); return; }
            row.className = "enav-row";
            var label = document.createElement("span");
            label.className = "enav-row-label";
            label.textContent = s.label;
            row.appendChild(label);
            var ctl = document.createElement("span");
            ctl.className = "enav-ctl";
            row.appendChild(ctl);
            var btn = function (text, active, fn) {
                var b = document.createElement("span");
                b.className = "enav-seg" + (active ? " on" : "");
                b.textContent = text;
                b.addEventListener("click", function (e) { e.stopPropagation(); fn(); renderSettings(st); });
                ctl.appendChild(b);
            };
            if (s.type === "toggle") {
                var sw = document.createElement("span");
                sw.className = "enav-switch" + (opts[s.key] ? " on" : "");
                sw.appendChild(document.createElement("i"));
                row.addEventListener("click", function (e) { e.stopPropagation(); setOpt(s.key, !opts[s.key]); renderSettings(st); });
                ctl.appendChild(sw);
            } else if (s.type === "choice") {
                s.options.forEach(function (o) { btn(s.labels[o] || o, opts[s.key] === o, function () { setOpt(s.key, o); }); });
            } else if (s.type === "range") {
                var clamp = function (v) { return Math.round(Math.max(s.min, Math.min(s.max, v)) * 100) / 100; };
                btn("−", false, function () { setOpt(s.key, clamp(opts[s.key] - s.step)); });
                var v = document.createElement("span");
                v.className = "enav-val";
                v.textContent = Math.round(opts[s.key] * 100) + "%";
                ctl.appendChild(v);
                btn("+", false, function () { setOpt(s.key, clamp(opts[s.key] + s.step)); });
            } else if (s.type === "action") {
                btn(s.button, false, function () { if (s.key === "resetAlign") { calib.reset(); st.off.x = 0; st.off.z = 0; } });
            }
            body.appendChild(row);
        });
    }

    // ------------------------------------------------------------------ UI
    function create(root) {
        root.classList.add("enav");
        root.innerHTML =
            '<div class="enav-map">' +
            '<div class="enav-top">' +
            '<div class="enav-banner"><div class="enav-row1"><span class="enav-pin"></span><span class="enav-town"></span>' +
            '<span class="enav-street"></span></div><div class="enav-poi"></div></div>' +
            '<div class="enav-guide" data-nodrag="1"><canvas class="enav-gicon" width="64" height="64"></canvas>' +
            '<div class="enav-gtext"><div class="enav-gdist"></div><div class="enav-ginstr"></div><div class="enav-gdest"></div></div>' +
            '<span class="enav-x"></span></div>' +
            '<div class="enav-toast" data-nodrag="1"><div class="enav-toast-text"></div>' +
            '<div class="enav-toast-row"><span class="enav-toast-btn"></span></div><span class="enav-x enav-toast-x"></span></div>' +
            '</div>' +
            '<div class="enav-disc" data-nodrag="1"><canvas class="enav-canvas"></canvas></div>' +
            '<canvas class="enav-ring" data-nodrag="1"></canvas>' +
            '<div class="enav-compass" data-nodrag="1"><span class="enav-needle"></span><span class="enav-dir">N</span></div>' +
            '<div class="enav-sheet" data-nodrag="1"><div class="enav-sheet-head"><span class="enav-sheet-title"></span>' +
            '<span class="enav-sheet-x"></span></div><div class="enav-sheet-body"></div></div>' +
            '<div class="enav-credit">© OpenStreetMap</div>' +
            '</div>';
        var q = function (s) { return root.querySelector(s); };
        var st = {
            root: root, lastBanner: 0, banner: q(".enav-banner"),
            town: q(".enav-town"), street: q(".enav-street"), poi: q(".enav-poi"),
            guideBox: q(".enav-guide"), gicon: q(".enav-gicon"), gdist: q(".enav-gdist"), ginstr: q(".enav-ginstr"), gdest: q(".enav-gdest"),
            toast: q(".enav-toast"), toastText: q(".enav-toast-text"), toastBtn: q(".enav-toast-btn"),
            mapBox: q(".enav-map"), canvas: q(".enav-canvas"), dir: q(".enav-dir"), needle: q(".enav-needle"),
            sheet: q(".enav-sheet"), sheetTitle: q(".enav-sheet-title"), sheetBody: q(".enav-sheet-body"),
            prev: null, heading: 0, map: null, toastUntil: 0, pending: null, x: 0, z: 0,
            off: { x: 0, z: 0 }, navKey: "", navSince: 0, routeKey: "", routes: null, navTarget: null, iconKey: ""
        };

        // search box (moved into the sheet when searching)
        st.searchBox = document.createElement("div");
        st.searchBox.className = "enav-search";
        st.searchBox.innerHTML = '<input class="enav-input" type="text" /><div class="enav-results"></div>';
        st.input = st.searchBox.querySelector(".enav-input");
        st.list = st.searchBox.querySelector(".enav-results");
        st.input.addEventListener("focus", function () { H.keyboardCapture(true); });
        st.input.addEventListener("blur", function () { H.keyboardCapture(false); });
        var lastQuery = null;
        var onType = function () { if (st.input.value !== lastQuery) { lastQuery = st.input.value; st.sel = 0; renderResults(st); } };
        st.input.addEventListener("input", onType);
        st.input.addEventListener("keyup", function (e) { e.stopPropagation(); onType(); });
        st.input.addEventListener("keydown", function (e) {
            e.stopPropagation();
            var k = e.keyCode;
            if (k === 27) closeSheet(st);
            else if (k === 13) { if (st.results && st.results[st.sel]) choose(st, st.results[st.sel]); }
            else if (k === 40 || k === 38) {
                st.sel = Math.max(0, Math.min((st.results || []).length - 1, st.sel + (k === 40 ? 1 : -1)));
                renderResults(st);
                e.preventDefault();
            }
        });

        function stop(e) { e.stopPropagation(); }
        st.sheet.addEventListener("mousedown", stop);
        q(".enav-sheet-x").addEventListener("click", function (e) { e.stopPropagation(); closeSheet(st); });

        var compass = q(".enav-compass");
        compass.addEventListener("mousedown", stop);
        compass.addEventListener("click", function (e) { e.stopPropagation(); action(st, "north"); });

        // the arc band and the map share one canvas for input: band -> buttons, inside the disc -> map
        st.ring = q(".enav-ring");
        st.ringHover = -1;
        st.ring.addEventListener("mousedown", stop);
        st.ring.addEventListener("mousemove", function (e) {
            var h = ringHit(st, e);
            if (h.button !== st.ringHover) { st.ringHover = h.button; drawRing(st); }
        });
        st.ring.addEventListener("mouseleave", function () { if (st.ringHover !== -1) { st.ringHover = -1; drawRing(st); } });
        st.ring.addEventListener("click", function (e) {
            e.stopPropagation();
            var h = ringHit(st, e);
            if (h.button >= 0) action(st, RING_ITEMS[h.button]);
            else if (h.map) mapClick(st, h.mx, h.my);
        });

        // banner click (not drag) -> share my position
        var down = null;
        st.banner.addEventListener("mousedown", function (e) { down = { x: e.clientX, y: e.clientY }; });
        st.banner.addEventListener("click", function (e) {
            if (down && Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y) > 4) return;
            share(st, st.x + st.off.x, st.z + st.off.z, st.x, st.z, false);
        });

        st.guideBox.addEventListener("mousedown", stop);
        q(".enav-guide .enav-x").addEventListener("click", function (e) { e.stopPropagation(); clearNavigation(st); });

        // toast button -> send the pending text to the game chat
        st.toast.addEventListener("mousedown", stop);
        q(".enav-toast-x").addEventListener("click", function (e) {
            e.stopPropagation();
            st.toastUntil = 0; st.pending = null; st.toast.style.display = "none";
        });
        st.toastBtn.addEventListener("click", function (e) {
            e.stopPropagation();
            if (!st.pending) return;
            var text = st.pending;
            H.request("GameModeRequestSendChatMessage", { message: text, type: "UINormal" }, function (r) {
                log("chat send: " + (r ? r.response : "no response") + " – " + text);
            });
            st.pending = null;
            showToast(st, tr().sent, 2000, null);
        });

        st.frame = function (now) { tick(st, now); };
        return st;
    }

    function action(st, act) {
        if (act === "settings") { if (st.sheetMode === "settings") closeSheet(st); else openSettings(st); return; }
        if (act === "search") { if (st.sheetMode === "search") closeSheet(st); else openSearch(st); return; }
        if (!st.map) return;
        if (act === "in") st.map.zoomBy(-1);
        else if (act === "out") st.map.zoomBy(1);
        else setOpt("headingUp", !opts.headingUp);
    }

    // map click (px, py in map-canvas pixels) -> drop/remove a pin and offer to share it
    function mapClick(st, px, py) {
        var m = st.map;
        if (!m) return;
        if (m.pin) {
            var sp = m.worldToScreen(m.pin.x, m.pin.z);
            if (sp && Math.abs(sp[0] - px) < 12 && Math.abs(sp[1] - 8 - py) < 16) {
                m.pin = null;
                showToast(st, tr().pinOff, 2000, null);
                return;
            }
        }
        var w = m.screenToWorld(px, py);
        if (!w) return;
        m.pin = { x: w.x, z: w.z, until: Infinity };
        var roff = st.roff || st.off, gx = w.x - roff.x, gz = w.z - roff.z;   // map frame -> game coords
        share(st, gx + st.off.x, gz + st.off.z, gx, gz, true);
    }

    // ------------------------------------------------------------------ arc band with the map controls
    var RING_ITEMS = ["settings", "out", "north", "in", "search"];
    var RING_SPAN = 58 * Math.PI / 180;          // half of the band's angle, measured from the bottom

    function ringGeom(st) {
        var w = st.ring.clientWidth, h = st.ring.clientHeight, R = st.mapBox.clientWidth / 2;
        var th = Math.max(16, R * 0.2);
        return { w: w, h: h, cx: w / 2, cy: h / 2, R: R, th: th, rm: R + th * 0.12, seg: 2 * RING_SPAN / RING_ITEMS.length };
    }

    function ringHit(st, e) {
        var rect = st.ring.getBoundingClientRect(), g = ringGeom(st);
        var px = e.clientX - rect.left, py = e.clientY - rect.top, dx = px - g.cx, dy = py - g.cy, r = Math.hypot(dx, dy);
        if (!opts.showMap) {
            // map hidden: only the small settings button at the top is active
            var sb = settingsButtonPos(g);
            return { button: Math.hypot(px - sb.x, py - sb.y) <= sb.r + 2 ? 0 : -1 };
        }
        if (Math.abs(r - g.rm) <= g.th / 2 + 2) {
            var a = Math.atan2(dx, dy);           // 0 = straight down, positive to the right
            if (Math.abs(a) <= RING_SPAN + 0.05) {
                return { button: Math.max(0, Math.min(RING_ITEMS.length - 1, Math.floor((a + RING_SPAN) / g.seg))) };
            }
        }
        if (r < g.R) return { button: -1, map: true, mx: px - (g.cx - g.R), my: py - (g.cy - g.R) };
        return { button: -1 };
    }

    function settingsButtonPos(g) {
        var r = g.th * 0.6;
        return { x: g.cx, y: g.cy - g.R + r + 2, r: r };
    }

    function ringIcon(ctx, kind, x, y, s) {
        ctx.strokeStyle = "#fff";
        ctx.fillStyle = "#fff";
        ctx.lineWidth = Math.max(1.6, s * 0.16);
        ctx.lineCap = "round";
        ctx.beginPath();
        if (kind === "settings") {
            for (var i = -1; i <= 1; i++) { ctx.moveTo(x - s * 0.5, y + i * s * 0.32); ctx.lineTo(x + s * 0.5, y + i * s * 0.32); }
        } else if (kind === "out") {
            ctx.moveTo(x - s * 0.42, y); ctx.lineTo(x + s * 0.42, y);
        } else if (kind === "in") {
            ctx.moveTo(x - s * 0.42, y); ctx.lineTo(x + s * 0.42, y); ctx.moveTo(x, y - s * 0.42); ctx.lineTo(x, y + s * 0.42);
        } else if (kind === "search") {
            ctx.arc(x - s * 0.1, y - s * 0.1, s * 0.3, 0, Math.PI * 2);
            ctx.moveTo(x + s * 0.12, y + s * 0.12); ctx.lineTo(x + s * 0.45, y + s * 0.45);
        } else {
            ctx.arc(x, y, s * 0.36, 0, Math.PI * 2);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(x, y, s * 0.1, 0, Math.PI * 2);
            ctx.fill();
            return;
        }
        ctx.stroke();
    }

    function drawRing(st) {
        var c = st.ring, g = ringGeom(st);
        if (!g.w) return;
        var dpr = window.devicePixelRatio || 1, pw = Math.round(g.w * dpr), ph = Math.round(g.h * dpr);
        if (c.width !== pw || c.height !== ph) { c.width = pw; c.height = ph; }
        var ctx = c.getContext("2d");
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, g.w, g.h);
        if (!opts.showMap) {
            // without the map, keep a way back to the settings: a round button just below the banner
            var sb = settingsButtonPos(g);
            ctx.fillStyle = st.ringHover === 0 ? "rgba(70, 75, 86, 0.95)" : "rgba(10, 12, 16, 0.94)";
            ctx.beginPath();
            ctx.arc(sb.x, sb.y, sb.r, 0, Math.PI * 2);
            ctx.fill();
            ringIcon(ctx, "settings", sb.x, sb.y, sb.r * 0.9);
            return;
        }
        var base = Math.PI / 2, n = RING_ITEMS.length;
        // canvas angle of the band position a (0 = bottom, positive = right)
        var ang = function (a) { return base - a; };
        ctx.lineWidth = g.th;
        ctx.lineCap = "round";
        ctx.strokeStyle = "rgba(10, 12, 16, 0.94)";
        ctx.beginPath();
        ctx.arc(g.cx, g.cy, g.rm, ang(RING_SPAN), ang(-RING_SPAN));
        ctx.stroke();
        ctx.lineCap = "butt";
        for (var i = 0; i < n; i++) {
            var a0 = -RING_SPAN + i * g.seg, a1 = a0 + g.seg, main = RING_ITEMS[i] === "north";
            if (main || i === st.ringHover) {
                ctx.strokeStyle = main ? (i === st.ringHover ? "#ff3a2f" : "#e31710") : "rgba(70, 75, 86, 0.95)";
                ctx.beginPath();
                ctx.arc(g.cx, g.cy, g.rm, ang(a1), ang(a0));
                ctx.stroke();
            }
        }
        // separators
        ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
        ctx.lineWidth = 1;
        for (var s = 1; s < n; s++) {
            var sa = -RING_SPAN + s * g.seg;
            if (RING_ITEMS[s] === "north" || RING_ITEMS[s - 1] === "north") continue;
            ctx.beginPath();
            ctx.moveTo(g.cx + Math.sin(sa) * (g.rm - g.th * 0.32), g.cy + Math.cos(sa) * (g.rm - g.th * 0.32));
            ctx.lineTo(g.cx + Math.sin(sa) * (g.rm + g.th * 0.32), g.cy + Math.cos(sa) * (g.rm + g.th * 0.32));
            ctx.stroke();
        }
        for (var k = 0; k < n; k++) {
            var am = -RING_SPAN + (k + 0.5) * g.seg;
            ringIcon(ctx, RING_ITEMS[k], g.cx + Math.sin(am) * g.rm, g.cy + Math.cos(am) * g.rm, g.th * 0.55);
        }
    }

    function share(st, x, z, gx, gz, meetingPoint) {
        if (!getLocator() || !st.sample) return;   // position not known yet
        var text = shareText(describe(x, z, gx, gz), meetingPoint);
        showToast(st, text, 9000, text);
        log("share: " + text);
    }

    function showToast(st, text, ms, pending) {
        st.toastText.textContent = text;
        st.pending = pending;
        setText(st.toastBtn, pending ? tr().send : "");
        st.toast.querySelector(".enav-toast-row").style.display = pending ? "flex" : "none";
        st.toast.style.display = "flex";
        st.toastUntil = Date.now() + ms;
    }

    function updateHeading(st, x, z) {
        if (st.prev) {
            var dx = x - st.prev.x, dz = z - st.prev.z, d = Math.sqrt(dx * dx + dz * dz);
            if (d > 1.5) {
                var h = Math.atan2(dx, -dz), diff = h - st.heading;
                while (diff > Math.PI) diff -= 2 * Math.PI;
                while (diff < -Math.PI) diff += 2 * Math.PI;
                st.heading += diff * Math.min(1, d / 6);
                st.prev = { x: x, z: z };
            }
        } else st.prev = { x: x, z: z };
    }

    function recordTracks(st, myX, myZ) {
        var list = others().list;
        var prev = st.trkPrev || (st.trkPrev = {}), pts = [];
        var add = function (key, x, z) {
            var p = prev[key];
            if (p && Math.abs(p[0] - x) + Math.abs(p[1] - z) < 5) return;
            prev[key] = [x, z];
            pts.push(Math.round(x * 2) / 2 + "," + Math.round(z * 2) / 2);
        };
        add("__me", myX, myZ);
        for (var i = 0; i < list.length; i++) add(list[i].key, list[i].x, list[i].z);
        for (var j = 0; j < pts.length; j += 40) log("trk " + pts.slice(j, j + 40).join(";"));
    }

    function applyLayout(st) {
        var rem = 15 * (opts.mapSize || 1), size = rem.toFixed(2) + "rem";
        if (st.mapBox.style.width !== size) {
            st.mapBox.style.width = size; st.mapBox.style.height = size;
            st.root.style.width = size; st.root.style.height = size;
            // the band canvas is the map plus a margin on every side
            var m = 0.08 * rem;
            st.ring.style.left = st.ring.style.top = (-m).toFixed(2) + "rem";
            st.ring.style.width = st.ring.style.height = (rem + 2 * m).toFixed(2) + "rem";
        }
        var disc = opts.showMap ? "" : "none";
        var ringKey = st.ring.clientWidth + ":" + st.ringHover + ":" + opts.showMap;
        if (ringKey !== st.ringKey) { st.ringKey = ringKey; drawRing(st); }
        st.canvas.parentNode.style.display = disc;
        st.root.querySelector(".enav-compass").style.display = disc;
        st.root.querySelector(".enav-credit").style.display = disc;
        st.root.style.opacity = String(opts.opacity || 1);
    }

    function shift(list, off) {
        var out = [];
        for (var i = 0; i < list.length; i++) {
            var o = list[i], c = {};
            for (var k in o) c[k] = o[k];
            c.x = o.x + off.x; c.z = o.z + off.z;
            out.push(c);
        }
        return out;
    }

    function updateGuide(st, now, nav, navOn, gpl) {
        var show = false;
        if (navOn) {
            var key = String(nav.destination_name);
            if (key !== st.navKey) { st.navKey = key; st.navSince = now; }
            var g = st.routes && guide && guide.route ? guide.update(st.x + st.off.x, st.z + st.off.z) : null;
            var dest = navName(st, nav, gpl.pois), remaining = g ? g.remaining : nav.distance || 0;
            var m = g && opts.guide ? g.next : null, dist = m ? g.dist : remaining;
            var fresh = now - st.navSince < GUIDE_FRESH_MS;
            show = fresh || (m && dist < GUIDE_NEAR) || remaining < 400;
            if (remaining < 25) show = false;   // arrived
            if (show) {
                if (!m) m = { type: "arrive", angle: 0, road: "" };
                var iconKey = m.type + m.exit + m.dir + Math.round((m.angle || 0) * 10);
                if (iconKey !== st.iconKey) { st.iconKey = iconKey; window.EifelNavGuide.drawIcon(st.gicon, m); }
                setText(st.gdist, fmtDist(Math.max(0, dist)));
                setText(st.ginstr, m.type === "arrive" ? dest : instruction(m));
                setText(st.gdest, (m.type === "arrive" ? "" : dest + "  ·  ") + fmtDist(remaining));
            }
        } else { st.navKey = ""; st.navTarget = st.navTarget && now - st.navTarget.t < 5000 ? st.navTarget : null; }
        st.guideBox.style.display = show ? "flex" : "none";
    }

    function tick(st, now) {
        var car = window.ModelCurrentCar, loc = getLocator();
        var x = car && car.coord_x, z = car && car.coord_y;
        var fr = window.ModelUIFreeRoamState;
        var active = !!fr && isFinite(x) && (x !== 0 || z !== 0) && !!loc;
        st.root.style.visibility = active ? "visible" : "hidden";
        if (!active) return;
        st.x = x; st.z = z;
        if (st.toastUntil && now > st.toastUntil) { st.toastUntil = 0; st.pending = null; st.toast.style.display = "none"; }

        if (!st.sample || st.sample.x !== x || st.sample.z !== z) {
            if (st.sample) {
                var sdt = now - st.sample.t;
                if (sdt > 0 && sdt < 500) {
                    st.vx = ((x - st.sample.x) / sdt) * 0.6 + (st.vx || 0) * 0.4;
                    st.vz = ((z - st.sample.z) / sdt) * 0.6 + (st.vz || 0) * 0.4;
                } else { st.vx = 0; st.vz = 0; }
            }
            st.sample = { x: x, z: z, t: now };
        }

        if (opts.collect && now - (st.lastTrk || 0) >= 2000) { st.lastTrk = now; recordTracks(st, x, z); }

        var o = others();
        if (o.mine && isFinite(o.mine.angle) && (o.mine.angle !== 0 || car.display_speed_kmh > 1)) {
            var hd = o.mine.angle * Math.PI / 180 - st.heading;
            while (hd > Math.PI) hd -= 2 * Math.PI;
            while (hd < -Math.PI) hd += 2 * Math.PI;
            st.heading += hd * 0.35;
        } else updateHeading(st, x, z);

        if (opts.autoAlign) {
            alignSample(loc, x, z, st.heading, car.display_speed_kmh || 0, st.off);
            var target = calib.offset(x, z);
            st.off.x += (target.x - st.off.x) * 0.03;
            st.off.z += (target.z - st.off.z) * 0.03;
            calib.save(now);
            if (now - (st.lastAlignLog || 0) > 60000) {
                st.lastAlignLog = now;
                var cs = calib.stats();
                log("align: offset here " + st.off.x.toFixed(1) + "," + st.off.z.toFixed(1) + " m, cells " + cs.cells + ", samples " + cs.samples);
            }
        } else { st.off.x = 0; st.off.z = 0; }

        var gpl = gamePoisAndLabels(), off = st.off;
        // render frame: the game's own tiles are in true game coordinates (no OSM correction);
        // the OSM map is drawn in the OSM frame (game + off)
        var roff = st.roff = st.map && st.map.lastSource === "game" ? { x: 0, z: 0 } : off;
        var nav = fr.navigation;
        var navOn = !!(nav && nav.state && nav.state !== "Idle" && nav.destination_name && nav.svg_content);
        // after "clear" the game may keep the old destination: ignore it until the route changes again
        if (navOn && st.cleared) {
            if (st.cleared.key === String(nav.destination_name) && st.cleared.svg === nav.svg_content.length) navOn = false;
            else st.cleared = null;
        }

        // route from the game's SVG (game coords) -> map frame, and manoeuvres
        if (navOn && nav.svg_content) {
            var rk = nav.svg_content.length + ":" + nav.svg_content.substring(0, 160);
            if (rk !== st.routeKey) {
                st.routeKey = rk;
                var t0 = Date.now();
                try {
                    var lines = parseRouteSvg(nav.svg_content);
                    st.routesGame = lines;
                    // learn the alignment from each new destination's route (once: the game recomputes it often)
                    if (opts.autoAlign && st.alignedDest !== String(nav.destination_name)) {
                        st.alignedDest = String(nav.destination_name);
                        log("align: " + alignRoute(loc, lines, off) + " observations from the route");
                    }
                    st.routes = lines.map(function (l) {
                        var r = new Array(l.length);
                        for (var i = 0; i < l.length; i += 2) { r[i] = l[i] + off.x; r[i + 1] = l[i + 1] + off.z; }
                        return r;
                    });
                    // where the destination is: the far end of the previous route to the same place,
                    // else the destination POI itself
                    var dkey = String(nav.destination_name);
                    if (st.routeDestKey !== dkey) { st.routeDestKey = dkey; st.routeEnd = null; }
                    var hint = st.routeEnd;
                    if (!hint) {
                        var dp = findDestPoi(st, nav, gpl);
                        if (dp) hint = { x: dp.x + off.x, z: dp.z + off.z };
                    }
                    guide.setRoute(st.routes, x + off.x, z + off.z, hint);
                    if (guide.route) {
                        var rp = guide.route.p;
                        st.routeEnd = { x: rp[rp.length - 2], z: rp[rp.length - 1] };
                    }
                    if (!st.navKeysLogged) {
                        st.navKeysLogged = true;
                        log("navigation model: " + Object.keys(nav).filter(function (k) { return k !== "svg_content"; })
                            .map(function (k) { return k + "=" + (typeof nav[k] === "object" ? "{..}" : String(nav[k]).substring(0, 40)); }).join(", "));
                    }
                    var ms = guide.maneuvers || [];
                    log("route: " + lines.length + " polylines, " + (guide.route ? Math.round(guide.route.len) : 0) + " m, " +
                        (guide.reversed ? "reversed, " : "") + (hint ? "dest known, " : "") +
                        ms.length + " manoeuvres (" + ms.slice(0, 12).map(function (m) {
                            return m.type + (m.dir ? "-" + m.dir : "") + (m.exit ? "#" + m.exit : "") + "@" + Math.round(m.s);
                        }).join(", ") + "), " + (Date.now() - t0) + " ms");
                } catch (e) { st.routes = null; log("route error " + (e && e.stack || e)); }
            }
        } else if (!navOn) { st.routes = null; st.routesGame = null; st.routeKey = ""; if (guide) guide.route = null; }

        // a pin following a driver
        if (st.map && st.map.pin && st.map.pin.follow) {
            for (var oi = 0; oi < o.list.length; oi++) if (o.list[oi].key === st.map.pin.follow) {
                st.map.pin.x = o.list[oi].x + roff.x; st.map.pin.z = o.list[oi].z + roff.z;
            }
        }

        applyLayout(st);
        if (opts.showMap) {
            if (!st.map) {
                st.map = new window.EifelNavMiniMap(st.canvas, window.EIFELNAV_DATA, loc);
                st.map.zoom = store.get("zoom", 2);
            }
            var m = st.map;
            m.headingUp = !!opts.headingUp;
            m.opt.style = opts.style; m.opt.autoZoom = opts.autoZoom; m.opt.buildings = !!opts.buildings;
            m.opt.labels = !!opts.labels; m.opt.pois = !!opts.pois; m.opt.others = !!opts.others;
            m.opt.source = opts.source; m.opt.terrain = !!opts.terrain;
            m.heading = st.heading;
            var ex = Math.min(150, now - st.sample.t), routes = null;
            if (opts.route && st.routesGame) {
                routes = roff.x || roff.z ? st.routes : st.routesGame;
            }
            m.render({
                x: x + (st.vx || 0) * ex + roff.x, z: z + (st.vz || 0) * ex + roff.z,
                speedKmh: car.display_speed_kmh, others: shift(o.list, roff), pois: shift(gpl.pois, roff),
                labels: shift(gpl.labels, roff), routes: routes
            });
            if (m.lastSource !== st.loggedSource) {
                st.loggedSource = m.lastSource;
                log("map source: " + m.lastSource + " (tiles loaded " + m.tiles.loaded + ", failed " + m.tiles.failed + ")");
            }
            st.needle.style.transform = "rotate(" + (m.headingUp ? -st.heading * 180 / Math.PI : 0) + "deg)";
            setText(st.dir, m.headingUp ? window.EifelNavMiniMap.compassLabel(st.heading) : "N");
            if (st.savedZoom !== m.zoom) { st.savedZoom = m.zoom; store.set("zoom", m.zoom); }
        }

        if (now - st.lastBanner < BANNER_MS) return;
        st.lastBanner = now;
        var d = describe(x + off.x, z + off.z, x, z);
        setText(st.town, d.town);
        setText(st.street, opts.showStreet ? d.street : "");
        setText(st.poi, opts.showPoi && d.poi ? d.poi.name + "  ·  " + fmtDist(d.poi.dist) : "");
        updateGuide(st, now, nav, navOn, gpl);
    }

    // The POI model may not carry guids: ask the game for its POI list once (read-only).
    function loadPoiGuids() {
        H.request("FreeRoamRequestPoiList", {}, function (r) {
            var list = r && (r.poi || r.pois);
            if (!list || !list.length) { log("poi list: " + (r ? "response " + r.response : "no response")); return; }
            for (var i = 0; i < list.length; i++) if (list[i] && list[i].name && list[i].guid) guidByName[list[i].name] = list[i].guid;
            log("poi list: " + list.length + " entries, keys: " + Object.keys(list[0]).slice(0, 20).join(","));
        }, 6000);
    }

    // Research (read-only): can the tiles shown by the game's own minimap be reused? They carry the
    // texture URL and the world rectangle they cover; if they can be drawn into a canvas, EifelNav can show
    // the game's own map, perfectly aligned. Results go to the log.
    function probeGameTiles() {
        var mm = document.querySelector("ks-hud-minimap");
        var tiles = document.querySelectorAll("ks-hud-minimap .tile");
        log("tiles probe: game minimap " + (mm ? "present " + mm.clientWidth + "x" + mm.clientHeight +
            (mm.classList ? " class='" + mm.className + "'" : "") : "absent") + ", tiles " + tiles.length);
        for (var i = 0; i < Math.min(3, tiles.length); i++) {
            var t = tiles[i];
            log("tiles probe: #" + i + " bg=" + (t.style.backgroundImage || "").substring(0, 160) + " path=" + t.texture_path +
                " min=" + JSON.stringify(t.chartMin) + " max=" + JSON.stringify(t.chartMax) +
                " size=" + t.clientWidth + "x" + t.clientHeight);
        }
        if (!tiles.length) return;
        var url = (tiles[0].style.backgroundImage || "").replace(/^url\(["']?/, "").replace(/["']?\)$/, "");
        var img = new Image();
        img.onload = function () {
            var msg = "tiles probe: image loaded " + img.width + "x" + img.height;
            try {
                var c = document.createElement("canvas");
                c.width = 32; c.height = 32;
                var ctx = c.getContext("2d");
                ctx.drawImage(img, 0, 0, 32, 32);
                var px = ctx.getImageData(16, 16, 1, 1).data;
                msg += ", drawImage ok, pixel " + px[0] + "," + px[1] + "," + px[2] + "," + px[3];
            } catch (e) { msg += ", drawImage/getImageData failed: " + e; }
            log(msg);
        };
        img.onerror = function () { log("tiles probe: image failed to load: " + url); };
        img.src = url;
    }

    var mode = H.start(function (root) {
        var st = create(root);
        log("attached " + VERSION);
        setTimeout(loadPoiGuids, 6000);
        setTimeout(probeGameTiles, 15000);
        setTimeout(probeGameTiles, 90000);
        return st;
    }, function (st) { if (st) closeSheet(st); });
    log("EifelNav " + VERSION + " loading (" + mode + ")");
})();
