// EifelNav quick search: tolerant matching for German names typed on any keyboard
// ("muhle", "muehle" and "mühle" all match "Mühle"; "ss" matches "ß"; typos fall back to fuzzy matching).
(function () {
    "use strict";

    function norm(s) {
        s = String(s || "").toLowerCase();
        s = s.replace(/ä/g, "a").replace(/ö/g, "o").replace(/ü/g, "u").replace(/ß/g, "ss");
        if (s.normalize) s = s.normalize("NFD").replace(/[̀-ͯ]/g, "");
        s = s.replace(/ae/g, "a").replace(/oe/g, "o").replace(/ue/g, "u");
        return s.replace(/[^a-z0-9]+/g, " ").trim();
    }

    // characters of q appear in order in s
    function subsequence(q, s) {
        var j = 0;
        for (var i = 0; i < s.length && j < q.length; i++) if (s.charAt(i) === q.charAt(j)) j++;
        return j === q.length;
    }

    function score(q, qWords, n) {
        if (!q) return 0;
        if (n === q) return 120;
        if (n.indexOf(q) === 0) return 100;
        var words = n.split(" ");
        for (var i = 0; i < words.length; i++) if (words[i].indexOf(q) === 0) return 85;
        if (n.indexOf(q) >= 0) return 65;
        var all = true;
        for (var k = 0; k < qWords.length && all; k++) {
            var hit = false;
            for (var w = 0; w < words.length; w++) if (words[w].indexOf(qWords[k]) === 0) { hit = true; break; }
            all = hit;
        }
        if (all) return 55;
        var compact = n.replace(/ /g, "");
        if (q.length >= 3 && subsequence(q.replace(/ /g, ""), compact)) return 25;
        return 0;
    }

    var KIND_RANK = { player: 6, town: 5, place: 4, poi: 3, osm: 1 };

    // items: [{ name, kind, x, z, ... }]; returns up to max best matches (closest first on ties)
    function search(items, query, x, z, max) {
        var q = norm(query), qWords = q ? q.split(" ") : [], out = [];
        for (var i = 0; i < items.length; i++) {
            var it = items[i];
            if (!it._n) it._n = norm(it.name);
            var sc = q ? score(q, qWords, it._n) : (it.kind === "player" ? 50 : 0);
            if (!sc) continue;
            var d = Math.hypot(it.x - x, it.z - z);
            out.push({ item: it, score: sc + (KIND_RANK[it.kind] || 0) - Math.min(15, d / 2000), dist: d });
        }
        out.sort(function (a, b) { return b.score - a.score || a.dist - b.dist; });
        var seen = {}, res = [];
        for (var r = 0; r < out.length && res.length < (max || 7); r++) {
            var key = out[r].item._n + "|" + Math.round(out[r].item.x / 300) + "|" + Math.round(out[r].item.z / 300);
            if (seen[key]) continue;
            seen[key] = 1;
            out[r].item.dist = out[r].dist;
            res.push(out[r].item);
        }
        return res;
    }

    window.EifelNavSearch = { norm: norm, search: search };
})();
