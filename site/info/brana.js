/* Brána letáku: /info/ ukazuje „Tady zatím nic není“, dokud neskončí odpočet
 * (stejný čas jako na hlavní stránce, ze stav.json, včetně opravy hodin
 * zařízení). Jakmile odpočet doběhne, stránka se sama přepne na leták.
 * ?zkouska ukáže leták hned (na vyzkoušení).
 * Pozn.: leták je ve veřejných souborech, kdo se šťourá ve zdrojáku, najde ho. */
(function () {
  "use strict";
  var core = window.OdpocetStav;
  var mode = document.documentElement.getAttribute("data-brana"); // "cekarna" | "letak"
  var TEST = /[?&]zkouska(?:=\d{1,2})?(?:&|$)/.test(window.location.search);
  var LETAK = "/info/letak.html" + (TEST ? "?zkouska" : "");
  var CEKARNA = "/info/";
  var state = (core && core.cacheRead()) || (core ? core.DEFAULTS : { endAt: "2026-12-08T10:00:00+01:00" });
  var offset = 0;
  var confirmed = false;   // máme čerstvý stav ze serveru
  var gone = false;
  var tried = false;      // první dotaz na server už doběhl (úspěšně nebo ne)

  function now() { return Date.now() + offset; }
  function endMs() { return Date.parse(state.endAt); }

  function go(url) {
    if (gone) return;
    gone = true;
    window.location.replace(url);
  }

  function bouncedRecently() {
    try { return Date.now() - parseInt(sessionStorage.getItem("brana-zpet") || "0", 10) < 300000; } catch (e) { return false; }
  }

  function check() {
    if (mode === "cekarna") {
      if (TEST) return go(LETAK);
      if (!tried) return;
      // bez potvrzení ze serveru jen tehdy, když nás leták právě neposlal zpátky
      if ((confirmed || !bouncedRecently()) && now() >= endMs()) go(LETAK);
    } else if (mode === "letak") {
      // zpátky jen s jistotou (čerstvý stav) a s minutovou rezervou proti cyklení
      if (!TEST && confirmed && now() < endMs() - 60000) {
        try { sessionStorage.setItem("brana-zpet", String(Date.now())); } catch (e) { /* nic */ }
        go(CEKARNA);
      }
    }
  }

  function poll() {
    if (!core) { tried = true; check(); return; }
    core.fetchState("/stav.json", function (err, fresh, off) {
      tried = true;
      if (!err && fresh) {
        state = fresh;
        offset = core.usableOffset(off);
        confirmed = true;
        core.cacheWrite(fresh);
      }
      check();
    });
  }

  if (mode === "letak" && TEST) return;
  poll();
  if (mode === "cekarna") {
    setInterval(check, 1000);   // přepnutí přesně v okamžiku konce
    setInterval(poll, 30000);   // čas konce se mohl ve správě změnit
  }
})();
