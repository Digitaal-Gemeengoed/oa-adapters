/*
 * Office Assistent in Euro-Office: lader. index.html laadt dit bestand vers
 * (hooguit een minuut oud) van het adres zonder versie; dit laadt de rest met
 * ?v=<versie>, zodat browser en service worker nooit een oude brug houden.
 */
(function () {
  "use strict";
  var VERSIE = "0.1.0"; // gelijk aan config.json
  var basis = window.OA_BASIS || "";
  var q = "?v=" + VERSIE;
  // kit.js en kit-rtc.js eerst (alleen functies), dan de SDK (maakt Asc.plugin), dan de brug.
  ["kit.js", "kit-rtc.js", "vendor/plugins.js", "brug.js"].forEach(function (f) {
    document.write('<script src="' + basis + f + q + '"><\/script>');
  });
})();
