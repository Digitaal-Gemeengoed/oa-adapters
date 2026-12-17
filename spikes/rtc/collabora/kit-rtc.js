/*
 * Spike W1 (RTC 0.1): ankers, blok vervangen en grendel in Writer, via UNO.
 *
 * Zoals kit.js draait dit in het kit-proces van Collabora (QuickJS, JS-UNO)
 * via cool.callRemote, en in de test in QuickJS met een brug naar PyUNO.
 * Alles staat in één functie: ze mag niets van buiten gebruiken.
 *
 * Ankers zijn bladwijzers "_oa_<id>" die precies één alinea omspannen.
 * De grendel is een beveiligde sectie "_oa_grendel_<id>" om die alinea.
 *
 * Antwoord: { ok: true, waarde } of { ok: false, fout, melding }.
 */
// eslint-disable-next-line no-unused-vars
function oaRtc(opdracht, a) {
  const VOORVOEGSEL = "_oa_";
  const GRENDEL = "_oa_grendel_";
  const KOP = /^(?:heading|kop)(\d)$/;

  function Fout(soort, melding) {
    const e = new Error(melding);
    e.oaSoort = soort;
    return e;
  }

  // --- toegang tot UNO (zoals kit.js) -----------------------------------------
  function p(obj, naam) {
    if (typeof obj.getPropertyValue === "function") {
      try {
        return obj.getPropertyValue(naam);
      } catch (e) {
        /* geen eigenschap in de set */
      }
    }
    return obj[naam];
  }
  function zet(obj, naam, waarde) {
    if (typeof obj.setPropertyValue === "function") {
      try {
        obj.setPropertyValue(naam, waarde);
        return;
      } catch (e) {
        /* attribuut */
      }
    }
    const s = obj["set" + naam];
    if (typeof s === "function") s.call(obj, waarde);
    else obj[naam] = waarde;
  }
  function* alle(opsomming) {
    while (opsomming.hasMoreElements()) yield opsomming.nextElement();
  }
  const zonderSpaties = (s) => String(s || "").replace(/\s+/g, "").toLowerCase();

  function document_() {
    const desktop = uno.idl.com.sun.star.frame.Desktop.create(uno.componentContext);
    const frame = desktop.getCurrentFrame();
    if (!frame) throw Fout("intern", "Geen document gevonden.");
    return frame.getController().getModel();
  }

  // --- ankers -----------------------------------------------------------------
  function nieuwId() {
    const tekens = "abcdefghijklmnopqrstuvwxyz0123456789";
    let s = "";
    for (let i = 0; i < 8; i++) s += tekens[Math.floor(Math.random() * tekens.length)];
    return s;
  }
  /** Naam van de _oa_-bladwijzer die in deze alinea begint, of null. */
  function ankerVan(alinea) {
    for (const stuk of alle(alinea.createEnumeration())) {
      if (p(stuk, "TextPortionType") !== "Bookmark") continue;
      if (!p(stuk, "IsStart")) continue;
      const bw = p(stuk, "Bookmark");
      const naam = String(bw.getName());
      if (naam.startsWith(VOORVOEGSEL) && !naam.startsWith(GRENDEL)) return naam.slice(VOORVOEGSEL.length);
    }
    return null;
  }
  function soortVan(alinea) {
    const stijl = String(p(alinea, "ParaStyleName") || "");
    const m = KOP.exec(zonderSpaties(stijl));
    if (m) return { soort: "kop", niveau: Math.min(Number(m[1]), 6), stijl };
    if (String(p(alinea, "NumberingStyleName") || "")) return { soort: "lijst", niveau: Number(p(alinea, "NumberingLevel") || 0) + 1, stijl };
    return { soort: "alinea", niveau: 0, stijl };
  }
  /** Alle alinea's op het hoogste niveau, met tabellen als eenheid. */
  function* onderdelen(doc) {
    for (const el of alle(doc.getText().createEnumeration())) {
      if (el.supportsService("com.sun.star.text.Paragraph")) yield { soort: "alinea", el };
      else if (el.supportsService("com.sun.star.text.TextTable")) yield { soort: "tabel", el };
    }
  }
  function legAnker(doc, alinea, id) {
    const tekst = doc.getText();
    const bw = doc.createInstance("com.sun.star.text.Bookmark");
    bw.setName(VOORVOEGSEL + id);
    const c = tekst.createTextCursorByRange(alinea.getStart());
    c.gotoEndOfParagraph(true);
    tekst.insertTextContent(c, bw, true);
  }
  function blok(alinea, id) {
    const s = soortVan(alinea);
    return { id, soort: s.soort, niveau: s.niveau, stijl: s.stijl, tekst: String(alinea.getString()) };
  }
  function ankersLeggen(doc, maak) {
    const uit = [];
    const gezien = new Set();
    for (const o of onderdelen(doc)) {
      if (o.soort === "tabel") {
        uit.push({ id: null, soort: "eenheid", eenheid: "tabel", niveau: 0, stijl: "", tekst: "" });
        continue;
      }
      let id = ankerVan(o.el);
      if (id && gezien.has(id)) id = null; // dubbel (bijvoorbeeld na kopiëren): nieuw anker
      if (!id && maak) {
        id = nieuwId();
        legAnker(doc, o.el, id);
      }
      if (id) gezien.add(id);
      uit.push(blok(o.el, id));
    }
    return uit;
  }

  // --- een blok opzoeken en vervangen -------------------------------------------
  function bladwijzer(doc, id) {
    const bws = doc.getBookmarks();
    const naam = VOORVOEGSEL + id;
    if (!bws.hasByName(naam)) throw Fout("geen-anker", "Anker " + id + " niet gevonden.");
    return bws.getByName(naam);
  }
  /** Cursor die de hele alinea van het anker omspant. */
  function alineaCursor(doc, id) {
    const tekst = doc.getText();
    const c = tekst.createTextCursorByRange(bladwijzer(doc, id).getAnchor().getStart());
    c.gotoStartOfParagraph(false);
    c.gotoEndOfParagraph(true);
    return c;
  }
  function schrijfBlok(doc, b) {
    const tekst = doc.getText();
    const c = alineaCursor(doc, b.id);
    c.setString(b.tekst);
    if (b.stijl) zet(c, "ParaStyleName", b.stijl);
    // Herstel het anker als het weg is (bij lege tekst verdwijnt de bladwijzer
    // met de tekst) of niet meer de hele alinea omspant.
    const bws = doc.getBookmarks();
    const weg = !bws.hasByName(VOORVOEGSEL + b.id);
    const bw = weg ? null : bws.getByName(VOORVOEGSEL + b.id);
    if (weg || String(bw.getAnchor().getString()) !== String(b.tekst)) {
      if (bw) tekst.removeTextContent(bw);
      const c2 = alineaCursor0(doc, c);
      const nieuw = doc.createInstance("com.sun.star.text.Bookmark");
      nieuw.setName(VOORVOEGSEL + b.id);
      tekst.insertTextContent(c2, nieuw, true);
      return { hersteld: true };
    }
    return { hersteld: false };
  }
  function alineaCursor0(doc, bij) {
    const c = doc.getText().createTextCursorByRange(bij.getStart());
    c.gotoStartOfParagraph(false);
    c.gotoEndOfParagraph(true);
    return c;
  }

  // --- grendel --------------------------------------------------------------
  function vergrendel(doc, id, wie) {
    const secties = doc.getTextSections();
    const naam = GRENDEL + id;
    if (secties.hasByName(naam)) return { al: true };
    const s = doc.createInstance("com.sun.star.text.TextSection");
    s.setName(naam);
    const c = alineaCursor(doc, id);
    doc.getText().insertTextContent(c, s, true);
    zet(s, "IsProtected", true);
    return { al: false, door: wie || null };
  }
  function ontgrendel(doc, id) {
    const secties = doc.getTextSections();
    const naam = GRENDEL + id;
    if (!secties.hasByName(naam)) return { was: false };
    const s = secties.getByName(naam);
    zet(s, "IsProtected", false);
    s.dispose();
    return { was: true };
  }
  function grendels(doc) {
    const uit = [];
    for (const naam of Array.from(doc.getTextSections().getElementNames())) {
      if (String(naam).startsWith(GRENDEL)) uit.push(String(naam).slice(GRENDEL.length));
    }
    return uit;
  }

  // --- cursor ---------------------------------------------------------------
  function viewCursor(doc) {
    return doc.getCurrentController().getViewCursor();
  }
  function cursor(doc) {
    const vc = viewCursor(doc);
    const tekst = doc.getText();
    const c = tekst.createTextCursorByRange(vc.getStart());
    c.gotoStartOfParagraph(true);
    const kolom = String(c.getString()).length;
    for (const o of onderdelen(doc)) {
      if (o.soort !== "alinea") continue;
      if (tekst.compareRegionStarts(o.el, vc.getStart()) >= 0 && tekst.compareRegionEnds(o.el, vc.getStart()) <= 0) {
        return { id: ankerVan(o.el), kolom };
      }
    }
    return null;
  }
  function zetCursor(doc, id, kolom) {
    const c = doc.getText().createTextCursorByRange(bladwijzer(doc, id).getAnchor().getStart());
    c.gotoStartOfParagraph(false);
    c.goRight(kolom || 0, false);
    viewCursor(doc).gotoRange(c, false);
  }

  // --- vingerafdruk (FNV-1a; in de dienst sha256) ------------------------------
  // Op soort en niveau, niet op de stijlnaam: die verschilt per editor en taal.
  function vingerafdruk(b) {
    const s = b.soort + ":" + b.niveau + "\u0001" + b.tekst.replace(/\s+/g, " ").trim();
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return ("0000000" + h.toString(16)).slice(-8);
  }

  try {
    const doc = document_();
    switch (opdracht) {
      case "ankers-leggen":
        return { ok: true, waarde: ankersLeggen(doc, true) };
      case "blokken":
        return { ok: true, waarde: ankersLeggen(doc, false) };
      case "schrijf-blok":
        return { ok: true, waarde: schrijfBlok(doc, a) };
      case "vergrendel":
        return { ok: true, waarde: vergrendel(doc, a.id, a.wie) };
      case "ontgrendel":
        return { ok: true, waarde: ontgrendel(doc, a.id) };
      case "grendels":
        return { ok: true, waarde: grendels(doc) };
      case "cursor":
        return { ok: true, waarde: cursor(doc) };
      case "zet-cursor":
        zetCursor(doc, a.id, a.kolom);
        return { ok: true, waarde: null };
      case "vingerafdrukken":
        return { ok: true, waarde: ankersLeggen(doc, false).filter((b) => b.id).map((b) => ({ id: b.id, v: vingerafdruk(b) })) };
      default:
        return { ok: false, fout: "niet-uitvoerbaar", melding: "Onbekende opdracht: " + opdracht };
    }
  } catch (e) {
    return { ok: false, fout: e.oaSoort || "intern", melding: String(e && e.message ? e.message : e) };
  }
}
