/* Tajný odpočet – hlavní stránka.
 * Stav (spuštěno / čas odhalení / závěrečná zpráva) čte ze stav.json, který mění
 * pořadatel přes GitHub Actions. Otevřené stránky si ho samy znovu načítají.
 * Veškerý text se vkládá přes textContent, nikdy innerHTML.
 */
(function () {
  "use strict";

  var core = window.OdpocetStav;
  var app = document.getElementById("app");
  if (!core || !app) return;

  var STATE_URL = "/stav.json";
  var POLL_ACTIVE = 15000;  // před spuštěním a během odpočtu
  var POLL_ENDED = 60000;   // po odhalení stačí občas (kvůli úpravě zprávy)
  var TEASER_EVERY = 4500;

  var UNITS = ["d", "h", "m", "s"];
  var FORMS = {
    d: ["den", "dny", "dní"],
    h: ["hodina", "hodiny", "hodin"],
    m: ["minuta", "minuty", "minut"],
    s: ["sekunda", "sekundy", "sekund"]
  };
  var STATUS = { loading: "Načítám", waiting: "Čeká na spuštění", running: "Odpočet běží", ended: "Odhaleno" };
  var HEADLINE = { loading: "Něco se chystá…", waiting: "Něco se chystá…", running: "Už se to blíží…", ended: "Je to tady." };
  var TEASERS = {
    loading: ["Jste připraveni?"],
    waiting: ["Jste připraveni?", "{datum}", "Dívejte se pozorně"],
    running: ["Jste připraveni?", "Něco se chystá…", "Dívejte se pozorně"],
    ended: []
  };
  /* síla projektoru a rozsvícení sálu pro fx.js */
  var FX = { loading: [0.35, 0], waiting: [0.45, 0], running: [0.8, 0], final: [1, 0], ended: [0.55, 1] };
  var GLYPHS = "ABCDEFGHIJKLMNOPRSTUVZ0123456789/#·";
  var root = document.documentElement;
  var reduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  var state = core.cacheRead();  // poslední známý stav, nebo null
  var loaded = false;
  var loadFailed = false;
  var clockOffset = 0;
  var lastFetch = 0;
  var pollTimer = null, tickTimer = null, teaserTimer = null;
  var lastPhase = null, lastNoteKey = null, teaserIndex = 0;

  function now() { return Date.now() + clockOffset; }
  function byId(id) { return document.getElementById(id); }
  function setText(el, text) { if (el && el.textContent !== text) el.textContent = text; }

  var unitEls = {}, lblEls = {};
  UNITS.forEach(function (u) {
    unitEls[u] = app.querySelector('[data-u="' + u + '"]');
    lblEls[u] = app.querySelector('[data-l="' + u + '"]');
  });
  var clockEl = byId("clock");

  /* Zkušební režim: ?zkouska nebo ?zkouska=5 spustí jen v tomto prohlížeči odpočet
   * na 2 (nebo zadaný počet) minut. Na skutečný stav ani na ostatní návštěvníky nemá vliv. */
  var TEST = (function () {
    var m = /[?&]zkouska(?:=(\d{1,2}))?(?:&|$)/.exec(window.location.search);
    if (!m) return null;
    var min = Math.max(1, Math.min(30, parseInt(m[1] || "2", 10)));
    return new Date(Date.now() + min * 60000).toISOString();
  })();
  // při zkoušce ukáže tlačítko „Zjistit víc“ leták hned (jinak by čekal na skutečný konec)
  if (TEST && byId("more")) byId("more").setAttribute("href", "/info/?zkouska");

  function current() {
    var s = state || core.DEFAULTS;
    if (!TEST) return s;
    return { startedAt: s.startedAt || TEST, endAt: TEST, endMessage: s.endMessage, plannedStart: s.plannedStart, updatedAt: s.updatedAt };
  }

  function phase() {
    var s = current();
    if (now() >= Date.parse(s.endAt)) return "ended";   // odhalení platí i bez spojení
    if (!state && !loadFailed) return "loading";
    return s.startedAt ? "running" : "waiting";
  }

  function setDigits(u, str, animate) {
    var el = unitEls[u];
    if (!el) return;
    while (el.children.length < str.length) {
      var span = document.createElement("span");
      span.className = "d";
      el.appendChild(span);
    }
    while (el.children.length > str.length) el.removeChild(el.lastChild);
    for (var i = 0; i < str.length; i++) {
      var slot = el.children[i];
      var ch = str.charAt(i);
      if (slot.textContent !== ch) {
        slot.textContent = ch;
        if (animate) {
          slot.classList.remove("tick");
          void slot.offsetWidth;
          slot.classList.add("tick");
        }
      }
    }
  }

  function renderEnd() {
    var s = current();
    var timeEl = byId("endText");
    if (timeEl) timeEl.setAttribute("datetime", s.endAt.slice(0, 10));
    var f = core.formatEnd(s.endAt);
    if (f) {
      setText(byId("endDate"), f.date);
    }
    // datum odhalení i v patičce a na klapce (scéna = den, záběr = měsíc)
    var p = endParts();
    if (p) {
      setText(byId("footDate"), p.d + ". " + p.m + ". " + p.y);
      setText(byId("clapScene"), String(p.d));
      setText(byId("clapTake"), String(p.m));
      setText(byId("clapDate"), pad2(p.d) + " · " + pad2(p.m) + " · " + p.y);
    }
  }

  function pad2(n) { return (n < 10 ? "0" : "") + n; }

  /* Den, měsíc a rok odhalení v pražském čase, nebo null bez podpory Intl. */
  function endParts() {
    try {
      var parts = new Intl.DateTimeFormat("cs-CZ", {
        timeZone: "Europe/Prague", day: "numeric", month: "numeric", year: "numeric"
      }).formatToParts(new Date(Date.parse(current().endAt)));
      var out = {};
      parts.forEach(function (x) { if (x.type === "day" || x.type === "month" || x.type === "year") out[x.type.charAt(0)] = parseInt(x.value, 10); });
      return out.d && out.m && out.y ? out : null;
    } catch (e) { return null; }
  }

  function noteFor(ph) {
    var s = current();
    if (ph === "ended") return s.endMessage;
    if (ph !== "waiting") return "";
    return loadFailed && !loaded ? "Aktuální stav se teď nepodařilo načíst, zkouším to znovu." : "";
  }

  /* Hesla z plakátů se "dekódují" z náhodných znaků. */
  var scrambleTimer = null;
  function scrambleTo(el, text) {
    clearInterval(scrambleTimer);
    if (reduced || !text || el.textContent === text) { setText(el, text); return; }
    var from = el.textContent || "";
    var len = Math.max(from.length, text.length);
    var frame = 0, frames = 18;
    scrambleTimer = setInterval(function () {
      frame++;
      var out = "";
      for (var i = 0; i < len; i++) {
        var settle = (i / len) * frames * 0.7 + frames * 0.3;
        var target = text.charAt(i);
        if (frame >= settle) out += target;
        else if (target === " " || target === "") out += target;
        else out += GLYPHS.charAt((Math.random() * GLYPHS.length) | 0);
      }
      el.textContent = out;
      if (frame >= frames) { clearInterval(scrambleTimer); el.textContent = text; }
    }, 45);
  }

  function startTeaser(ph) {
    clearInterval(teaserTimer);
    var el = byId("teaser");
    var lines = TEASERS[ph] || [];
    function line(i) {
      var t = lines[i] || "";
      if (t !== "{datum}") return t;
      var p = endParts();
      return p ? p.d + ". " + p.m + ". " + p.y : "Brzy";
    }
    teaserIndex = 0;
    scrambleTo(el, line(0));
    if (lines.length < 2) return;
    teaserTimer = setInterval(function () {
      teaserIndex = (teaserIndex + 1) % lines.length;
      scrambleTo(el, line(teaserIndex));
    }, TEASER_EVERY);
  }

  /* Nadpis se rozsvítí písmeno po písmenu. Slova drží pohromadě. */
  function setHeadline(text) {
    var h = byId("headline");
    if (!h || h.getAttribute("aria-label") === text) return;
    h.setAttribute("aria-label", text);
    while (h.firstChild) h.removeChild(h.firstChild);
    var words = text.split(" "), n = 0;
    for (var w = 0; w < words.length; w++) {
      if (w) h.appendChild(document.createTextNode(" "));
      var ws = document.createElement("span");
      ws.className = "w";
      ws.setAttribute("aria-hidden", "true");
      for (var i = 0; i < words[w].length; i++) {
        var c = document.createElement("span");
        c.className = "ch";
        c.style.setProperty("--i", String(n++));
        c.textContent = words[w].charAt(i);
        ws.appendChild(c);
      }
      h.appendChild(ws);
    }
  }

  /* Stírací výseč leaderu a dvojtečky se srovnají s celou sekundou. */
  function syncSecond() {
    root.style.setProperty("--lag", (-(now() % 1000)) + "ms");
  }

  var fxMode = null;
  function setFx(mode) {
    if (mode === fxMode || !window.OdpocetFX) return;
    fxMode = mode;
    window.OdpocetFX.setMode(FX[mode][0], FX[mode][1]);
  }

  /* Posledních deset sekund přes celou obrazovku */
  var finalEl = byId("final"), finalN = byId("finalN"), lastFinal = null;
  function showFinal(n) {
    if (!finalEl) return;
    if (n === null) {
      if (lastFinal !== null) finalEl.classList.remove("on");
      lastFinal = null;
      return;
    }
    if (lastFinal === null) { finalEl.classList.add("on"); syncSecond(); }
    if (n !== lastFinal) {
      finalN.textContent = String(n);
      finalN.classList.remove("hit");
      void finalN.offsetWidth;
      finalN.classList.add("hit");
      lastFinal = n;
    }
  }

  function render() {
    var ph = phase();
    var changed = ph !== lastPhase;
    if (changed) {
      app.setAttribute("data-state", ph);
      root.setAttribute("data-phase", ph);
      syncSecond();
    }

    if (ph === "loading" || ph === "waiting") {
      UNITS.forEach(function (u) { setDigits(u, "––", false); setText(lblEls[u], FORMS[u][2]); });
      clockEl.setAttribute("aria-label", "Odpočet zatím neběží");
      clockEl.classList.remove("final");
      showFinal(null);
      setFx(ph);
    } else {
      var total = ph === "ended" ? 0 : Math.max(0, Math.ceil((Date.parse(current().endAt) - now()) / 1000));
      var v = {
        d: Math.floor(total / 86400),
        h: Math.floor((total % 86400) / 3600),
        m: Math.floor((total % 3600) / 60),
        s: total % 60
      };
      var animate = ph === "running" && !changed;
      UNITS.forEach(function (u) {
        setDigits(u, String(v[u]).padStart(2, "0"), animate);
        setText(lblEls[u], core.plural(v[u], FORMS[u]));
      });
      var last = ph === "running" && total <= 10 && total > 0;
      clockEl.classList.toggle("final", last);
      showFinal(last ? total : null);
      setFx(last ? "final" : ph);
      clockEl.setAttribute("aria-label", ph === "ended" ? "Odpočet skončil"
        : "Do odhalení zbývá " + v.d + " " + core.plural(v.d, FORMS.d) + ", " +
          v.h + " " + core.plural(v.h, FORMS.h) + ", " + v.m + " " + core.plural(v.m, FORMS.m));
    }

    var noteKey = ph + "|" + current().endMessage + "|" + current().plannedStart + "|" + loadFailed + "|" + loaded;
    if (noteKey !== lastNoteKey) {
      setText(byId("note"), noteFor(ph));
      lastNoteKey = noteKey;
    }

    if (changed) {
      setText(byId("statusText"), (TEST ? "Zkouška · " : "") + STATUS[ph]);
      setHeadline(HEADLINE[ph]);
      startTeaser(ph);
      // záblesk jen při živém přechodu z odpočtu na odhalení
      if (ph === "ended" && lastPhase === "running") {
        var flash = byId("flash");
        flash.classList.remove("go");
        void flash.offsetWidth;
        flash.classList.add("go");
      }
      lastPhase = ph;
    }
  }

  function tick() {
    render();
    clearTimeout(tickTimer);
    var delay = lastPhase === "ended" ? 60000 : 1000 - (now() % 1000) + 15;
    tickTimer = setTimeout(tick, delay);
  }

  function schedulePoll() {
    clearTimeout(pollTimer);
    if (document.hidden) return;
    pollTimer = setTimeout(poll, lastPhase === "ended" ? POLL_ENDED : POLL_ACTIVE);
  }

  function poll() {
    lastFetch = Date.now();
    core.fetchState(STATE_URL, function (err, fresh, offset) {
      if (err) {
        if (!state) loadFailed = true;
      } else {
        state = fresh;
        loaded = true;
        loadFailed = false;
        clockOffset = core.usableOffset(offset);
        core.cacheWrite(fresh);
        renderEnd();
      }
      tick();
      schedulePoll();
    });
  }

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) { clearTimeout(pollTimer); return; }
    syncSecond();
    tick();
    if (Date.now() - lastFetch > 5000) poll(); else schedulePoll();
  });
  window.addEventListener("online", poll);
  window.addEventListener("pageshow", function (e) { if (e.persisted) { tick(); poll(); } });

  setTimeout(function () { if (!state) { loadFailed = true; tick(); } }, 9000);

  renderEnd();
  tick();
  poll();
})();
