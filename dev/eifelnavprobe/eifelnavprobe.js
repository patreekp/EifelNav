// EifelNav Probe: dumps the structure of the game's UI data models (window.Model*) to the game log,
// to discover which fields carry car world position, heading, other drivers, free-roam/route data.
(function () {
    "use strict";
    var P = "[EifelNav Probe] ";
    var INTERESTING = /pos|coord|world|loc|heading|yaw|rot|lat|lon|route|nav|poi|dest|waypoint|map|town|street|road|name|id$|x$|y$|z$/i;

    function log(s) {
        // keep lines short: the game log may truncate long lines
        for (var i = 0; i < s.length; i += 280) console.log(P + s.substring(i, i + 280));
    }

    function fmt(v) {
        if (typeof v === "number") return Math.abs(v) >= 1000 || v % 1 === 0 ? String(Math.round(v * 100) / 100) : v.toFixed(4);
        if (typeof v === "string") return JSON.stringify(v.length > 60 ? v.substring(0, 60) + "..." : v);
        return String(v);
    }

    function walk(obj, path, out, depth, seen) {
        if (out.length > 600 || depth > 6 || obj === null || obj === undefined) return;
        if (typeof obj !== "object") { out.push([path, obj]); return; }
        if (seen.indexOf(obj) >= 0) return;
        seen.push(obj);
        if (Array.isArray(obj) || (typeof obj.length === "number" && typeof obj !== "function" && !(obj instanceof Object && Object.keys(obj).some(function (k) { return isNaN(k); })))) {
            out.push([path + ".length", obj.length]);
            for (var i = 0; i < Math.min(obj.length, 2); i++) walk(obj[i], path + "[" + i + "]", out, depth + 1, seen);
            return;
        }
        var keys;
        try { keys = Object.keys(obj); } catch (e) { return; }
        for (var k = 0; k < keys.length; k++) {
            var v;
            try { v = obj[keys[k]]; } catch (e) { continue; }
            if (typeof v === "function") continue;
            walk(v, path + "." + keys[k], out, depth + 1, seen);
        }
    }

    function modelNames() {
        var names = [];
        for (var k in window) { if (/^Model/.test(k)) names.push(k); }
        return names.sort();
    }

    function dumpAll() {
        var names = modelNames();
        log("models on window: " + names.join(", "));
        names.forEach(function (n) {
            var out = [];
            walk(window[n], n, out, 0, []);
            log("=== " + n + " (" + out.length + " leaves) ===");
            out.forEach(function (e) { log(e[0] + " = " + fmt(e[1])); });
        });
    }

    function dumpInteresting() {
        var lines = [];
        ["ModelCurrentCar", "ModelCarsOnTrack", "ModelUIFreeRoamState", "ModelUIRadarState"].forEach(function (n) {
            var out = [];
            walk(window[n], n, out, 0, []);
            out.forEach(function (e) { if (typeof e[1] === "number" && INTERESTING.test(e[0])) lines.push(e[0] + "=" + fmt(e[1])); });
        });
        log("tick " + lines.slice(0, 80).join(" | "));
    }

    var start = function () {
        log("probe 0.1.0 started on " + location.pathname);
        setTimeout(dumpAll, 3000);
        setTimeout(function () { setInterval(dumpInteresting, 5000); }, 4000);
    };
    if (window.engine && engine.whenReady) engine.whenReady.then(start); else setTimeout(start, 1000);
})();
