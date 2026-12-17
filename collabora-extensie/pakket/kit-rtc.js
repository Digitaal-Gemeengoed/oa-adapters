/*
 * Samen bewerken (RTC 0.1) in Collabora Online: ankers, blokken, grendels en
 * cursor in Writer, via UNO. Dezelfde werking als
 * libreoffice-extensie/pythonpath/oa_rtc.py; de toetsen zijn ook dezelfde
 * (collabora-extensie/test/test_kit_rtc.py draait test_rtc.py hierop).
 *
 * Zoals kit.js draait dit in het kit-proces van Collabora (QuickJS, JS-UNO)
 * via cool.callRemote, en in de test in QuickJS met een brug naar PyUNO.
 * Alles staat in één functie: ze mag niets van buiten gebruiken.
 *
 * - Een anker is een bladwijzer "_oa_<id>" die precies één alinea omspant.
 * - Een grendel is een beveiligde sectie "_oa_grendel_<id>" om die alinea.
 *
 * Antwoord: { ok: true, waarde } of { ok: false, fout, melding }.
 */
// eslint-disable-next-line no-unused-vars
function oaRtc(opdracht, a) {
  const VOORVOEGSEL = "_oa_";
  const GRENDEL = "_oa_grendel_";
  const ALINEA_EINDE = 0; // com.sun.star.text.ControlCharacter.PARAGRAPH_BREAK

  // --- alineastijlen in de gedeelde naam (zelfde tabel als oa_rtc.py) ---------------
  const GEDEELD = {
    Standard: "standaard", "Default Paragraph Style": "standaard", Normal: "standaard",
    "Text Body": "platte-tekst", "Text body": "platte-tekst", "Body Text": "platte-tekst",
    Title: "titel", Subtitle: "ondertitel", Quotations: "citaat", Quote: "citaat",
    "List Bullet": "lijst-opsomming", "List Number": "lijst-nummering", "List Paragraph": "lijstalinea",
    Caption: "bijschrift", Heading: "kop",
  };
  const EIGEN = {
    standaard: ["Standard"], "platte-tekst": ["Body Text", "Text Body", "Text body"], titel: ["Title"], ondertitel: ["Subtitle"],
    citaat: ["Quotations", "Quote"], "lijst-opsomming": ["List Bullet"], "lijst-nummering": ["List Number"],
    lijstalinea: ["List Paragraph"], bijschrift: ["Caption"], kop: ["Heading"],
  };
  function naarGedeeld(naam) {
    naam = String(naam || "");
    const m = /^Heading (\d+)$/.exec(naam);
    if (m) return "kop" + Number(m[1]);
    if (Object.prototype.hasOwnProperty.call(GEDEELD, naam)) return GEDEELD[naam];
    return naam ? "eigen:" + naam : "standaard";
  }
  function kandidaten(gedeeld) {
    gedeeld = String(gedeeld || "");
    if (gedeeld.startsWith("eigen:")) return [gedeeld.slice(6)];
    const m = /^kop(\d+)$/.exec(gedeeld);
    if (m) return ["Heading " + Number(m[1])];
    return EIGEN[gedeeld] || (gedeeld ? [gedeeld] : []);
  }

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

  function document_() {
    const desktop = uno.idl.com.sun.star.frame.Desktop.create(uno.componentContext);
    const frame = desktop.getCurrentFrame();
    if (!frame) throw Fout("intern", "Geen document gevonden.");
    return frame.getController().getModel();
  }

  // --- hulp ---------------------------------------------------------------------
  function nieuwId() {
    const tekens = "abcdefghijklmnopqrstuvwxyz0123456789";
    let s = "";
    for (let i = 0; i < 8; i++) s += tekens[Math.floor(Math.random() * tekens.length)];
    return s;
  }
  function* alineas(doc) {
    for (const el of alle(doc.getText().createEnumeration())) {
      if (el.supportsService("com.sun.star.text.Paragraph")) yield el;
    }
  }
  function ankerVan(alinea) {
    for (const stuk of alle(alinea.createEnumeration())) {
      if (p(stuk, "TextPortionType") !== "Bookmark" || !p(stuk, "IsStart")) continue;
      const naam = String(p(stuk, "Bookmark").getName());
      if (naam.startsWith(VOORVOEGSEL) && !naam.startsWith(GRENDEL)) return naam.slice(VOORVOEGSEL.length);
    }
    return null;
  }
  function soortVan(alinea) {
    const stijl = String(p(alinea, "ParaStyleName") || "");
    const niveau = Number(p(alinea, "OutlineLevel") || 0);
    if (niveau > 0) return { soort: "kop", niveau: Math.min(niveau, 6), stijl };
    if (String(p(alinea, "NumberingStyleName") || "") && p(alinea, "NumberingIsNumber"))
      return { soort: "lijst", niveau: Number(p(alinea, "NumberingLevel") || 0) + 1, stijl };
    return { soort: "alinea", niveau: 0, stijl };
  }
  function blok(alinea, id) {
    const s = soortVan(alinea);
    const tekst = String(alinea.getString());
    const b = { id, soort: s.soort, niveau: s.niveau, stijl: naarGedeeld(s.stijl), tekst };
    const stukken = leesStukken(alinea);
    if (stukken && stukken.map((x) => x.t).join("") === tekst) b.stukken = stukken;
    return b;
  }

  // --- directe opmaak in de tekst (zoals oa_rtc.py en opmaak.ts) ----------------------
  function direct(obj, naam) {
    try {
      return /DIRECT_VALUE/.test(String(obj.getPropertyState(naam)));
    } catch (e) {
      return false;
    }
  }
  function enumNaam(v) {
    return String(v && typeof v === "object" && "value" in v ? v.value : v);
  }
  function kenmerkenVan(obj) {
    const a = {};
    if (direct(obj, "CharWeight") && Number(p(obj, "CharWeight")) >= 150) a.b = true;
    if (direct(obj, "CharPosture") && !/^(NONE|DONTKNOW|0)$/.test(enumNaam(p(obj, "CharPosture")))) a.i = true;
    if (direct(obj, "CharUnderline") && ![0, 18].includes(Number(p(obj, "CharUnderline")))) a.u = true;
    if (direct(obj, "CharStrikeout") && ![0, 3].includes(Number(p(obj, "CharStrikeout")))) a.s = true;
    if (direct(obj, "CharEscapement")) {
      const e = Number(p(obj, "CharEscapement"));
      if (e > 0) a.sup = true;
      else if (e < 0) a.sub = true;
    }
    let url = "";
    try {
      url = String(p(obj, "HyperLinkURL") || "");
    } catch (e) {
      url = "";
    }
    if (url) a.link = url;
    return a;
  }
  const zelfde = (x, y) => JSON.stringify(x || {}) === JSON.stringify(y || {});
  function leesStukken(alinea) {
    const uit = [];
    try {
      for (const stuk of alle(alinea.createEnumeration())) {
        const t = String(stuk.getString());
        if (!t) continue;
        const a = p(stuk, "TextPortionType") === "Text" ? kenmerkenVan(stuk) : {};
        const vorige = uit[uit.length - 1];
        if (vorige && zelfde(vorige.a, a)) vorige.t += t;
        else uit.push(Object.keys(a).length ? { t, a } : { t });
      }
    } catch (e) {
      return null;
    }
    return uit;
  }
  /** Precies deze kenmerken op het bereik: wat er niet bij staat, terug naar de stijl. */
  function zetKenmerken(c, a) {
    a = a || {};
    const naarStijl = (naam) => {
      try {
        c.setPropertyToDefault(naam);
      } catch (e) {
        /* niet te zetten */
      }
    };
    const zetOf = (naam, waarde) => (waarde === null ? naarStijl(naam) : zet(c, naam, waarde));
    zetOf("CharWeight", a.b ? 150 : null);
    zetOf("CharPosture", a.i ? uno.idl.com.sun.star.awt.FontSlant.ITALIC : null);
    zetOf("CharUnderline", a.u ? 1 : null);
    zetOf("CharStrikeout", a.s ? 1 : null);
    if (a.sup || a.sub) {
      zetOf("CharEscapement", a.sup ? 33 : -33);
      zetOf("CharEscapementHeight", 58);
    } else {
      zetOf("CharEscapement", null);
      zetOf("CharEscapementHeight", null);
    }
    if (a.link) zetOf("HyperLinkURL", a.link);
    else ["HyperLinkURL", "HyperLinkName", "HyperLinkTarget"].forEach(naarStijl);
  }
  /** De stukken van het blok als opmaak op de (net geschreven) alinea. */
  function zetOpmaak(doc, bereik, b) {
    const tekst = doc.getText();
    let pos = 0;
    for (const st of b.stukken || [{ t: b.tekst || "" }]) {
      const n = st.t.length;
      const c = tekst.createTextCursorByRange(bereik.getStart());
      c.gotoStartOfParagraph(false);
      if (pos) c.goRight(pos, false);
      if (n) {
        c.goRight(n, true);
        zetKenmerken(c, st.a);
      }
      pos += n;
    }
  }
  function alineaBij(bereik) {
    for (const el of alle(bereik.createEnumeration())) {
      if (el.supportsService("com.sun.star.text.Paragraph")) return el;
    }
    throw Fout("niet-uitvoerbaar", "Geen alinea bij dit anker.");
  }
  function pasToe(doc, id, bewerkingen, b) {
    return metGrendelOpen(doc, id, function () {
      const tekst = doc.getText();
      const al = alineaBij(alineaCursor(doc, id));
      const op = (pos, n) => {
        const c = tekst.createTextCursorByRange(al.getStart());
        if (pos) c.goRight(pos, false);
        if (n) c.goRight(n, true);
        return c;
      };
      for (const x of bewerkingen || []) {
        if (x.soort === "weg") op(x.pos, x.n).setString("");
        else if (x.soort === "erbij") {
          tekst.insertString(op(x.pos, 0), x.tekst, false);
          zetKenmerken(op(x.pos, x.tekst.length), x.a);
        } else if (x.soort === "opmaak") zetKenmerken(op(x.pos, x.n), x.a);
      }
      const c = cursorOm(doc, al.getStart());
      zetStijl(doc, c, b);
      if (!kloptAnker(doc, id, c.getString())) zetAnker(doc, c, id);
      return {};
    });
  }
  function cursorOm(doc, bereik) {
    const c = doc.getText().createTextCursorByRange(bereik.getStart());
    c.gotoStartOfParagraph(false);
    c.gotoEndOfParagraph(true);
    return c;
  }
  function bladwijzer(doc, id) {
    const bws = doc.getBookmarks();
    if (!bws.hasByName(VOORVOEGSEL + id)) throw Fout("niet-uitvoerbaar", "Anker " + id + " niet gevonden.");
    return bws.getByName(VOORVOEGSEL + id);
  }
  function alineaCursor(doc, id) {
    return cursorOm(doc, bladwijzer(doc, id).getAnchor());
  }
  function zetAnker(doc, bereik, id) {
    const bws = doc.getBookmarks();
    const tekst = doc.getText();
    if (bws.hasByName(VOORVOEGSEL + id)) tekst.removeTextContent(bws.getByName(VOORVOEGSEL + id));
    const bw = doc.createInstance("com.sun.star.text.Bookmark");
    bw.setName(VOORVOEGSEL + id);
    tekst.insertTextContent(cursorOm(doc, bereik), bw, true);
  }
  function kloptAnker(doc, id, alineaTekst) {
    const bws = doc.getBookmarks();
    if (!bws.hasByName(VOORVOEGSEL + id)) return false;
    return String(bws.getByName(VOORVOEGSEL + id).getAnchor().getString()) === String(alineaTekst);
  }
  function niveauVanStijl(stijlen, naam) {
    try {
      return Number(p(stijlen.getByName(naam), "OutlineLevel") || 0);
    } catch (e) {
      return 0;
    }
  }
  /** Stijl uit het model, of de eigen stijl voor die soort (stijlnamen verschillen per editor). */
  function zetStijl(doc, c, b) {
    const nu = soortVan(c);
    const stijlen = doc.getStyleFamilies().getByName("ParagraphStyles");
    if (b.stijl && naarGedeeld(nu.stijl) === b.stijl) return;
    for (const naam of kandidaten(b.stijl)) {
      if (stijlen.hasByName(naam)) {
        zet(c, "ParaStyleName", naam);
        return;
      }
    }
    if (nu.soort === (b.soort || "alinea") && nu.niveau === Number(b.niveau || 0)) return;
    const gewenst = "";
    let kandidaat;
    if (b.soort === "kop")
      kandidaat = gewenst && stijlen.hasByName(gewenst) && niveauVanStijl(stijlen, gewenst) === Number(b.niveau) ? gewenst : "Heading " + Number(b.niveau);
    else if (b.soort === "lijst") kandidaat = gewenst && stijlen.hasByName(gewenst) ? gewenst : "List Bullet";
    else kandidaat = gewenst && stijlen.hasByName(gewenst) && niveauVanStijl(stijlen, gewenst) === 0 ? gewenst : "Standard";
    if (stijlen.hasByName(kandidaat)) zet(c, "ParaStyleName", kandidaat);
  }
  function idBij(bereik) {
    for (const el of alle(bereik.createEnumeration())) {
      if (el.supportsService("com.sun.star.text.Paragraph")) return ankerVan(el);
    }
    return null;
  }

  // --- ankers en blokken ----------------------------------------------------------
  function ankersLeggen(doc, maak) {
    const uit = [];
    const gezien = new Set();
    for (const alinea of alineas(doc)) {
      let id = ankerVan(alinea);
      if (id && gezien.has(id)) id = null; // dubbel, bijvoorbeeld na kopiëren of samenvoegen
      if (!id && maak) {
        id = nieuwId();
        zetAnker(doc, alinea, id);
      }
      if (id) gezien.add(id);
      uit.push(blok(alinea, id));
    }
    return uit;
  }

  // --- schrijven --------------------------------------------------------------------
  /** Een beveiligde sectie houdt ook de API tegen: even open, schrijven, weer dicht. */
  function metGrendelOpen(doc, id, doe) {
    const secties = doc.getTextSections();
    const s = secties.hasByName(GRENDEL + id) ? secties.getByName(GRENDEL + id) : null;
    if (s && p(s, "IsProtected")) {
      zet(s, "IsProtected", false);
      try {
        return doe();
      } finally {
        zet(s, "IsProtected", true);
      }
    }
    return doe();
  }
  function schrijfBlok(doc, b) {
    return metGrendelOpen(doc, b.id, function () {
      let c = alineaCursor(doc, b.id);
      c.setString(b.tekst || "");
      c = cursorOm(doc, c);
      zetStijl(doc, c, b);
      zetOpmaak(doc, c, b);
      if (!kloptAnker(doc, b.id, c.getString())) {
        zetAnker(doc, c, b.id);
        return { hersteld: true };
      }
      return { hersteld: false };
    });
  }
  function voegIn(doc, na, b) {
    const tekst = doc.getText();
    if (na) {
      const c = alineaCursor(doc, na);
      const voor = String(c.getString());
      c.collapseToEnd();
      tekst.insertControlCharacter(c, ALINEA_EINDE, false);
      tekst.insertString(c, b.tekst || "", false);
      const nieuw = cursorOm(doc, c);
      zetStijl(doc, nieuw, b);
      zetOpmaak(doc, nieuw, b);
      zetAnker(doc, nieuw, b.id);
      const vorige = tekst.createTextCursorByRange(nieuw.getStart());
      vorige.gotoPreviousParagraph(false);
      if (!kloptAnker(doc, na, voor)) zetAnker(doc, vorige, na);
      return {};
    }
    const c = tekst.createTextCursor();
    c.gotoStart(false);
    const eerste = alineas(doc).next().value;
    const oud = eerste ? ankerVan(eerste) : null;
    tekst.insertControlCharacter(c, ALINEA_EINDE, false);
    if (oud) zetAnker(doc, c, oud);
    c.gotoPreviousParagraph(false);
    tekst.insertString(c, b.tekst || "", false);
    const nieuw = cursorOm(doc, c);
    zetStijl(doc, nieuw, b);
    zetOpmaak(doc, nieuw, b);
    zetAnker(doc, nieuw, b.id);
    return {};
  }
  function verwijder(doc, id) {
    const tekst = doc.getText();
    ontgrendel(doc, id);
    const bw = bladwijzer(doc, id);
    const c = cursorOm(doc, bw.getAnchor());
    tekst.removeTextContent(bw);
    const eind = c.getEnd();
    const start = tekst.createTextCursorByRange(c.getStart());
    if (start.gotoPreviousParagraph(false)) {
      // Van het einde van de vorige alinea tot het einde van deze: de vorige blijft zoals hij was.
      const vorigeCursor = cursorOm(doc, start);
      const vorigeId = idBij(vorigeCursor);
      const vorigeTekst = String(vorigeCursor.getString());
      start.gotoEndOfParagraph(false);
      start.gotoRange(eind, true);
      start.setString("");
      if (vorigeId && !kloptAnker(doc, vorigeId, vorigeTekst)) zetAnker(doc, start, vorigeId);
    } else {
      const volgende = tekst.createTextCursorByRange(eind);
      if (volgende.gotoNextParagraph(false)) {
        const naCursor = cursorOm(doc, volgende);
        const naId = idBij(naCursor);
        const naTekst = String(naCursor.getString());
        start.gotoRange(volgende.getStart(), true);
        start.setString("");
        if (naId && !kloptAnker(doc, naId, naTekst)) zetAnker(doc, start, naId);
      } else c.setString("");
    }
    return {};
  }

  // --- grendels --------------------------------------------------------------------
  function vergrendel(doc, id, wie) {
    const secties = doc.getTextSections();
    if (secties.hasByName(GRENDEL + id)) return { al: true };
    const s = doc.createInstance("com.sun.star.text.TextSection");
    s.setName(GRENDEL + id);
    doc.getText().insertTextContent(alineaCursor(doc, id), s, true);
    zet(s, "IsProtected", true);
    return { al: false, door: wie || null };
  }
  function ontgrendel(doc, id) {
    const secties = doc.getTextSections();
    if (!secties.hasByName(GRENDEL + id)) return { was: false };
    const s = secties.getByName(GRENDEL + id);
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

  // --- cursor ------------------------------------------------------------------------
  function cursor(doc) {
    let vc;
    try {
      vc = doc.getCurrentController().getViewCursor();
    } catch (e) {
      return null;
    }
    if (!vc) return null;
    const tekst = doc.getText();
    let c;
    try {
      c = tekst.createTextCursorByRange(vc.getStart());
    } catch (e) {
      return null; // in een tabel, kop- of voettekst
    }
    const begin = tekst.createTextCursorByRange(c.getStart());
    begin.gotoStartOfParagraph(true);
    return { id: idBij(cursorOm(doc, c)), kolom: String(begin.getString()).length };
  }
  function gaNaar(doc, id, kolom) {
    const c = doc.getText().createTextCursorByRange(bladwijzer(doc, id).getAnchor().getStart());
    c.gotoStartOfParagraph(false);
    if (kolom) c.goRight(Number(kolom), false);
    doc.getCurrentController().getViewCursor().gotoRange(c, false);
    return {};
  }

  // --- opmaakprofielen: een afdruk van de definities (zoals oa_rtc.stijl_afdruk) -----------
  const PROFIELEIGENSCHAPPEN = [
    "ParentStyle", "FollowStyle", "CharFontName", "CharHeight", "CharWeight", "CharPosture", "CharColor",
    "CharUnderline", "ParaTopMargin", "ParaBottomMargin", "ParaLeftMargin", "ParaRightMargin",
    "ParaFirstLineIndent", "ParaAdjust", "OutlineLevel", "NumberingStyleName",
  ];
  function stijlAfdruk(doc) {
    const delen = [];
    const families = doc.getStyleFamilies();
    for (const familie of ["ParagraphStyles", "CharacterStyles"]) {
      const f = families.getByName(familie);
      for (const naam of Array.from(f.getElementNames()).map(String).sort()) {
        const st = f.getByName(naam);
        try {
          if (!(st.isInUse() || st.isUserDefined())) continue;
        } catch (e) {
          /* geen XStyle: meenemen */
        }
        for (const e of PROFIELEIGENSCHAPPEN) {
          let w;
          try {
            w = p(st, e);
          } catch (x) {
            continue;
          }
          if (w === undefined) continue;
          delen.push(familie + "/" + naam + "/" + e + "=" + enumNaam(w));
        }
      }
    }
    const tekst = delen.join("\n");
    let h = 0x811c9dc5;
    for (let i = 0; i < tekst.length; i++) {
      h ^= tekst.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return ("0000000" + h.toString(16)).slice(-8) + ":" + delen.length;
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
      case "pas-toe":
        return { ok: true, waarde: pasToe(doc, a.id, a.bewerkingen, a.blok) };
      case "voeg-in":
        return { ok: true, waarde: voegIn(doc, a.na || null, a.blok) };
      case "verwijder":
        return { ok: true, waarde: verwijder(doc, a.id) };
      case "vergrendel":
        return { ok: true, waarde: vergrendel(doc, a.id, a.wie) };
      case "ontgrendel":
        return { ok: true, waarde: ontgrendel(doc, a.id) };
      case "grendels":
        return { ok: true, waarde: grendels(doc) };
      case "cursor":
        return { ok: true, waarde: cursor(doc) };
      case "ga-naar":
        return { ok: true, waarde: gaNaar(doc, a.id, a.kolom) };
      case "snelle-stand": {
        // Elke tik: het aantal alinea's en de cursor, in één aanroep.
        let aantal = 0;
        for (const _ of alineas(doc)) aantal++; // eslint-disable-line no-unused-vars
        return { ok: true, waarde: { aantal, cursor: cursor(doc) } };
      }
      case "blok": {
        const bws = doc.getBookmarks();
        if (!bws.hasByName(VOORVOEGSEL + a.id)) return { ok: true, waarde: null };
        const al = alineaBij(cursorOm(doc, bws.getByName(VOORVOEGSEL + a.id).getAnchor()));
        return { ok: true, waarde: ankerVan(al) === a.id ? blok(al, a.id) : null };
      }
      case "stijl-afdruk":
        return { ok: true, waarde: stijlAfdruk(doc) };
      case "ruim-op":
        for (const id of grendels(doc)) ontgrendel(doc, id);
        return { ok: true, waarde: null };
      default:
        return { ok: false, fout: "niet-uitvoerbaar", melding: "Onbekende opdracht: " + opdracht };
    }
  } catch (e) {
    return { ok: false, fout: e.oaSoort || "intern", melding: String(e && e.message ? e.message : e) };
  }
}
