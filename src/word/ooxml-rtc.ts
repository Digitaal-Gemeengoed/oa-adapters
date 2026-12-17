/**
 * Samen bewerken in Word: alinea's lezen en bewerken via hun OOXML.
 *
 * Office.js kan een alinea niet "vanaf teken 12" bewerken. Daarom leest de
 * WordAdapter de OOXML van een alinea, voert de bewerkingen (opmaak.ts) uit op
 * de runs, en zet het resultaat terug. Elke run houdt daarbij zijn eigen
 * opmaak (w:rPr): wat het model niet kent (lettertype, kleur, markering)
 * blijft staan. Bladwijzers, velden, afbeeldingen en andere dingen zonder
 * tekst blijven op hun plek als "object".
 *
 * Zuiver: werkt met elke DOM (DOMParser in de browser, @xmldom in de toetsen).
 */
import type { RtcBlok } from "../samenwerken/adapter.js";
import { normaliseer, schoon, type Bewerking, type Kenmerken, type Stuk } from "../samenwerken/opmaak.js";

export const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
export const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PKG = "http://schemas.microsoft.com/office/2006/xmlPackage";
const REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const LINK_TYPE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink";
export const VOORVOEGSEL = "_oa_";
const GRENDEL = "_oa_grendel_";

export interface Dom {
  parser: { parseFromString(s: string, type: string): Document };
  serializer: { serializeToString(n: Node): string };
}

/** Eén teken met zijn opmaak, of een object zonder tekst (bladwijzer, veld, afbeelding …). */
type Item = { k: "t"; c: string; rPr: string; link: string | null } | { k: "o"; xml: string; begin?: boolean; eind?: boolean };

export interface WAlinea {
  /** Bladwijzers _oa_ die in deze alinea beginnen. */
  ankers: string[];
  tabel: false;
  stijlId: string;
  stijlNaam: string;
  lijst: boolean;
  items: Item[];
  /** De w:pPr van de alinea, ongewijzigd. */
  pPr: string;
}

export interface Pakket {
  /** De alinea's op het hoogste niveau (ook in een inhoudsbesturingselement); een tabel als { tabel: true }. */
  alineas: (WAlinea | { tabel: true })[];
  stijlen: Map<string, string>;
}

const el = (n: Node | null): n is Element => !!n && n.nodeType === 1;
const kinderen = (e: Element): Element[] => Array.from(e.childNodes).filter(el) as Element[];
const isW = (e: Element, naam: string) => e.namespaceURI === W && e.localName === naam;
const wAttr = (e: Element, naam: string) => e.getAttributeNS(W, naam) ?? e.getAttribute(`w:${naam}`);

function zoekPart(doc: Document, naam: string): Element | null {
  for (const part of Array.from(doc.getElementsByTagNameNS(PKG, "part"))) {
    const n = part.getAttributeNS(PKG, "name") ?? part.getAttribute("pkg:name");
    if (n === naam) {
      const data = kinderen(part).find((x) => x.localName === "xmlData");
      return data ? (kinderen(data)[0] ?? null) : null;
    }
  }
  return null;
}

/** Een flat-OPC-pakket (zoals getOoxml() het geeft) lezen. */
export function leesPakket(xml: string, dom: Dom): Pakket {
  const doc = dom.parser.parseFromString(xml, "application/xml");
  const document = zoekPart(doc, "/word/document.xml") ?? doc.documentElement;
  const stijlen = new Map<string, string>();
  const st = zoekPart(doc, "/word/styles.xml");
  if (st) {
    for (const s of Array.from(st.getElementsByTagNameNS(W, "style"))) {
      const id = wAttr(s, "styleId");
      const naam = kinderen(s).find((x) => isW(x, "name"));
      if (id) stijlen.set(id, (naam && wAttr(naam, "val")) || id);
    }
  }
  const links = new Map<string, string>();
  const rels = zoekPart(doc, "/word/_rels/document.xml.rels");
  if (rels) for (const r of Array.from(rels.getElementsByTagNameNS(REL, "Relationship"))) links.set(r.getAttribute("Id")!, r.getAttribute("Target")!);
  const body = document.getElementsByTagNameNS(W, "body")[0];
  const alineas: Pakket["alineas"] = [];
  const loop = (ouder: Element) => {
    for (const k of kinderen(ouder)) {
      if (isW(k, "p")) alineas.push(leesAlinea(k, stijlen, links, dom));
      else if (isW(k, "tbl")) alineas.push({ tabel: true });
      else if (isW(k, "sdt")) {
        const inhoud = kinderen(k).find((x) => isW(x, "sdtContent"));
        if (inhoud) loop(inhoud);
      }
    }
  };
  if (body) loop(body);
  return { alineas, stijlen };
}

function leesAlinea(p: Element, stijlen: Map<string, string>, links: Map<string, string>, dom: Dom): WAlinea {
  const items: Item[] = [];
  const ankers: string[] = [];
  let pPr = "";
  let stijlId = "";
  let lijst = false;
  const ser = (n: Node) => dom.serializer.serializeToString(n);

  const loop = (ouder: Element, link: string | null) => {
    for (const k of kinderen(ouder)) {
      if (isW(k, "pPr")) {
        pPr = ser(k);
        const ps = kinderen(k).find((x) => isW(x, "pStyle"));
        stijlId = ps ? (wAttr(ps, "val") ?? "") : "";
        lijst = kinderen(k).some((x) => isW(x, "numPr"));
      } else if (isW(k, "r")) leesRun(k, link);
      else if (isW(k, "hyperlink")) {
        const id = k.getAttributeNS(R, "id") ?? k.getAttribute("r:id");
        const anker = wAttr(k, "anchor");
        loop(k, id ? (links.get(id) ?? null) : anker ? `#${anker}` : null);
      } else if (isW(k, "ins") || isW(k, "smartTag") || isW(k, "customXml") || isW(k, "fldSimple")) loop(k, link);
      else if (isW(k, "sdt")) {
        const inhoud = kinderen(k).find((x) => isW(x, "sdtContent"));
        if (inhoud) loop(inhoud, link);
      } else {
        if (isW(k, "bookmarkStart")) {
          const naam = wAttr(k, "name") ?? "";
          if (naam.startsWith(VOORVOEGSEL) && !naam.startsWith(GRENDEL)) ankers.push(naam.slice(VOORVOEGSEL.length));
          items.push({ k: "o", xml: ser(k), begin: true });
        } else if (isW(k, "bookmarkEnd")) items.push({ k: "o", xml: ser(k), eind: true });
        else items.push({ k: "o", xml: ser(k) }); // w:del, opmerkingen, proofErr …
      }
    }
  };
  const leesRun = (r: Element, link: string | null) => {
    const rPrEl = kinderen(r).find((x) => isW(x, "rPr"));
    const rPr = rPrEl ? ser(rPrEl) : "";
    for (const k of kinderen(r)) {
      if (isW(k, "rPr")) continue;
      if (isW(k, "t")) for (const c of k.textContent ?? "") items.push({ k: "t", c, rPr, link });
      else if (isW(k, "tab")) items.push({ k: "t", c: "\t", rPr, link });
      else if (isW(k, "br") && !wAttr(k, "type")) items.push({ k: "t", c: "\n", rPr, link });
      else items.push({ k: "o", xml: `<w:r xmlns:w="${W}">${rPr}${ser(k)}</w:r>` }); // afbeelding, veld, voetnoot …
    }
  };
  loop(p, null);
  return { ankers, tabel: false, stijlId, stijlNaam: stijlen.get(stijlId) ?? stijlId, lijst, items, pPr };
}

// --- opmaak in w:rPr --------------------------------------------------------------

/** De volgorde van w:rPr (CT_RPr); Word is daar streng in. */
const RPR_VOLGORDE = [
  "rStyle", "rFonts", "b", "bCs", "i", "iCs", "caps", "smallCaps", "strike", "dstrike", "outline", "shadow", "emboss", "imprint",
  "noProof", "snapToGrid", "vanish", "webHidden", "color", "spacing", "w", "kern", "position", "sz", "szCs", "highlight", "u",
  "effect", "bdr", "shd", "fitText", "vertAlign", "rtl", "cs", "em", "lang", "eastAsianLayout", "specVanish", "oMath",
];
const aan = (e: Element | undefined) => !!e && !/^(0|false|off|none)$/.test(wAttr(e, "val") ?? "");

const kenmerkCache = new Map<string, Kenmerken>();
function kenmerkenVan(rPr: string, link: string | null, dom: Dom): Kenmerken {
  const sleutel = rPr + "\u0001" + (link ?? "");
  const al = kenmerkCache.get(sleutel);
  if (al) return al;
  const a: Kenmerken = {};
  if (rPr) {
    const e = dom.parser.parseFromString(rPr, "application/xml").documentElement;
    const k = (n: string) => kinderen(e).find((x) => isW(x, n));
    if (aan(k("b"))) a.b = true;
    if (aan(k("i"))) a.i = true;
    if (aan(k("u"))) a.u = true;
    if (aan(k("strike")) || aan(k("dstrike"))) a.s = true;
    const v = k("vertAlign");
    if (v && wAttr(v, "val") === "superscript") a.sup = true;
    if (v && wAttr(v, "val") === "subscript") a.sub = true;
  }
  if (link) a.link = link;
  const uit = schoon(a);
  if (kenmerkCache.size > 2000) kenmerkCache.clear();
  kenmerkCache.set(sleutel, uit);
  return uit;
}

/** Een w:rPr met precies deze kenmerken; de rest (lettertype, kleur …) blijft. */
export function zetKenmerken(rPr: string, a: Kenmerken, dom: Dom): string {
  const doc = dom.parser.parseFromString(rPr || `<w:rPr xmlns:w="${W}"/>`, "application/xml");
  const e = doc.documentElement;
  for (const k of kinderen(e)) {
    if (["b", "i", "u", "strike", "dstrike", "vertAlign"].includes(k.localName!) && k.namespaceURI === W) e.removeChild(k);
    // Zonder link ook de stijl van een link weg; met link de stijl erbij (zoals Word doet).
    if (isW(k, "rStyle") && wAttr(k, "val") === "Hyperlink" && !a.link) e.removeChild(k);
  }
  const voeg = (naam: string, val?: string) => {
    const n = doc.createElementNS(W, "w:" + naam);
    if (val !== undefined) n.setAttributeNS(W, "w:val", val);
    const i = RPR_VOLGORDE.indexOf(naam);
    const na = kinderen(e).find((x) => x.namespaceURI === W && RPR_VOLGORDE.indexOf(x.localName!) > i);
    e.insertBefore(n, na ?? null);
  };
  if (a.link && !kinderen(e).some((x) => isW(x, "rStyle"))) voeg("rStyle", "Hyperlink");
  if (a.b) voeg("b");
  if (a.i) voeg("i");
  if (a.s) voeg("strike");
  if (a.u) voeg("u", "single");
  if (a.sup) voeg("vertAlign", "superscript");
  else if (a.sub) voeg("vertAlign", "subscript");
  return kinderen(e).length ? dom.serializer.serializeToString(e) : "";
}

// --- lezen als blok ---------------------------------------------------------------

const GEDEELD: Record<string, string> = {
  normal: "standaard", "body text": "platte-tekst", title: "titel", subtitle: "ondertitel", quote: "citaat",
  "list bullet": "lijst-opsomming", "list number": "lijst-nummering", "list paragraph": "lijstalinea", caption: "bijschrift",
};

/** De gedeelde naam (zoals oa_rtc.py en kit-rtc.js) van een stijlnaam uit styles.xml. */
export function naarGedeeld(naam: string): string {
  const k = naam.trim().toLowerCase();
  const m = /^heading (\d+)$/.exec(k);
  if (m) return `kop${Number(m[1])}`;
  return GEDEELD[k] ?? (naam ? `eigen:${naam}` : "standaard");
}

export function tekstVan(a: WAlinea): string {
  return a.items.map((x) => (x.k === "t" ? x.c : "")).join("");
}

export function stukkenVan(a: WAlinea, dom: Dom): Stuk[] {
  return normaliseer(a.items.filter((x): x is Extract<Item, { k: "t" }> => x.k === "t").map((x) => ({ t: x.c, a: kenmerkenVan(x.rPr, x.link, dom) })));
}

export function blokVan(a: WAlinea, id: string | null, dom: Dom): RtcBlok {
  const gedeeld = naarGedeeld(a.stijlNaam);
  const kop = /^kop(\d+)$/.exec(gedeeld);
  const soort = kop ? "kop" : a.lijst || gedeeld.startsWith("lijst") ? "lijst" : "alinea";
  return { id, soort, niveau: kop ? Math.min(Number(kop[1]), 6) : soort === "lijst" ? 1 : 0, stijl: gedeeld, tekst: tekstVan(a), stukken: stukkenVan(a, dom) };
}

// --- bewerken en schrijven ------------------------------------------------------------

/** De bewerkingen uitvoeren op de items van een alinea (tekst en opmaak). */
export function pasToeOpItems(a: WAlinea, bw: Bewerking[], dom: Dom): WAlinea {
  const items = [...a.items];
  const tekenIndex = (pos: number) => {
    // De plek in items van teken nr. pos (of het einde).
    let n = 0;
    for (let i = 0; i < items.length; i++) {
      if (items[i]!.k !== "t") continue;
      if (n === pos) return i;
      n++;
    }
    return -1;
  };
  for (const x of bw) {
    if (x.soort === "weg") {
      for (let k = 0; k < x.n; k++) {
        const i = tekenIndex(x.pos);
        if (i >= 0) items.splice(i, 1);
      }
    } else if (x.soort === "erbij") {
      // Na het teken ervoor (zelfde run); aan het begin voor het eerste teken; in een
      // lege alinea na de bladwijzers die beginnen, voor die die eindigen.
      let plek: number;
      let basis = "";
      let i = x.pos > 0 ? tekenIndex(x.pos - 1) : -1;
      if (i >= 0) {
        plek = i + 1;
        basis = (items[i] as Extract<Item, { k: "t" }>).rPr;
      } else {
        i = tekenIndex(0);
        if (i >= 0) {
          plek = i;
          basis = (items[i] as Extract<Item, { k: "t" }>).rPr;
        } else {
          plek = items.findIndex((y) => y.k === "o" && y.eind);
          if (plek < 0) plek = items.length;
        }
      }
      const rPr = zetKenmerken(basis, x.a, dom);
      items.splice(plek, 0, ...[...x.tekst].flatMap((c) => c.split("")).map((c) => ({ k: "t" as const, c, rPr, link: x.a.link ?? null })));
    } else {
      for (let k = x.pos; k < x.pos + x.n; k++) {
        const i = tekenIndex(k);
        if (i < 0) break;
        const t = items[i] as Extract<Item, { k: "t" }>;
        items[i] = { ...t, rPr: zetKenmerken(t.rPr, x.a, dom), link: x.a.link ?? null };
      }
    }
  }
  return { ...a, items };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * De alinea als w:p, met links als w:hyperlink. Geeft ook de relaties voor de
 * links (in het pakket mee te sturen).
 */
export function alineaXml(a: WAlinea): { xml: string; links: { id: string; doel: string }[] } {
  const links: { id: string; doel: string }[] = [];
  const linkId = (doel: string) => {
    let l = links.find((x) => x.doel === doel);
    if (!l) links.push((l = { id: `oaLink${links.length + 1}`, doel }));
    return l.id;
  };
  let uit = "";
  let i = 0;
  const its = a.items;
  const run = (rPr: string, tekst: string) => {
    let inhoud = "";
    for (const stuk of tekst.split(/(\t|\n)/)) {
      if (stuk === "\t") inhoud += "<w:tab/>";
      else if (stuk === "\n") inhoud += "<w:br/>";
      else if (stuk) inhoud += `<w:t xml:space="preserve">${esc(stuk)}</w:t>`;
    }
    return `<w:r>${rPr}${inhoud}</w:r>`;
  };
  while (i < its.length) {
    const x = its[i]!;
    if (x.k === "o") {
      uit += x.xml;
      i++;
      continue;
    }
    // Aaneengesloten tekens met dezelfde link; daarbinnen runs per rPr.
    const link = x.link;
    let binnen = "";
    while (i < its.length && its[i]!.k === "t" && (its[i] as Extract<Item, { k: "t" }>).link === link) {
      const rPr = (its[i] as Extract<Item, { k: "t" }>).rPr;
      let tekst = "";
      while (i < its.length && its[i]!.k === "t" && (its[i] as Extract<Item, { k: "t" }>).link === link && (its[i] as Extract<Item, { k: "t" }>).rPr === rPr) {
        tekst += (its[i] as Extract<Item, { k: "t" }>).c;
        i++;
      }
      binnen += run(rPr, tekst);
    }
    uit += link ? (link.startsWith("#") ? `<w:hyperlink w:anchor="${esc(link.slice(1))}">${binnen}</w:hyperlink>` : `<w:hyperlink r:id="${linkId(link)}">${binnen}</w:hyperlink>`) : binnen;
  }
  // Namespaces in de geserialiseerde stukken (xmlns:w op elk element) zijn geldig XML; Word leest ze.
  return { xml: `<w:p xmlns:w="${W}" xmlns:r="${R}">${a.pPr}${uit}</w:p>`, links };
}

/** Een nieuwe alinea uit stukken, met een bladwijzer _oa_<id> om de tekst. */
export function nieuweAlinea(id: string, stukken: Stuk[], dom: Dom): WAlinea {
  const items: Item[] = [{ k: "o", xml: `<w:bookmarkStart xmlns:w="${W}" w:id="${bladwijzerNummer(id)}" w:name="${VOORVOEGSEL}${id}"/>`, begin: true }];
  for (const s of stukken) {
    const rPr = zetKenmerken("", s.a ?? {}, dom);
    for (const c of s.t) items.push({ k: "t", c, rPr, link: s.a?.link ?? null });
  }
  items.push({ k: "o", xml: `<w:bookmarkEnd xmlns:w="${W}" w:id="${bladwijzerNummer(id)}"/>`, eind: true });
  return { ankers: [id], tabel: false, stijlId: "", stijlNaam: "", lijst: false, items, pPr: "" };
}

/** Een getal voor w:id van een bladwijzer, uit het anker (Word maakt het bij invoegen opnieuw uniek). */
function bladwijzerNummer(id: string): number {
  let h = 7;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 900000;
  return 100000 + h;
}

/** Een flat-OPC-pakket met één alinea, voor insertOoxml. */
export function pakketMet(p: { xml: string; links: { id: string; doel: string }[] }): string {
  const rels = p.links.map((l) => `<Relationship Id="${l.id}" Type="${LINK_TYPE}" Target="${esc(l.doel)}" TargetMode="External"/>`).join("");
  return (
    `<pkg:package xmlns:pkg="${PKG}">` +
    `<pkg:part pkg:name="/_rels/.rels" pkg:contentType="application/vnd.openxmlformats-package.relationships+xml"><pkg:xmlData>` +
    `<Relationships xmlns="${REL}"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>` +
    `</pkg:xmlData></pkg:part>` +
    `<pkg:part pkg:name="/word/_rels/document.xml.rels" pkg:contentType="application/vnd.openxmlformats-package.relationships+xml"><pkg:xmlData>` +
    `<Relationships xmlns="${REL}">${rels}</Relationships></pkg:xmlData></pkg:part>` +
    `<pkg:part pkg:name="/word/document.xml" pkg:contentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"><pkg:xmlData>` +
    `<w:document xmlns:w="${W}" xmlns:r="${R}"><w:body>${p.xml}</w:body></w:document></pkg:xmlData></pkg:part>` +
    `</pkg:package>`
  );
}
