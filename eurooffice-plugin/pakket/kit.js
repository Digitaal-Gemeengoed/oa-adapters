/*
 * De documentkant van de Office Assistent in Euro-Office (proef).
 *
 * oaKit draait niet in het paneel maar in de editor zelf: brug.js stuurt de
 * functie als brontekst met Asc.plugin.executeCommand("command", …) naar de
 * editor, die haar uitvoert met de Office JavaScript API (globaal `Api`).
 * Daarom staat alles in deze ene functie: ze mag niets van buiten gebruiken.
 *
 * Dezelfde opdrachten en antwoorden als collabora-extensie/pakket/kit.js
 * (Writer via UNO); hier Document Builder (ApiDocument, ApiParagraph …).
 * Waar de openbare API iets niet biedt (alternatieve tekst, kopregels van een
 * tabel, heel-woord zoeken), gebruiken we de interne objecten van de editor
 * achter try/catch, met een nette melding als het niet lukt.
 *
 * Antwoord: { ok: true, waarde } of { ok: false, fout, melding }.
 */
// eslint-disable-next-line no-unused-vars
function oaKit(opdracht, a) {
  var GENUMMERD = /^(\d+|[a-zA-Z]{1,3}|[ivxlcIVXLC]+)[.)]$|^\d+$/;
  var KOP = /^(?:heading|kop)(\d)$/;
  var STANDAARD = {
    titel: ["GetTitle", "SetTitle"],
    onderwerp: ["GetSubject", "SetSubject"],
    trefwoorden: ["GetKeywords", "SetKeywords"],
    auteur: ["GetCreator", "SetCreator"],
    omschrijving: ["GetDescription", "SetDescription"],
    taal: ["GetLanguage", "SetLanguage"],
    categorie: ["GetCategory", "SetCategory"],
    status: ["GetContentStatus", "SetContentStatus"],
  };

  function Fout(soort, melding) {
    var e = new Error(melding);
    e.oaSoort = soort;
    return e;
  }
  function gewijzigd(m) {
    return Fout("gewijzigd", m);
  }
  function schoon(t) {
    return String(t || "").replace(/[\r\n\u000b]/g, " ").trim();
  }
  function zonderSpaties(s) {
    return String(s || "").replace(/\s+/g, "").toLowerCase();
  }
  function soort(el) {
    try {
      return String(el.GetClassType());
    } catch (e) {
      return "";
    }
  }

  var doc = Api.GetDocument();

  // --- structuur --------------------------------------------------------------
  /** Alinea's en tabellen op het hoogste niveau; in inhoudsbesturingselementen kijken we mee. */
  function onderdelen() {
    var uit = [];
    var alinea = 0;
    var tabel = 0;
    function loop(inhoud) {
      var n = inhoud.GetElementsCount();
      for (var i = 0; i < n; i++) {
        var el = inhoud.GetElement(i);
        var s = soort(el);
        if (s === "paragraph") uit.push(["alinea", alinea++, el]);
        else if (s === "table") uit.push(["tabel", tabel++, el]);
        else if (s === "blockLvlSdt") loop(el.GetContent());
      }
    }
    loop(doc);
    return uit;
  }
  function stijlnaam(el) {
    try {
      var st = el.GetStyle();
      return st ? String(st.GetName()) : "";
    } catch (e) {
      return "";
    }
  }
  function niveauVan(el, stijl) {
    var s = zonderSpaties(stijl);
    var m = KOP.exec(s);
    if (m) return Math.min(Number(m[1]), 6);
    if (s === "title" || s === "titel") return 1;
    try {
      // Het overzichtsniveau uit de stijl en de alinea (intern 0-gebaseerd).
      var lvl = el.Paragraph.GetOutlineLvl();
      if (typeof lvl === "number" && lvl >= 0 && lvl < 6) return lvl + 1;
    } catch (e) {
      /* geen overzichtsniveau */
    }
    return 0;
  }
  /** De runs van een alinea, met de link eromheen (ApiHyperlink) als die er is. */
  function runs(el) {
    var uit = [];
    function loop(houder, link, hl) {
      var n = houder.GetElementsCount();
      for (var i = 0; i < n; i++) {
        var x = houder.GetElement(i);
        if (!x) continue;
        var s = soort(x);
        if (s === "run") uit.push({ run: x, link: link, hl: hl });
        else if (s === "hyperlink") loop(x, String(x.GetLinkedText() || ""), x);
        else if (typeof x.GetElementsCount === "function") loop(x, link, hl);
      }
    }
    loop(el, "", null);
    return uit;
  }
  function links(el) {
    var uit = [];
    var n = el.GetElementsCount();
    for (var i = 0; i < n; i++) {
      var x = el.GetElement(i);
      if (x && soort(x) === "hyperlink") uit.push(x);
    }
    return uit;
  }
  function afbeeldingen(el) {
    try {
      return el.GetAllDrawingObjects() || [];
    } catch (e) {
      return [];
    }
  }
  /** Titel of omschrijving van een afbeelding (intern: docPr van de ParaDrawing). */
  function docPr(d) {
    try {
      return d.Drawing.docPr || null;
    } catch (e) {
      return null;
    }
  }
  function alt(d) {
    var p = docPr(d);
    return p ? String(p.title || p.descr || "") : "";
  }
  function heel(el, test) {
    var r = runs(el).filter(function (x) {
      return String(x.run.GetText()).trim();
    });
    return (
      r.length > 0 &&
      r.every(function (x) {
        try {
          return test(x.run.GetTextPr());
        } catch (e) {
          return false;
        }
      })
    );
  }
  function lijstLabel(el) {
    try {
      var p = el.Paragraph;
      var numPr = p.GetNumPr();
      if (!numPr || (numPr.IsValid && !numPr.IsValid())) return null;
      var met = String(p.GetText({ Numbering: true, ParaSeparator: "" }));
      var zonder = String(p.GetText({ Numbering: false, ParaSeparator: "" }));
      return met.slice(0, Math.max(0, met.length - zonder.length)).trim();
    } catch (e) {
      return null;
    }
  }
  function tekstVan(el) {
    try {
      return String(el.GetText({ Numbering: false, ParaSeparator: "" }));
    } catch (e) {
      return String(el.GetText());
    }
  }
  function kopregels(t) {
    var n = 0;
    try {
      var rijen = t.GetRowsCount();
      for (var r = 0; r < rijen; r++) {
        var rij = t.GetRow(r).Row;
        if (rij && typeof rij.IsHeader === "function" && rij.IsHeader()) n++;
        else break;
      }
    } catch (e) {
      return 0;
    }
    return n;
  }

  function leesBlokken() {
    var reeks = [];
    onderdelen().forEach(function (o) {
      var el = o[2];
      if (o[0] === "tabel") {
        var rijen = [];
        for (var r = 0; r < el.GetRowsCount(); r++) {
          var rij = el.GetRow(r);
          var cellen = [];
          for (var k = 0; k < rij.GetCellsCount(); k++) cellen.push(schoon(rij.GetCell(k).GetContent().GetText()));
          rijen.push(cellen);
        }
        reeks.push({ soort: "tabel", bron: o[1], rijen: rijen, kopregels: kopregels(el) });
        return;
      }
      var tekst = schoon(tekstVan(el));
      var inline = [];
      links(el).forEach(function (l, i) {
        inline.push({ soort: "link", tekst: String(l.GetDisplayedText()), href: String(l.GetLinkedText() || ""), index: i });
      });
      afbeeldingen(el).forEach(function (d, i) {
        inline.push({ soort: "afbeelding", alt: alt(d), index: i });
      });
      if (!tekst && !inline.length) return;
      var stijl = stijlnaam(el);
      var niveau = niveauVan(el, stijl);
      var lijst = null;
      if (niveau === 0) {
        var label = lijstLabel(el);
        if (label !== null) lijst = { genummerd: GENUMMERD.test(label) };
      }
      reeks.push({
        bron: o[1],
        niveau: niveau,
        titel: ["title", "titel"].indexOf(zonderSpaties(stijl)) >= 0,
        tekst: tekst,
        vet: heel(el, function (p) {
          return p.GetBold() === true;
        }),
        onderstreept: heel(el, function (p) {
          return p.GetUnderline() === true;
        }),
        inline: inline,
        lijst: lijst,
      });
    });
    return reeks;
  }

  function zoek(s, index) {
    var o = onderdelen().filter(function (x) {
      return x[0] === s && x[1] === index;
    })[0];
    if (!o) throw gewijzigd("Dit deel van het document is niet meer gevonden. Beoordeel opnieuw.");
    return o[2];
  }
  function alinea(index, verwacht) {
    var el = zoek("alinea", index);
    if (schoon(tekstVan(el)) !== verwacht) throw gewijzigd("Het document is intussen gewijzigd. Beoordeel opnieuw.");
    return el;
  }
  function zetStijl(el, naam) {
    var st = doc.GetStyle(naam);
    if (!st) throw Fout("niet-uitvoerbaar", "Het opmaakprofiel " + naam + " ontbreekt in dit document.");
    el.SetStyle(st);
  }

  function voerUit(o) {
    if (o.soort === "niveau") {
      zetStijl(alinea(o.alinea, o.tekst), o.titel ? "Title" : o.niveau ? "Heading " + o.niveau : "Normal");
    } else if (o.soort === "tabelkop") {
      var t = zoek("tabel", o.tabel);
      try {
        t.GetRow(0).Row.SetHeader(true);
      } catch (e) {
        throw Fout("niet-uitvoerbaar", "De kopregel van deze tabel kan in deze proef niet worden gezet. Zet hem met de hand (Tabel → Rij herhalen als koptekst).");
      }
    } else if (o.soort === "alt") {
      var beelden = afbeeldingen(alinea(o.alinea, o.tekst));
      if (o.afbeelding >= beelden.length) throw gewijzigd("De afbeelding is niet meer gevonden. Beoordeel opnieuw.");
      var p = docPr(beelden[o.afbeelding]);
      if (!p || typeof p.setDescr !== "function") throw Fout("niet-uitvoerbaar", "Alternatieve tekst zetten kan in deze proef niet. Doe het met de hand (Afbeelding → Geavanceerde instellingen → Alternatieve tekst).");
      p.setDescr(o.alt);
      if (typeof p.setTitle === "function") p.setTitle(o.alt);
    } else if (o.soort === "linktekst") {
      var l = links(alinea(o.alinea, o.alineatekst));
      if (o.link >= l.length) throw gewijzigd("De link is niet meer gevonden. Beoordeel opnieuw.");
      var adres = String(l[o.link].GetLinkedText() || "") || o.href || "";
      l[o.link].SetDisplayedText(o.tekst);
      if (adres) l[o.link].SetLink(adres);
    } else throw Fout("niet-uitvoerbaar", "Onbekende opdracht: " + o.soort);
  }

  function toon(d) {
    if (d.soort === "tabel") {
      zoek("tabel", d.tabel).Select();
      return;
    }
    var el = zoek("alinea", d.alinea);
    if (d.soort === "afbeelding") {
      var b = afbeeldingen(el);
      if (d.afbeelding < b.length) {
        b[d.afbeelding].Select();
        return;
      }
    }
    if (d.soort === "link") {
      var l = links(el);
      if (d.link < l.length) {
        l[d.link].GetRange().Select();
        return;
      }
    }
    el.Select();
  }

  // --- eigenschappen ---------------------------------------------------------------
  function eigen() {
    return doc.GetCustomProperties();
  }
  function leesEigenschap(naam) {
    var w = eigen().Get(naam);
    return w === null || w === undefined ? null : String(w);
  }
  function schrijfEigenschap(naam, waarde) {
    if (!eigen().Add(naam, String(waarde))) throw Fout("niet-uitvoerbaar", "De eigenschap " + naam + " kon niet worden geschreven.");
  }
  function leesEigenschappen() {
    var core = doc.GetCore();
    var standaard = {};
    Object.keys(STANDAARD).forEach(function (naam) {
      try {
        var w = core[STANDAARD[naam][0]]();
        if (w !== null && w !== undefined && String(w).trim()) standaard[naam] = String(w).trim();
      } catch (e) {
        /* niet beschikbaar */
      }
    });
    var uit = {};
    try {
      eigen()
        .CustomProperties.getAllProperties()
        .forEach(function (p) {
          var naam = String(p.asc_getName());
          if (naam.indexOf("oa-") === 0) return;
          uit[naam] = String(p.asc_getValue());
        });
    } catch (e) {
      /* geen lijst van eigen eigenschappen */
    }
    return { standaard: standaard, eigen: uit };
  }
  function schrijfStandaard(naam, waarde) {
    var m = STANDAARD[naam];
    if (!m) return;
    doc.GetCore()[m[1]](String(waarde));
  }

  // --- tekst vervangen en selectie ---------------------------------------------------
  function orden(paren) {
    var gezien = {};
    var uit = [];
    (paren || []).forEach(function (p) {
      var van = p.van || "";
      var naar = p.naar || "";
      if (!van.trim() || van === naar || gezien[van]) return;
      gezien[van] = true;
      uit.push([van, naar]);
    });
    return uit.sort(function (x, y) {
      return y[0].length - x[0].length;
    });
  }
  /** Heel woord en hoofdlettergevoelig, zoals oa_tekst.py; via de zoekmachine van de editor. */
  function vervangTekst(paren) {
    var logisch = doc.Document;
    var aantal = 0;
    orden(paren).forEach(function (p) {
      var s = new AscCommon.CSearchSettings();
      s.SetText(p[0]);
      s.SetMatchCase(true);
      if (typeof s.SetWholeWords === "function") s.SetWholeWords(true);
      else throw Fout("niet-uitvoerbaar", "Heel-woord zoeken ontbreekt in deze versie van Euro-Office.");
      var motor = logisch.Search(s);
      var n = motor ? Number(typeof motor.GetCount === "function" ? motor.GetCount() : motor.Count || 0) : 0;
      if (n) logisch.ReplaceSearchElement(p[1], true, null, false);
      aantal += n;
    });
    return aantal;
  }
  function leesSelectie() {
    try {
      var r = doc.GetRangeBySelect();
      return r ? String(r.GetText()) : "";
    } catch (e) {
      return "";
    }
  }
  function naam() {
    try {
      var t = doc.GetCore().GetTitle();
      if (t) return String(t);
    } catch (e) {
      /* terugval */
    }
    return "";
  }

  try {
    var waarde;
    switch (opdracht) {
      case "status":
        waarde = { naam: naam(), soort: "tekst" };
        break;
      case "blokken":
        waarde = leesBlokken();
        break;
      case "opdracht":
        voerUit(a);
        break;
      case "toon":
        toon(a);
        break;
      case "eigenschap":
        waarde = leesEigenschap(a.naam);
        break;
      case "schrijf-eigenschap":
        schrijfEigenschap(a.naam, a.waarde);
        break;
      case "eigenschappen":
        waarde = leesEigenschappen();
        break;
      case "standaardeigenschap":
        schrijfStandaard(a.naam, a.waarde);
        break;
      case "tekst-vervangen":
        waarde = vervangTekst(a.paren);
        break;
      case "selectie":
        waarde = leesSelectie();
        break;
      default:
        throw Fout("niet-uitvoerbaar", "Onbekende vraag: " + opdracht);
    }
    return { ok: true, waarde: waarde === undefined ? null : waarde };
  } catch (e) {
    return { ok: false, fout: (e && e.oaSoort) || "intern", melding: String((e && e.message) || e) };
  }
}
