// EifelNav host layer: runs inside ACE UI App Loader when it is installed, otherwise standalone
// (scripts injected into the game's hud.html by the EifelNav installer). Also wraps game commands.
(function () {
    "use strict";
    var PREFIX = "eifelnav.";

    function log(s) { console.log("[EifelNav] " + s); }

    var store = {
        get: function (k, def) {
            try {
                var v = window.localStorage.getItem(PREFIX + k);
                return v === null || v === undefined ? def : JSON.parse(v);
            } catch (e) { return def; }
        },
        set: function (k, v) {
            try { window.localStorage.setItem(PREFIX + k, JSON.stringify(v)); } catch (e) { /* storage full or unavailable */ }
        }
    };

    // ---------------------------------------------------------------- game commands
    function command(name, data) {
        data = data || {};
        data.__Type = name;
        try {
            engine.trigger("OnUICommand", name, data);
            return true;
        } catch (e) { log("command " + name + " failed: " + e); return false; }
    }

    // "FreeRoamRequestX" -> waits once for "FreeRoamResponseX"
    function request(name, data, cb, timeoutMs) {
        var ev = name.replace("Request", "Response"), done = false, h = null;
        var finish = function (r) {
            if (done) return;
            done = true;
            try { if (h && h.clear) h.clear(); } catch (e) { /* ignore */ }
            if (cb) cb(r);
        };
        try { h = engine.on(ev, finish); } catch (e) { log("engine.on " + ev + " failed: " + e); }
        setTimeout(function () { finish(null); }, timeoutMs || 4000);
        command(name, data);
    }

    // Tell the game that the keyboard belongs to the UI (as the chat does), so typing does not drive the car.
    function keyboardCapture(on) {
        var m = window.ModelMenuState;
        if (!m) return;
        try {
            if (m.is_chat_active === on) return;
            m.is_chat_active = on;
            if (!m.path) m.path = "";
            command("UIMenuState", m);
            engine.updateWholeModel(m);
            if (engine.synchronizeModels) engine.synchronizeModels();
        } catch (e) { log("keyboard capture failed: " + e); }
    }

    function mouseHover(on) {
        var m = window.ModelMenuState;
        if (!m || m.is_widget_hovering === on) return;
        try {
            m.is_widget_hovering = on;
            if (!m.path) m.path = "";
            command("UIMenuState", m);
            engine.updateWholeModel(m);
            if (engine.synchronizeModels) engine.synchronizeModels();
        } catch (e) { /* ignore */ }
    }

    // ---------------------------------------------------------------- standalone panel
    function standalone(attach, detach) {
        var started = false;
        function go() {
            if (started || !document.body) return;
            if (!document.body.classList.contains("hud")) return;
            started = true;
            var root = document.createElement("div");
            root.id = "eifelnav";
            root.className = "enav-standalone";
            document.body.appendChild(root);
            var pos = store.get("pos", null);
            if (pos) { root.style.left = pos.left + "px"; root.style.top = pos.top + "px"; }
            var st = attach(root);

            // drag anywhere except [data-nodrag]
            var drag = null;
            root.addEventListener("mousedown", function (e) {
                var t = e.target;
                while (t && t !== root) { if (t.getAttribute && t.getAttribute("data-nodrag")) return; t = t.parentNode; }
                drag = { x: e.clientX, y: e.clientY, left: root.offsetLeft, top: root.offsetTop };
            });
            document.addEventListener("mousemove", function (e) {
                if (!drag) return;
                root.style.left = (drag.left + e.clientX - drag.x) + "px";
                root.style.top = (drag.top + e.clientY - drag.y) + "px";
            });
            document.addEventListener("mouseup", function () {
                if (!drag) return;
                drag = null;
                store.set("pos", { left: root.offsetLeft, top: root.offsetTop });
            });
            root.addEventListener("mouseenter", function () { mouseHover(true); });
            root.addEventListener("mouseleave", function () { mouseHover(false); });

            var loop = function (t) {
                try { st.frame(Date.now()); } catch (e) { log("frame error: " + (e && e.stack || e)); }
                window.requestAnimationFrame(loop);
            };
            window.requestAnimationFrame(loop);
            log("standalone mode");
        }
        if (window.engine && engine.whenReady && engine.whenReady.then) engine.whenReady.then(go);
        document.addEventListener("DOMContentLoaded", go);
        setTimeout(go, 1500);
    }

    // attach(root) -> state with .frame(now); detach(state)
    function start(attach, detach) {
        var L = window.ACEUIAppLoader;
        if (L && L.app) {
            var me = L.app("eifelnav");
            me.mount(function (root) {
                var st = attach(root);
                // always wall-clock time: timeouts (notifications, cards) are set with Date.now()
                st.ui = me.panel(root, function () { st.frame(Date.now()); });
                log("loader mode");
                return st;
            }, function (st) {
                if (st && st.ui && st.ui.stop) st.ui.stop();
                if (detach) detach(st);
            });
            return "loader";
        }
        standalone(attach, detach);
        return "standalone";
    }

    window.EifelNavHost = {
        log: log, store: store, command: command, request: request, start: start,
        keyboardCapture: keyboardCapture
    };
})();
