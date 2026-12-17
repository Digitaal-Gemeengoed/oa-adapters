/*
 * Samen bewerken (RTC 0.1) in Euro-Office: ankers, blokken, grendels en
 * cursor, met de Office JavaScript API van de editor. Dezelfde opdrachten en
 * antwoorden als collabora-extensie/pakket/kit-rtc.js (Writer via UNO).
 *
 * Zoals kit.js draait dit in de editor zelf (brug.js stuurt de brontekst met
 * Asc.plugin.executeCommand): alles staat in één functie.
 *
 * - Een anker is een verborgen bladwijzer "_oa_<id>" om precies één alinea,
 *   zoals in LibreOffice en Word: zo komen de ankers ook in het .docx mee.
 *   De openbare API slaat bladwijzers met "_" over (GetAllBookmarksNames,
 *   GetBookmarkRange); lezen gaat daarom via de bladwijzerbeheerder van de
 *   editor (intern), leggen en weghalen via de openbare API.
 * - Een grendel is een inhoudsbesturingselement met tag "oa-grendel:<id>" en
 *   slot "sdtContentLocked" om die alinea, met als naam "<naam> typt hier".
 * - Schrijven in een alinea: de alinea opnieuw opbouwen uit tekens, elk met
 *   de opmaak van de run waar het vandaan kwam (zo blijft opmaak die het model
 *   niet kent staan); runs zonder tekst (afbeeldingen, velden) gaan als
 *   kopie mee. De bewerkingen (weg/erbij/opmaak) werken op die tekens.
 *
 * Antwoord: { ok: true, waarde } of { ok: false, fout, melding }.
 */
// eslint-disable-next-line no-unused-vars
function oaRtc(opdracht, a) {
  var VOORVOEGSEL = "_oa_";
  var GRENDEL = "oa-grendel:";

  // --- alineastijlen in de gedeelde naam (zelfde tabel als ooxml-rtc.ts) ---------------
  var GEDEELD = {
    normal: "standaard", standard: "standaard", "body text": "platte-tekst", "text body": "platte-tekst",
    title: "titel", subtitle: "ondertitel", quote: "citaat", quotations: "citaat",
    "list bullet": "lijst-opsomming", "list number": "lijst-nummering", "list paragraph": "lijstalinea",
    caption: "bijschrift", heading: "kop",
  };
  var EIGEN = {
    standaard: ["Normal"], "platte-tekst": ["Body Text"], titel: ["Title"], ondertitel: ["Subtitle"],
    citaat: ["Quote"], "lijst-opsomming": ["List Bullet"], "lijst-nummering": ["List Number"],
    lijstalinea: ["List Paragraph"], bijschrift: ["Caption"], kop: ["Heading"],
  };
  function naarGedeeld(naam) {
    naam = String(naam || "");
    var m = /^heading (\d+)$/i.exec(naam);
    if (m) return "kop" + Number(m[1]);
    var k = naam.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(GEDEELD, k)) return GEDEELD[k];
    return naam ? "eigen:" + naam : "standaard";
  }
  function kandidaten(gedeeld) {
    gedeeld = String(gedeeld || "");
    if (gedeeld.indexOf("eigen:") === 0) return [gedeeld.slice(6)];
    var m = /^kop(\d+)$/.exec(gedeeld);
    if (m) return ["Heading " + Number(m[1])];
    return EIGEN[gedeeld] || (gedeeld ? [gedeeld] : []);
  }

  function Fout(soort, melding) {
    var e = new Error(melding);
    e.oaSoort = soort;
    return e;
  }
  function soort(el) {
    try {
      return String(el.GetClassType());
    } catch (e) {
      return "";
    }
  }

  var doc = Api.GetDocument();
  var logisch = doc.Document;

  /** Selectie en cursor van de gebruiker bewaren rond iets dat selecteert (bladwijzer, grendel). */
  function bewaar(doe) {
    var stand = null;
    try {
      stand = logisch.SaveDocumentState();
    } catch (e) {
      stand = null;
    }
    try {
      return doe();
    } finally {
      if (stand) {
        try {
          logisch.LoadDocumentState(stand);
          logisch.UpdateSelection();
        } catch (e) {
          /* selectie niet terug te zetten */
        }
      }
    }
  }

  // --- hulp ---------------------------------------------------------------------
  function nieuwId() {
    var tekens = "abcdefghijklmnopqrstuvwxyz0123456789";
    var s = "";
    for (var i = 0; i < 8; i++) s += tekens[Math.floor(Math.random() * tekens.length)];
    return s;
  }
  /** De alinea's van de hoofdtekst, ook die in een inhoudsbesturingselement (grendel); geen tabellen. */
  function alineas() {
    var uit = [];
    function loop(inhoud) {
      var n = inhoud.GetElementsCount();
      for (var i = 0; i < n; i++) {
        var el = inhoud.GetElement(i);
        var s = soort(el);
        if (s === "paragraph") uit.push(el);
        else if (s === "blockLvlSdt") loop(el.GetContent());
      }
    }
    loop(doc);
    return uit;
  }
  function intern(al) {
    return al.Paragraph;
  }
  /** Ankers per alinea (interne id van de alinea → anker-id), uit de bladwijzerbeheerder. */
  function ankerKaart() {
    var kaart = {};
    var beheer = logisch.GetBookmarksManager();
    var n = beheer.GetCount();
    for (var i = 0; i < n; i++) {
      var paar = beheer.Bookmarks ? beheer.Bookmarks[i] : null;
      var begin = paar ? paar[0] : null;
      var naam = begin ? String(begin.GetBookmarkName()) : String(beheer.GetName(i));
      if (naam.indexOf(VOORVOEGSEL) !== 0) continue;
      var p = begin ? (typeof begin.GetParagraph === "function" ? begin.GetParagraph() : begin.Paragraph) : null;
      if (!p) continue;
      var sleutel = String(p.GetId());
      if (!kaart[sleutel]) kaart[sleutel] = naam.slice(VOORVOEGSEL.length);
    }
    return kaart;
  }
  function ankerVan(al, kaart) {
    return (kaart || ankerKaart())[String(intern(al).GetId())] || null;
  }
  function alineaVan(id, kaart) {
    kaart = kaart || ankerKaart();
    var lijst = alineas();
    for (var i = 0; i < lijst.length; i++) if (kaart[String(intern(lijst[i]).GetId())] === id) return lijst[i];
    return null;
  }
  function moet(id, kaart) {
    var al = alineaVan(id, kaart);
    if (!al) throw Fout("niet-uitvoerbaar", "Anker " + id + " niet gevonden.");
    return al;
  }
  function zetAnker(al, id) {
    try {
      doc.DeleteBookmark(VOORVOEGSEL + id);
    } catch (e) {
      /* er was er nog geen */
    }
    bewaar(function () {
      var r = null;
      try {
        r = al.GetRange();
      } catch (e) {
        r = null;
      }
      if (r) r.AddBookmark(VOORVOEGSEL + id);
      else {
        // Lege alinea: geen bereik; selecteer haar en leg de bladwijzer daar.
        al.Select();
        logisch.GetBookmarksManager().AddBookmark(VOORVOEGSEL + id);
      }
    });
  }

  // --- blokken lezen ------------------------------------------------------------------
  function stijlnaam(al) {
    try {
      var st = al.GetStyle();
      return st ? String(st.GetName()) : "";
    } catch (e) {
      return "";
    }
  }
  function soortVan(al) {
    var stijl = stijlnaam(al);
    var p = intern(al);
    var m = /^heading (\d+)$/i.exec(stijl);
    var niveau = m ? Number(m[1]) : 0;
    if (!niveau) {
      try {
        var lvl = p.GetOutlineLvl();
        if (typeof lvl === "number" && lvl >= 0 && lvl < 9) niveau = lvl + 1;
      } catch (e) {
        /* geen overzichtsniveau */
      }
    }
    if (niveau > 0) return { soort: "kop", niveau: Math.min(niveau, 6), stijl: stijl };
    try {
      var num = p.GetNumPr();
      if (num && (!num.IsValid || num.IsValid())) return { soort: "lijst", niveau: Number(num.Lvl || 0) + 1, stijl: stijl };
    } catch (e) {
      /* geen nummering */
    }
    return { soort: "alinea", niveau: 0, stijl: stijl };
  }

  /** Kenmerken van een run: alleen directe opmaak (de TextPr van de run zelf). */
  function kenmerkenVan(run, link) {
    var k = {};
    var p;
    try {
      p = run.GetTextPr();
    } catch (e) {
      return k;
    }
    if (p.GetBold() === true) k.b = true;
    if (p.GetItalic() === true) k.i = true;
    if (p.GetUnderline() === true) k.u = true;
    if (p.GetStrikeout() === true) k.s = true;
    var va = p.GetVertAlign();
    if (va === "superscript") k.sup = true;
    else if (va === "subscript") k.sub = true;
    if (link) k.link = link;
    return k;
  }
  /**
   * De alinea als reeks: per teken { t, bron, a } (bron: de run waar het vandaan
   * komt), en voor een run zonder tekst { object: run }.
   */
  function leesTekens(al) {
    var uit = [];
    function loop(houder, link) {
      var n = houder.GetElementsCount();
      for (var i = 0; i < n; i++) {
        var x = houder.GetElement(i);
        if (!x) continue;
        var s = soort(x);
        if (s === "run") {
          var t = String(x.GetText({ TabSymbol: "\t", NewLineSeparator: "\n" }));
          if (!t) {
            uit.push({ object: x });
            continue;
          }
          var k = kenmerkenVan(x, link);
          for (var j = 0; j < t.length; j++) uit.push({ t: t[j], bron: x, a: k });
        } else if (s === "hyperlink") loop(x, String(x.GetLinkedText() || ""));
        else if (typeof x.GetElementsCount === "function") loop(x, link);
      }
    }
    loop(al, "");
    return uit;
  }
  function tekstVan(tekens) {
    var s = "";
    for (var i = 0; i < tekens.length; i++) if (!tekens[i].object) s += tekens[i].t;
    return s;
  }
  var zelfde = function (x, y) {
    return JSON.stringify(x || {}) === JSON.stringify(y || {});
  };
  function stukkenVan(tekens) {
    var uit = [];
    tekens.forEach(function (x) {
      if (x.object) return;
      var vorige = uit[uit.length - 1];
      if (vorige && zelfde(vorige.a, x.a)) vorige.t += x.t;
      else uit.push(Object.keys(x.a || {}).length ? { t: x.t, a: x.a } : { t: x.t });
    });
    return uit;
  }
  function blok(al, id) {
    var s = soortVan(al);
    var tekens = leesTekens(al);
    var tekst = tekstVan(tekens);
    var b = { id: id, soort: s.soort, niveau: s.niveau, stijl: naarGedeeld(s.stijl), tekst: tekst };
    var stukken = stukkenVan(tekens);
    if (stukken.map(function (x) { return x.t; }).join("") === tekst) b.stukken = stukken;
    return b;
  }

  // --- schrijven ------------------------------------------------------------------------
  /** Precies deze kenmerken op een (nieuwe) run; wat er niet bij staat, terug naar de stijl. */
  function zetKenmerken(run, k) {
    k = k || {};
    run.SetBold(k.b ? true : undefined);
    run.SetItalic(k.i ? true : undefined);
    run.SetUnderline(k.u ? true : undefined);
    run.SetStrikeout(k.s ? true : undefined);
    if (k.sup) run.SetVertAlign("superscript");
    else if (k.sub) run.SetVertAlign("subscript");
    else {
      var p = run.GetTextPr();
      if (p.GetVertAlign && p.GetVertAlign() !== undefined && p.TextPr) {
        p.TextPr.VertAlign = undefined;
        if (typeof p.private_OnChange === "function") p.private_OnChange();
      }
    }
  }
  /**
   * Bouw de alinea opnieuw op uit tekens. Een teken met `vast` krijgt precies
   * zijn kenmerken a (en link); de andere houden de opmaak van hun bron-run.
   */
  function bouw(al, tekens) {
    var groepen = [];
    tekens.forEach(function (x) {
      var vorige = groepen[groepen.length - 1];
      if (x.object) {
        groepen.push({ object: x.object });
        return;
      }
      var link = (x.a && x.a.link) || "";
      if (vorige && !vorige.object && vorige.bron === x.bron && !!vorige.vast === !!x.vast && zelfde(vorige.a, x.a)) vorige.t += x.t;
      else groepen.push({ t: x.t, bron: x.bron, a: x.a, vast: !!x.vast, link: link });
    });
    al.RemoveAllElements();
    var standaardBron = null;
    for (var i = 0; i < tekens.length; i++) if (tekens[i].bron) { standaardBron = tekens[i].bron; break; }
    groepen.forEach(function (g) {
      if (g.object) {
        var kopie = typeof g.object.Copy === "function" ? g.object.Copy() : null;
        if (kopie) al.AddElement(kopie);
        return;
      }
      var run = Api.CreateRun();
      run.AddText(g.t);
      var bron = g.bron || standaardBron;
      if (bron) {
        try {
          run.SetTextPr(bron.GetTextPr());
        } catch (e) {
          /* opmaak van de bron niet over te nemen */
        }
      }
      if (g.vast) zetKenmerken(run, g.a);
      al.AddElement(run);
      if (g.link) {
        try {
          run.AddHyperlink(g.link);
        } catch (e) {
          /* link niet te leggen */
        }
      }
    });
  }
  /** Stijl uit het model, of de eigen stijl voor die soort. */
  function zetStijl(al, b) {
    var nu = soortVan(al);
    if (b.stijl && naarGedeeld(nu.stijl) === b.stijl) return;
    var namen = kandidaten(b.stijl);
    for (var i = 0; i < namen.length; i++) {
      var st = doc.GetStyle(namen[i]);
      if (st) {
        al.SetStyle(st);
        return;
      }
    }
    if (nu.soort === (b.soort || "alinea") && nu.niveau === Number(b.niveau || 0)) return;
    var kandidaat = b.soort === "kop" ? "Heading " + Number(b.niveau) : b.soort === "lijst" ? "List Bullet" : "Normal";
    var s2 = doc.GetStyle(kandidaat);
    if (s2) al.SetStyle(s2);
  }
  function tekensUitBlok(b, bron) {
    var uit = [];
    (b.stukken || [{ t: b.tekst || "" }]).forEach(function (st) {
      for (var j = 0; j < st.t.length; j++) uit.push({ t: st.t[j], bron: bron, a: st.a || {}, vast: true });
    });
    return uit;
  }
  function kloptAnker(al, id) {
    return ankerVan(al) === id;
  }

  // --- grendels ---------------------------------------------------------------------------
  function grendelVan(id) {
    var lijst = doc.GetContentControlsByTag(GRENDEL + id) || [];
    for (var i = 0; i < lijst.length; i++) if (soort(lijst[i]) === "blockLvlSdt") return lijst[i];
    return null;
  }
  /** Een vergrendeld besturingselement houdt ook de API tegen: even open, schrijven, weer dicht. */
  function metGrendelOpen(id, doe) {
    var g = grendelVan(id);
    if (g && g.GetLock() !== "unlocked") {
      g.SetLock("unlocked");
      try {
        return doe();
      } finally {
        g.SetLock("sdtContentLocked");
      }
    }
    return doe();
  }
  function vergrendel(id, wie) {
    if (grendelVan(id)) return { al: true };
    var al = moet(id);
    var g = bewaar(function () {
      return al.InsertInContentControl(1);
    });
    if (!g || soort(g) !== "blockLvlSdt") throw Fout("intern", "Vergrendelen lukte niet.");
    g.SetTag(GRENDEL + id);
    g.SetAlias((wie || "Iemand") + " typt hier");
    try {
      g.SetAppearance("tags");
    } catch (e) {
      /* oudere editor */
    }
    g.SetLock("sdtContentLocked");
    return { al: false, door: wie || null };
  }
  function ontgrendel(id) {
    var g = grendelVan(id);
    if (!g) return { was: false };
    g.SetLock("unlocked");
    g.Delete(true);
    return { was: true };
  }
  function grendels() {
    var uit = [];
    (doc.GetAllContentControls() || []).forEach(function (g) {
      var tag = "";
      try {
        tag = String(g.GetTag() || "");
      } catch (e) {
        tag = "";
      }
      if (tag.indexOf(GRENDEL) === 0) uit.push(tag.slice(GRENDEL.length));
    });
    return uit;
  }

  // --- opdrachten ---------------------------------------------------------------------------
  function ankersLeggen(maak) {
    var kaart = ankerKaart();
    var uit = [];
    var gezien = {};
    alineas().forEach(function (al) {
      var id = ankerVan(al, kaart);
      if (id && gezien[id]) id = null; // dubbel, bijvoorbeeld na kopiëren
      if (!id && maak) {
        id = nieuwId();
        zetAnker(al, id);
      }
      if (id) gezien[id] = true;
      uit.push(blok(al, id));
    });
    return uit;
  }
  function schrijfBlok(b) {
    return metGrendelOpen(b.id, function () {
      var al = moet(b.id);
      var oud = leesTekens(al);
      var bron = null;
      for (var i = 0; i < oud.length; i++) if (oud[i].bron) { bron = oud[i].bron; break; }
      bouw(al, tekensUitBlok(b, bron));
      zetStijl(al, b);
      if (!kloptAnker(al, b.id)) {
        zetAnker(al, b.id);
        return { hersteld: true };
      }
      return { hersteld: false };
    });
  }
  function pasToe(id, bewerkingen, b) {
    return metGrendelOpen(id, function () {
      var al = moet(id);
      var tekens = leesTekens(al);
      // Plekken tellen alleen tekst: zoek per plek het teken in de reeks (objecten overslaan).
      function plek(pos) {
        var n = 0;
        for (var i = 0; i < tekens.length; i++) {
          if (tekens[i].object) continue;
          if (n === pos) return i;
          n++;
        }
        return tekens.length;
      }
      (bewerkingen || []).forEach(function (x) {
        if (x.soort === "weg") {
          var van = plek(x.pos);
          var tot = plek(x.pos + x.n);
          tekens = tekens.slice(0, van).concat(
            tekens.slice(van, tot).filter(function (y) { return y.object; }),
            tekens.slice(tot)
          );
        } else if (x.soort === "erbij") {
          var waar = plek(x.pos);
          var buur = tekens[waar - 1] && !tekens[waar - 1].object ? tekens[waar - 1] : tekens[waar] && !tekens[waar].object ? tekens[waar] : null;
          var nieuw = [];
          for (var j = 0; j < x.tekst.length; j++) nieuw.push({ t: x.tekst[j], bron: buur ? buur.bron : null, a: x.a || {}, vast: true });
          tekens = tekens.slice(0, waar).concat(nieuw, tekens.slice(waar));
        } else if (x.soort === "opmaak") {
          var v = plek(x.pos);
          var t = plek(x.pos + x.n);
          for (var k = v; k < t; k++) {
            if (tekens[k].object) continue;
            tekens[k] = { t: tekens[k].t, bron: tekens[k].bron, a: x.a || {}, vast: true };
          }
        }
      });
      bouw(al, tekens);
      zetStijl(al, b || {});
      if (!kloptAnker(al, id)) zetAnker(al, id);
      return {};
    });
  }
  function voegIn(na, b) {
    var nieuw = Api.CreateParagraph();
    if (na) {
      var al = moet(na);
      // In een grendel: erna, buiten het besturingselement.
      var g = grendelVan(na);
      if (g) {
        if (g.Sdt.GetParent() !== logisch) throw Fout("niet-uitvoerbaar", "Invoegen na een vergrendelde alinea buiten de hoofdtekst kan niet.");
        doc.AddElement(g.Sdt.GetIndex() + 1, nieuw);
      } else al.InsertParagraph(nieuw, "after", true);
    } else {
      var lijst = alineas();
      if (lijst.length) lijst[0].InsertParagraph(nieuw, "before", true);
      else doc.Push(nieuw);
    }
    if (b.tekst) bouw(nieuw, tekensUitBlok(b, null));
    zetStijl(nieuw, b);
    zetAnker(nieuw, b.id);
    return {};
  }
  function verwijder(id) {
    ontgrendel(id);
    var al = moet(id);
    try {
      doc.DeleteBookmark(VOORVOEGSEL + id);
    } catch (e) {
      /* weg met de alinea */
    }
    if (alineas().length <= 1) {
      al.RemoveAllElements();
      return {};
    }
    al.Delete();
    return {};
  }

  // --- cursor -------------------------------------------------------------------------------
  /** Aantal teken vóór de cursor in de huidige alinea: de runs ervoor plus de plek in de run (intern). */
  function cursor() {
    var al;
    try {
      al = doc.GetCurrentParagraph();
    } catch (e) {
      return null;
    }
    if (!al) return null;
    var id = ankerVan(al);
    var kolom = 0;
    try {
      var nu = doc.GetCurrentRun();
      var doel = nu ? nu.Run : null;
      var gevonden = false;
      var tel = function (houder) {
        var n = houder.GetElementsCount();
        for (var i = 0; i < n && !gevonden; i++) {
          var x = houder.GetElement(i);
          if (!x) continue;
          var s = soort(x);
          if (s === "run") {
            if (doel && x.Run === doel) {
              var pos = doel.State && typeof doel.State.ContentPos === "number" ? doel.State.ContentPos : 0;
              kolom += Math.min(pos, String(x.GetText()).length);
              gevonden = true;
            } else kolom += String(x.GetText()).length;
          } else if (typeof x.GetElementsCount === "function") tel(x);
        }
      };
      tel(al);
      if (!gevonden) kolom = 0;
    } catch (e) {
      kolom = 0;
    }
    return { id: id, kolom: kolom };
  }
  function gaNaar(id, kolom) {
    var al = moet(id);
    kolom = Number(kolom || 0);
    var gedaan = false;
    var loop = function (houder) {
      var n = houder.GetElementsCount();
      for (var i = 0; i < n && !gedaan; i++) {
        var x = houder.GetElement(i);
        if (!x) continue;
        var s = soort(x);
        if (s === "run") {
          var l = String(x.GetText()).length;
          if (kolom <= l) {
            x.MoveCursorToPos(kolom);
            gedaan = true;
          } else kolom -= l;
        } else if (typeof x.GetElementsCount === "function") loop(x);
      }
    };
    loop(al);
    if (!gedaan) {
      al.Select();
      try {
        logisch.RemoveSelection();
      } catch (e) {
        /* selectie blijft */
      }
    }
    return {};
  }

  // --- opmaakprofielen: een afdruk van de definities ------------------------------------------
  function stijlAfdruk() {
    var delen = [];
    (doc.GetAllStyles() || []).forEach(function (st) {
      var type = "";
      try {
        type = String(st.GetType());
      } catch (e) {
        type = "";
      }
      if (type !== "paragraph" && type !== "run") return;
      var d = type + "/" + st.GetName();
      try {
        d += "/" + JSON.stringify(st.GetTextPr().ToJSON());
      } catch (e) {
        /* geen tekstopmaak */
      }
      try {
        if (type === "paragraph") d += "/" + JSON.stringify(st.GetParaPr().ToJSON());
      } catch (e) {
        /* geen alinea-opmaak */
      }
      delen.push(d);
    });
    delen.sort();
    var tekst = delen.join("\n");
    var h = 0x811c9dc5;
    for (var i = 0; i < tekst.length; i++) {
      h ^= tekst.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return ("0000000" + h.toString(16)).slice(-8) + ":" + delen.length;
  }
  /** Een goedkope wijzigingsteller: de stand van de geschiedenis (ongedaan maken) van de editor. */
  function teller() {
    try {
      var g = logisch.History;
      return Number(g.Index) * 100000 + Number(g.Points.length);
    } catch (e) {
      return -1;
    }
  }

  try {
    switch (opdracht) {
      case "ankers-leggen":
        return { ok: true, waarde: ankersLeggen(true) };
      case "blokken":
        return { ok: true, waarde: ankersLeggen(false) };
      case "schrijf-blok":
        return { ok: true, waarde: schrijfBlok(a) };
      case "pas-toe":
        return { ok: true, waarde: pasToe(a.id, a.bewerkingen, a.blok) };
      case "voeg-in":
        return { ok: true, waarde: voegIn(a.na || null, a.blok) };
      case "verwijder":
        return { ok: true, waarde: verwijder(a.id) };
      case "vergrendel":
        return { ok: true, waarde: vergrendel(a.id, a.wie) };
      case "ontgrendel":
        return { ok: true, waarde: ontgrendel(a.id) };
      case "grendels":
        return { ok: true, waarde: grendels() };
      case "cursor":
        return { ok: true, waarde: cursor() };
      case "ga-naar":
        return { ok: true, waarde: gaNaar(a.id, a.kolom) };
      case "snelle-stand":
        return { ok: true, waarde: { aantal: alineas().length, cursor: cursor(), teller: teller() } };
      case "blok": {
        var kaart = ankerKaart();
        var al = alineaVan(a.id, kaart);
        return { ok: true, waarde: al ? blok(al, a.id) : null };
      }
      case "stijl-afdruk":
        return { ok: true, waarde: stijlAfdruk() };
      case "ruim-op":
        grendels().forEach(ontgrendel);
        return { ok: true, waarde: null };
      default:
        return { ok: false, fout: "niet-uitvoerbaar", melding: "Onbekende opdracht: " + opdracht };
    }
  } catch (e) {
    return { ok: false, fout: (e && e.oaSoort) || "intern", melding: String(e && e.message ? e.message : e) };
  }
}
