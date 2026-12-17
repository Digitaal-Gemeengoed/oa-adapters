/*
 * De brug tussen het paneel van de Office Assistent (op oa.<domein>, in een
 * iframe hieronder) en het document in Euro-Office (via de plugin-API).
 *
 * Zelfde berichten als collabora-extensie/pakket/brug.js, zodat het paneel
 * dezelfde code gebruikt:
 * - Het paneel staat op het adres van de integratielaag: inloggen, code en
 *   versies blijven daar. Het adres komt uit instellingen.json naast dit
 *   bestand, of volgt uit het eigen adres (office.<domein> → oa.<domein>).
 * - Het paneel vraagt via postMessage een vaste opdracht ("blokken",
 *   "opdracht", "rtc" …); de brug voert die uit met
 *   Asc.plugin.executeCommand("command", …): oaKit of oaRtc (kit.js,
 *   kit-rtc.js) als brontekst, met de argumenten als JSON. Geen vrije code
 *   uit het paneel: alleen deze twee functies, en alleen berichten van het
 *   paneel zelf (bron en herkomst).
 * - Cursor verplaatst (onTargetPositionChanged) gaat als gebeurtenis
 *   "selectie" naar het paneel.
 */
(function () {
  "use strict";
  var TOEGESTAAN = ["status", "blokken", "opdracht", "toon", "eigenschap", "schrijf-eigenschap", "eigenschappen", "standaardeigenschap", "tekst-vervangen", "selectie", "rtc"];
  var RTC = ["ankers-leggen", "blokken", "schrijf-blok", "pas-toe", "voeg-in", "verwijder", "vergrendel", "ontgrendel", "grendels", "cursor", "ga-naar", "ruim-op", "stijl-afdruk", "snelle-stand", "blok"];
  // Alleen lezen: de editor hoeft daarna niet opnieuw op te maken.
  var LEZEN = ["blokken", "eigenschap", "eigenschappen", "selectie", "grendels", "cursor", "stijl-afdruk", "snelle-stand", "blok"];
  var plugin = window.Asc.plugin;
  var melding = document.getElementById("melding");
  var paneel = document.getElementById("paneel");
  var paneelHerkomst = null;
  var klaar = false;
  var rij = Promise.resolve();

  function meld(html) {
    melding.innerHTML = html;
    melding.hidden = false;
  }
  function naarPaneel(bericht) {
    if (paneel.contentWindow && paneelHerkomst) paneel.contentWindow.postMessage(bericht, paneelHerkomst);
  }

  function basisAdres() {
    return fetch((window.OA_BASIS || "") + "instellingen.json", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : {}; })
      .catch(function () { return {}; })
      .then(function (i) {
        if (i && typeof i.basis === "string" && /^https?:\/\//.test(i.basis)) return i.basis.replace(/\/+$/, "");
        // office.voorbeeld.nl/eurooffice/… → oa.voorbeeld.nl
        var u = new URL(location.href);
        if (/^office\./.test(u.hostname)) return u.protocol + "//" + u.hostname.replace(/^office\./, "oa.") + (u.port ? ":" + u.port : "");
        return null;
      });
  }

  /** Brontekst voor de editor: de functie, aangeroepen met de argumenten als JSON; antwoord als JSON. */
  function bron(functie, opdracht, a) {
    return (
      "(function(){var r;try{r=(" + functie.toString() + ")(" + JSON.stringify(opdracht) + "," + JSON.stringify(a === undefined ? null : a) + ");}" +
      "catch(e){r={ok:false,fout:'intern',melding:String(e&&e.message||e)};}return JSON.stringify(r);})()"
    );
  }
  /** Eén opdracht tegelijk in de editor; de volgende wacht. */
  function inEditor(functie, opdracht, a) {
    var schrijft = LEZEN.indexOf(opdracht) < 0;
    var stap = rij.then(function () {
      return new Promise(function (klaar) {
        plugin.info.recalculate = schrijft;
        plugin.executeCommand("command", bron(functie, opdracht, a), function (uit) {
          if (typeof uit !== "string") return klaar({ ok: false, fout: "intern", melding: "Euro-Office voerde de opdracht niet uit." });
          try {
            klaar(JSON.parse(uit));
          } catch (e) {
            klaar({ ok: false, fout: "intern", melding: "Onleesbaar antwoord van Euro-Office." });
          }
        });
      });
    });
    rij = stap.catch(function () {});
    return stap;
  }

  function status() {
    var info = plugin.info || {};
    var soort = { word: "tekst", cell: "rekenblad", slide: "presentatie" }[info.editorType] || "onbekend";
    return inEditor(oaKit, "status", null).then(function (r) {
      var naam = (r && r.ok && r.waarde && r.waarde.naam) || info.documentTitle || "Naamloos document";
      return { ok: true, waarde: { naam: String(naam), soort: soort } };
    });
  }

  function voerUit(opdracht, a) {
    if (typeof plugin.executeCommand !== "function")
      return Promise.resolve({ ok: false, fout: "intern", melding: "De plugin-API van Euro-Office ontbreekt." });
    if (opdracht === "status") return status();
    if (opdracht === "rtc") {
      if (!a || RTC.indexOf(a.opdracht) < 0) return Promise.resolve({ ok: false, fout: "niet-uitvoerbaar", melding: "Onbekende vraag." });
      return inEditor(oaRtc, a.opdracht, a.a);
    }
    return inEditor(oaKit, opdracht, a);
  }

  window.addEventListener("message", function (e) {
    if (e.source !== paneel.contentWindow || e.origin !== paneelHerkomst) return;
    var b = e.data;
    if (!b || typeof b !== "object") return;
    if (b.oa === "klaar") {
      klaar = true;
      melding.hidden = true;
      return;
    }
    if (b.oa !== "vraag" || typeof b.id !== "number") return;
    if (TOEGESTAAN.indexOf(b.opdracht) < 0) {
      naarPaneel({ oa: "antwoord", id: b.id, r: { ok: false, fout: "niet-uitvoerbaar", melding: "Onbekende vraag." } });
      return;
    }
    voerUit(b.opdracht, b.a).then(function (r) { naarPaneel({ oa: "antwoord", id: b.id, r: r }); });
  });

  plugin.init = function () {
    try {
      plugin.attachEditorEvent("onTargetPositionChanged", function () { naarPaneel({ oa: "gebeurtenis", soort: "selectie" }); });
    } catch (e) {
      /* oudere editor: zonder gebeurtenissen */
    }
    if ((plugin.info || {}).editorType !== "word") {
      meld("In deze proef werkt de Office Assistent alleen in tekstdocumenten.");
      return;
    }
    basisAdres().then(function (basis) {
      if (!basis) {
        meld("Het adres van de Office Assistent is niet bekend. Zet <code>instellingen.json</code> met <code>{\"basis\": \"https://oa.&lt;domein&gt;\"}</code> naast deze plugin.");
        return;
      }
      paneelHerkomst = new URL(basis).origin;
      paneel.src = basis + "/eurooffice-extensie/index.html?herkomst=" + encodeURIComponent(location.origin);
      paneel.hidden = false;
      setTimeout(function () {
        if (klaar) return;
        meld(
          "Het paneel van de Office Assistent meldt zich niet. Mogelijke oorzaken: je bent niet ingelogd op " +
            paneelHerkomst + ", of de pagina mag hier niet in een iframe (Content-Security-Policy). Zie de console van de browser."
        );
      }, 20000);
    });
  };

  // Sluiten: eerst eigen grendels weghalen, dan het paneel dicht.
  plugin.button = function () {
    inEditor(oaRtc, "ruim-op", null).then(function () { plugin.executeCommand("close", ""); });
  };
})();
