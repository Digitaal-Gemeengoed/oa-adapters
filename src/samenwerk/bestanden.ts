/**
 * De bestanden van een samenwerkomgeving (Nextcloud, straks SharePoint),
 * bewerkt als bytes in de pagina van de assistent: tekst als html,
 * documenteigenschappen en de afdruk in het bestand. Dezelfde regels als de
 * verkenner op de eigen computer (verkenner-linux/oa_verkenner/bestanden.py),
 * zodat een stuk overal hetzelfde wordt herkend.
 *
 * Kantoorbestanden (OOXML, OpenDocument) en pdf krijgen de afdruk en de
 * eigenschappen in het bestand (pdf: incrementeel, zie pdfbestand.ts); bij
 * platte tekst staat de afdruk alleen in de metadata van de samenwerkomgeving.
 */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from "fflate";
import * as pdf from "./pdfbestand.js";

export type { Ondertekening } from "./pdfbestand.js";

export const AFDRUK = "oa-afdruk";

export type Soort = "ooxml" | "odf" | "tekst" | "pdf" | "map" | "overig";

const OOXML = new Set([".docx", ".xlsx", ".pptx", ".docm", ".xlsm", ".pptm"]);
const ODF = new Set([".odt", ".ods", ".odp"]);
const TEKST = new Set([".txt", ".md", ".csv"]);

const MEDIATYPE: Record<string, string> = {
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".odt": "application/vnd.oasis.opendocument.text",
  ".ods": "application/vnd.oasis.opendocument.spreadsheet",
  ".odp": "application/vnd.oasis.opendocument.presentation",
  ".pdf": "application/pdf",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".csv": "text/csv",
  ".html": "text/html",
  ".htm": "text/html",
};

const FORMAAT: Record<string, string> = { ".docm": "docx", ".xlsm": "xlsx", ".pptm": "pptx", ".txt": "tekst", ".md": "tekst", ".csv": "tekst", ".htm": "html", ".html": "html" };

const NS = {
  cp: "http://schemas.openxmlformats.org/package/2006/metadata/core-properties",
  dc: "http://purl.org/dc/elements/1.1/",
  dcterms: "http://purl.org/dc/terms/",
  op: "http://schemas.openxmlformats.org/officeDocument/2006/custom-properties",
  vt: "http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes",
  ct: "http://schemas.openxmlformats.org/package/2006/content-types",
  rel: "http://schemas.openxmlformats.org/package/2006/relationships",
  office: "urn:oasis:names:tc:opendocument:xmlns:office:1.0",
  meta: "urn:oasis:names:tc:opendocument:xmlns:meta:1.0",
  text: "urn:oasis:names:tc:opendocument:xmlns:text:1.0",
  w: "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
} as const;
type Voorvoegsel = keyof typeof NS;

const CUSTOM_FMTID = "{D5CDD505-2E9C-101B-9397-08002B2CF9AE}";
const CUSTOM_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties";
const CUSTOM_CT = "application/vnd.openxmlformats-officedocument.custom-properties+xml";

/** Standaardeigenschap → [OOXML core.xml, ODF meta.xml]. */
const STANDAARD: Record<string, [string, string | null]> = {
  titel: ["dc:title", "dc:title"],
  onderwerp: ["dc:subject", "dc:subject"],
  trefwoorden: ["cp:keywords", "meta:keyword"],
  auteur: ["dc:creator", "meta:initial-creator"],
  omschrijving: ["dc:description", "dc:description"],
  categorie: ["cp:category", null],
  status: ["cp:contentStatus", null],
  taal: ["dc:language", "dc:language"],
};

/** Een melding voor de medewerker; status zoals HTTP. */
export class BestandFout extends Error {
  constructor(
    readonly status: number,
    melding: string,
  ) {
    super(melding);
  }
}

export function extensie(naam: string): string {
  const i = naam.lastIndexOf(".");
  return i > 0 ? naam.slice(i).toLowerCase() : "";
}

export function soort(naam: string, isMap = false): Soort {
  if (isMap) return "map";
  const e = extensie(naam);
  if (OOXML.has(e)) return "ooxml";
  if (ODF.has(e)) return "odf";
  if (TEKST.has(e)) return "tekst";
  if (e === ".pdf") return "pdf";
  return "overig";
}

export const kantoor = (naam: string) => ["ooxml", "odf"].includes(soort(naam));
/** Kan de assistent documenteigenschappen in dit bestand lezen en schrijven? */
export const heeftEigenschappen = (naam: string) => kantoor(naam) || soort(naam) === "pdf";
export const formaat = (naam: string) => FORMAAT[extensie(naam)] ?? (extensie(naam).slice(1) || "bin");
export const mediatype = (naam: string) => MEDIATYPE[extensie(naam)] ?? "application/octet-stream";

// ---------------------------------------------------------------------------
// Zip en xml
// ---------------------------------------------------------------------------

function leesZip(data: Uint8Array): Record<string, Uint8Array> {
  try {
    return unzipSync(data);
  } catch {
    throw new BestandFout(422, "Dit bestand is beschadigd of geen geldig kantoorbestand.");
  }
}

/** De zip opnieuw, met de gewijzigde onderdelen (null: weghalen). OpenDocument: "mimetype" eerst en ongecomprimeerd. */
function schrijfZip(delen: Record<string, Uint8Array>, wijzigingen: Record<string, Uint8Array | null>): Uint8Array {
  const alles: Record<string, Uint8Array> = { ...delen };
  for (const [n, d] of Object.entries(wijzigingen)) {
    if (d === null) delete alles[n];
    else alles[n] = d;
  }
  const uit: Zippable = {};
  if (alles.mimetype) uit.mimetype = [alles.mimetype, { level: 0 }];
  for (const [naam, d] of Object.entries(alles)) if (naam !== "mimetype") uit[naam] = [d, { level: 6 }];
  return zipSync(uit);
}

function xml(data: Uint8Array | string): Document {
  const d = new DOMParser().parseFromString(typeof data === "string" ? data : strFromU8(data), "text/xml");
  if (d.getElementsByTagName("parsererror").length) throw new BestandFout(422, "Een onderdeel van het bestand is geen geldige xml.");
  return d;
}

function bytes(d: Document): Uint8Array {
  let t = new XMLSerializer().serializeToString(d);
  t = t.replace(/^<\?xml[^>]*\?>\s*/, "");
  return strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${t}`);
}

function deel(n: string): [string, string] {
  const [p, l] = n.split(":") as [Voorvoegsel, string];
  return [NS[p], l];
}

function kinderen(el: Element | Document, naam: string): Element[] {
  const [ns, l] = deel(naam);
  return Array.from(el.getElementsByTagNameNS(ns, l));
}

/** Alleen de directe kinderen met deze naam. */
function directe(el: Element, naam: string): Element[] {
  const [ns, l] = deel(naam);
  return Array.from(el.childNodes).filter((k): k is Element => k.nodeType === 1 && (k as Element).namespaceURI === ns && (k as Element).localName === l);
}

function maak(d: Document, naam: string): Element {
  const [ns] = deel(naam);
  return d.createElementNS(ns, naam);
}

const tekst = (el: Element) => (el.textContent ?? "").trim();

// ---------------------------------------------------------------------------
// Eigenschappen
// ---------------------------------------------------------------------------

export interface Eigenschappen {
  standaard: Record<string, string>;
  eigen: Record<string, string>;
}

function ooxmlEigen(delen: Record<string, Uint8Array>): Record<string, string> {
  const data = delen["docProps/custom.xml"];
  if (!data) return {};
  const uit: Record<string, string> = {};
  for (const p of kinderen(xml(data), "op:property")) {
    const n = p.getAttribute("name");
    if (n) uit[n] = p.textContent ?? "";
  }
  return uit;
}

function odfMeta(delen: Record<string, Uint8Array>): Document {
  const data = delen["meta.xml"];
  if (data) return xml(data);
  return xml(`<office:document-meta xmlns:office="${NS.office}" xmlns:meta="${NS.meta}" xmlns:dc="${NS.dc}" office:version="1.3"><office:meta/></office:document-meta>`);
}

function odfMetaEl(d: Document): Element {
  return kinderen(d, "office:meta")[0] ?? d.documentElement.appendChild(maak(d, "office:meta"));
}

function odfEigen(delen: Record<string, Uint8Array>): Record<string, string> {
  const uit: Record<string, string> = {};
  for (const u of kinderen(odfMeta(delen), "meta:user-defined")) {
    const n = u.getAttributeNS(NS.meta, "name") ?? u.getAttribute("meta:name");
    if (n) uit[n] = u.textContent ?? "";
  }
  return uit;
}

function standaard(naam: string, delen: Record<string, Uint8Array>): Record<string, string> {
  const uit: Record<string, string> = {};
  if (soort(naam) === "ooxml") {
    const data = delen["docProps/core.xml"];
    if (!data) return uit;
    const d = xml(data);
    for (const [n, [ox]] of Object.entries(STANDAARD)) {
      const el = kinderen(d, ox)[0];
      if (el && tekst(el)) uit[n] = tekst(el);
    }
  } else if (soort(naam) === "odf") {
    const meta = odfMetaEl(odfMeta(delen));
    for (const [n, [, od]] of Object.entries(STANDAARD)) {
      if (!od) continue;
      if (n === "trefwoorden") {
        const w = directe(meta, od).map(tekst).filter(Boolean);
        if (w.length) uit[n] = w.join(", ");
        continue;
      }
      const el = directe(meta, od)[0] ?? (n === "auteur" ? directe(meta, "dc:creator")[0] : undefined);
      if (el && tekst(el)) uit[n] = tekst(el);
    }
  }
  return uit;
}

export function eigenschappen(naam: string, data: Uint8Array): Eigenschappen {
  if (soort(naam) === "pdf") {
    try {
      return pdf.eigenschappen(data);
    } catch {
      return { standaard: {}, eigen: {} };
    }
  }
  if (!kantoor(naam)) return { standaard: {}, eigen: {} };
  const delen = leesZip(data);
  return { standaard: standaard(naam, delen), eigen: soort(naam) === "ooxml" ? ooxmlEigen(delen) : odfEigen(delen) };
}

/** Eén eigen eigenschap zetten; null haalt haar weg. Geeft de nieuwe bytes (of dezelfde als er niets verandert). */
export function zetEigen(naam: string, data: Uint8Array, sleutel: string, waarde: string | null): Uint8Array {
  const s = soort(naam);
  if (s === "pdf") return pdfBij(data, { [sleutel === AFDRUK ? "OaAfdruk" : sleutel]: waarde });
  if (s !== "ooxml" && s !== "odf") throw new BestandFout(409, "Dit soort bestand heeft geen documenteigenschappen.");
  const delen = leesZip(data);
  if (s === "odf") {
    const d = odfMeta(delen);
    const meta = odfMetaEl(d);
    let u = directe(meta, "meta:user-defined").find((x) => (x.getAttributeNS(NS.meta, "name") ?? x.getAttribute("meta:name")) === sleutel);
    if (waarde === null) {
      if (!u) return data;
      meta.removeChild(u);
    } else {
      if (!u) {
        u = maak(d, "meta:user-defined");
        u.setAttributeNS(NS.meta, "meta:name", sleutel);
        meta.appendChild(u);
      }
      u.textContent = waarde;
    }
    return schrijfZip(delen, { "meta.xml": bytes(d) });
  }
  const bestond = !!delen["docProps/custom.xml"];
  const d = bestond ? xml(delen["docProps/custom.xml"]!) : xml(`<Properties xmlns="${NS.op}" xmlns:vt="${NS.vt}"/>`);
  const wortel = d.documentElement;
  const props = directe(wortel, "op:property");
  let p = props.find((x) => x.getAttribute("name") === sleutel);
  if (waarde === null) {
    if (!p) return data;
    wortel.removeChild(p);
  } else {
    if (!p) {
      const pid = Math.max(1, ...props.map((x) => Number(x.getAttribute("pid") ?? 1))) + 1;
      p = d.createElementNS(NS.op, "property");
      p.setAttribute("fmtid", CUSTOM_FMTID);
      p.setAttribute("pid", String(pid));
      p.setAttribute("name", sleutel);
      wortel.appendChild(p);
    }
    while (p.firstChild) p.removeChild(p.firstChild);
    const v = d.createElementNS(NS.vt, "vt:lpwstr");
    v.textContent = waarde;
    p.appendChild(v);
  }
  const wijzigingen: Record<string, Uint8Array> = { "docProps/custom.xml": bytes(d) };
  if (!bestond) {
    // Nieuw onderdeel: ook in [Content_Types].xml en _rels/.rels.
    const ct = xml(delen["[Content_Types].xml"] ?? `<Types xmlns="${NS.ct}"/>`);
    if (!directe(ct.documentElement, "ct:Override").some((o) => o.getAttribute("PartName") === "/docProps/custom.xml")) {
      const o = ct.createElementNS(NS.ct, "Override");
      o.setAttribute("PartName", "/docProps/custom.xml");
      o.setAttribute("ContentType", CUSTOM_CT);
      ct.documentElement.appendChild(o);
    }
    wijzigingen["[Content_Types].xml"] = bytes(ct);
    const rels = xml(delen["_rels/.rels"] ?? `<Relationships xmlns="${NS.rel}"/>`);
    const alle = directe(rels.documentElement, "rel:Relationship");
    if (!alle.some((r) => r.getAttribute("Type") === CUSTOM_REL)) {
      const ids = new Set(alle.map((r) => r.getAttribute("Id")));
      let n = 1;
      while (ids.has(`rIdOa${n}`)) n++;
      const r = rels.createElementNS(NS.rel, "Relationship");
      r.setAttribute("Id", `rIdOa${n}`);
      r.setAttribute("Type", CUSTOM_REL);
      r.setAttribute("Target", "docProps/custom.xml");
      rels.documentElement.appendChild(r);
    }
    wijzigingen["_rels/.rels"] = bytes(rels);
  }
  return schrijfZip(delen, wijzigingen);
}

/** Een standaardeigenschap (titel, onderwerp …); leeg haalt haar weg. */
export function zetStandaard(naam: string, data: Uint8Array, eigenschap: string, waarde: string): Uint8Array {
  if (soort(naam) === "pdf") {
    const w = waarde.trim();
    if (eigenschap === "taal") return pdfBij(data, {}, w);
    // Status en categorie kent een pdf niet: als eigen veld, zoals in Eigenschappen > Aangepast.
    const veld = pdf.INFO[eigenschap] ?? ({ status: "Status", categorie: "Categorie" } as Record<string, string>)[eigenschap] ?? eigenschap;
    return pdfBij(data, { [veld]: w || null });
  }
  const plek = STANDAARD[eigenschap];
  if (!plek) throw new BestandFout(400, `Onbekende eigenschap: ${eigenschap}`);
  const s = soort(naam);
  const w = (waarde ?? "").trim();
  const delen = leesZip(data);
  if (s === "ooxml") {
    const d = delen["docProps/core.xml"] ? xml(delen["docProps/core.xml"]) : xml(`<cp:coreProperties xmlns:cp="${NS.cp}" xmlns:dc="${NS.dc}" xmlns:dcterms="${NS.dcterms}"/>`);
    let el = kinderen(d, plek[0])[0];
    if (!w) {
      if (el) el.parentNode!.removeChild(el);
    } else {
      if (!el) el = d.documentElement.appendChild(maak(d, plek[0]));
      el.textContent = w;
    }
    return schrijfZip(delen, { "docProps/core.xml": bytes(d) });
  }
  if (s === "odf") {
    const od = plek[1];
    if (!od) throw new BestandFout(409, `Een OpenDocument-bestand kent de eigenschap ${eigenschap} niet.`);
    const d = odfMeta(delen);
    const meta = odfMetaEl(d);
    for (const el of directe(meta, od)) meta.removeChild(el);
    const waarden = eigenschap === "trefwoorden" ? w.split(",").map((x) => x.trim()).filter(Boolean) : w ? [w] : [];
    for (const x of waarden) meta.appendChild(maak(d, od)).textContent = x;
    return schrijfZip(delen, { "meta.xml": bytes(d) });
  }
  throw new BestandFout(409, "Dit soort bestand heeft geen documenteigenschappen.");
}

// ---------------------------------------------------------------------------
// Pdf en digitale handtekeningen
// ---------------------------------------------------------------------------

/** Info-velden (en de taal) in de pdf; de taal niet als de pdf is ondertekend (dat maakt de handtekening ongeldig). */
function pdfBij(data: Uint8Array, info: Record<string, string | null>, taal: string | null = null): Uint8Array {
  if (taal !== null && pdf.ondertekening(data).ondertekend) {
    taal = null;
    if (!Object.keys(info).length) return data;
  }
  try {
    return pdf.zetInfo(data, info, taal);
  } catch (e) {
    throw new BestandFout(409, `De assistent kan in deze pdf niets schrijven (${(e as Error).message}).`);
  }
}

const OOXML_ORIGIN = "http://schemas.openxmlformats.org/package/2006/relationships/digital-signature/origin";
const ODF_HANDTEKENING = "META-INF/documentsignatures.xml";

function ondertekenaars(x: string): string[] {
  const uit: string[] = [];
  for (const m of x.matchAll(/<(?:\w+:)?X509SubjectName>([^<]*)</g)) {
    const cn = /CN=([^,]+)/.exec(m[1]!)?.[1]?.trim();
    if (cn && !uit.includes(cn)) uit.push(cn);
  }
  return uit;
}

/**
 * Is het bestand digitaal ondertekend? Bij Word, Excel, PowerPoint en
 * OpenDocument maakt elke wijziging (ook van de eigenschappen) de handtekening
 * ongeldig; bij een pdf blijft ze geldig voor de ondertekende versie. Null:
 * een soort bestand zonder handtekeningen.
 */
export function ondertekening(naam: string, data: Uint8Array): pdf.Ondertekening | null {
  const s = soort(naam);
  if (s === "pdf") return pdf.ondertekening(data);
  if (s !== "ooxml" && s !== "odf") return null;
  let delen: Record<string, Uint8Array>;
  try {
    delen = unzipSync(data);
  } catch {
    return null;
  }
  const namen = s === "ooxml" ? Object.keys(delen).filter((n) => n.startsWith("_xmlsignatures/") && n.endsWith(".xml") && !n.includes("/_rels/")) : delen[ODF_HANDTEKENING] ? [ODF_HANDTEKENING] : [];
  let aantal = 0;
  const wie: string[] = [];
  for (const n of namen) {
    const x = strFromU8(delen[n]!);
    aantal += Math.max(1, (x.match(/<(?:\w+:)?Signature[\s>]/g) ?? []).length);
    for (const w of ondertekenaars(x)) if (!wie.includes(w)) wie.push(w);
  }
  return { formaat: s, ondertekend: aantal > 0, aantal, namen: wie, geenWijzigingen: false, blijftGeldig: false, kanVerwijderen: aantal > 0 };
}

/** De digitale handtekeningen uit het bestand halen (na bevestiging door de medewerker). */
export function zonderOndertekening(naam: string, data: Uint8Array): Uint8Array {
  const s = soort(naam);
  if (s === "pdf") {
    try {
      return pdf.zonderOndertekening(data);
    } catch (e) {
      throw new BestandFout(409, `De handtekening kon niet uit deze pdf worden gehaald (${(e as Error).message}).`);
    }
  }
  if (s !== "ooxml" && s !== "odf") return data;
  const delen = leesZip(data);
  const wijzigingen: Record<string, Uint8Array | null> = {};
  if (s === "ooxml") {
    for (const n of Object.keys(delen)) if (n.startsWith("_xmlsignatures/")) wijzigingen[n] = null;
    if (delen["_rels/.rels"]) {
      const rels = xml(delen["_rels/.rels"]);
      for (const r of directe(rels.documentElement, "rel:Relationship")) if (r.getAttribute("Type") === OOXML_ORIGIN) rels.documentElement.removeChild(r);
      wijzigingen["_rels/.rels"] = bytes(rels);
    }
    if (delen["[Content_Types].xml"]) {
      const ct = xml(delen["[Content_Types].xml"]);
      for (const el of Array.from(ct.documentElement.childNodes).filter((k): k is Element => k.nodeType === 1)) {
        if ((el.getAttribute("PartName") ?? "").startsWith("/_xmlsignatures/") || (el.getAttribute("Extension") ?? "").toLowerCase() === "sigs") ct.documentElement.removeChild(el);
      }
      wijzigingen["[Content_Types].xml"] = bytes(ct);
    }
  } else {
    wijzigingen[ODF_HANDTEKENING] = null;
    if (delen["META-INF/manifest.xml"]) {
      const m = xml(delen["META-INF/manifest.xml"]);
      for (const el of Array.from(m.documentElement.childNodes).filter((k): k is Element => k.nodeType === 1)) {
        if (Array.from(el.attributes).some((a) => a.value.endsWith("documentsignatures.xml"))) m.documentElement.removeChild(el);
      }
      wijzigingen["META-INF/manifest.xml"] = bytes(m);
    }
  }
  return schrijfZip(delen, wijzigingen);
}

// ---------------------------------------------------------------------------
// De afdruk
// ---------------------------------------------------------------------------

export interface Afdruk {
  identificatie: string;
  versie?: number;
  objecttype?: string;
  [k: string]: unknown;
}

export function leesAfdrukTekst(w: string | null | undefined): Afdruk | null {
  if (!w) return null;
  try {
    const a = JSON.parse(w) as Afdruk;
    return a && typeof a === "object" && typeof a.identificatie === "string" && a.identificatie ? a : null;
  } catch {
    return null;
  }
}

/** De afdruk in een kantoorbestand (documenteigenschap oa-afdruk) of een pdf (/OaAfdruk), of null. */
export function leesAfdruk(naam: string, data: Uint8Array): Afdruk | null {
  if (soort(naam) === "pdf") return leesAfdrukTekst(pdf.leesAfdruk(data));
  if (!kantoor(naam)) return null;
  try {
    return leesAfdrukTekst(eigenschappen(naam, data).eigen[AFDRUK]);
  } catch {
    return null;
  }
}

export function afdrukTekst(a: Afdruk): string {
  return JSON.stringify(a);
}

// ---------------------------------------------------------------------------
// Inhoud als html
// ---------------------------------------------------------------------------

const ontsnap = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function alinea(t: string, kop = 0): string {
  const s = ontsnap(t.trim());
  if (!s) return "";
  return kop ? `<h${kop}>${s}</h${kop}>` : `<p>${s}</p>`;
}

function docxHtml(delen: Record<string, Uint8Array>): string {
  const data = delen["word/document.xml"];
  if (!data) return "";
  const d = xml(data);
  const uit: string[] = [];
  for (const p of kinderen(d, "w:p")) {
    const stijl = kinderen(p, "w:pStyle")[0];
    const n = stijl?.getAttributeNS(NS.w, "val") ?? stijl?.getAttribute("w:val") ?? "";
    const m = /(heading|kop)\s*(\d)/i.exec(n);
    const kop = m ? Number(m[2]) : n.toLowerCase() === "title" ? 1 : 0;
    uit.push(alinea(kinderen(p, "w:t").map((t) => t.textContent ?? "").join(""), Math.min(kop, 6)));
  }
  return uit.join("");
}

function odfHtml(delen: Record<string, Uint8Array>): string {
  const data = delen["content.xml"];
  if (!data) return "";
  const d = xml(data);
  const uit: string[] = [];
  const loop = (el: Element) => {
    for (const k of Array.from(el.childNodes)) {
      if (k.nodeType !== 1) continue;
      const e = k as Element;
      if (e.namespaceURI === NS.text && e.localName === "h") {
        const niveau = Number(e.getAttributeNS(NS.text, "outline-level") ?? e.getAttribute("text:outline-level") ?? 1) || 1;
        uit.push(alinea(e.textContent ?? "", Math.min(Math.max(niveau, 1), 6)));
      } else if (e.namespaceURI === NS.text && e.localName === "p") {
        uit.push(alinea(e.textContent ?? ""));
      } else loop(e);
    }
  };
  loop(d.documentElement);
  return uit.join("");
}

function tekstHtml(data: Uint8Array): string {
  const t = new TextDecoder("utf-8").decode(data.subarray(0, 2 << 20));
  return t
    .split(/\n\s*\n/)
    .map((b) => alinea(b))
    .join("");
}

/** De tekst van een pdf (tot 50 pagina's), als die er is; laadt pdf.js pas als het nodig is. */
export type PdfTekst = (data: Uint8Array) => Promise<string>;

/** De tekst van het bestand als eenvoudige html; leeg als er geen tekst uit te halen is. */
export async function inhoudHtml(naam: string, data: Uint8Array, pdfTekst?: PdfTekst): Promise<string> {
  const e = extensie(naam);
  let lijf = "";
  let titel = naam.replace(/\.[^.]+$/, "");
  if (kantoor(naam)) {
    const delen = leesZip(data);
    titel = standaard(naam, delen).titel || titel;
    if (e === ".docx" || e === ".docm") lijf = docxHtml(delen);
    else if (ODF.has(e)) lijf = odfHtml(delen);
  } else if (e === ".pdf" && pdfTekst) {
    try {
      lijf = (await pdfTekst(data))
        .split(/\n\s*\n/)
        .map((b) => alinea(b))
        .join("");
    } catch {
      lijf = "";
    }
  } else if (TEKST.has(e)) lijf = tekstHtml(data);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${ontsnap(titel)}</title></head><body>${lijf}</body></html>`;
}

/** Voor voorstellen bij een map: de naam en wat erin staat. */
export function mapHtml(naam: string, namen: string[]): string {
  return `<h1>${ontsnap(naam)}</h1>${namen.map((n) => `<p>${ontsnap(n.replace(/\.[^.]+$/, ""))}</p>`).join("")}`;
}

// ---------------------------------------------------------------------------
// Overig
// ---------------------------------------------------------------------------

export function base64(data: Uint8Array): string {
  let s = "";
  for (let i = 0; i < data.length; i += 0x8000) s += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return btoa(s);
}

export async function sha256(data: Uint8Array): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", data as Uint8Array<ArrayBuffer>));
  return Array.from(h, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Wat de verkenner bij een bestand onthoudt (zie VELDEN in bestanden.py). */
export const VELDEN = [
  "identificatie", "objecttype", "versie", "status", "classificatie", "bewarenTot", "vergrendeld", "geanonimiseerd", "persoonlijk", "vernietigd", "bijgewerkt",
  "legalHold", "bewaartermijn", "onvolledig", "vertrouwelijk", "voorstellen", "kenmerk", "gewijzigdDoor", "aggregatie", "soort",
] as const;
