/**
 * Eigenschappen, afdruk en digitale handtekeningen in een pdf, op bytes (in de
 * pagina van de assistent). Dezelfde regels als de verkenner in Python
 * (verkenner-linux/oa_verkenner/pdf.py):
 *
 * - Schrijven is een incrementele update: er komt alleen iets achter het
 *   bestand bij (vervangen objecten, een nieuwe kruisverwijzing en trailer).
 *   Alle bestaande bytes blijven gelijk; een handtekening blijft geldig voor
 *   de ondertekende versie.
 * - Titel, onderwerp, auteur en trefwoorden staan in het Info-woordenboek én,
 *   als die er is, in de XMP-metadata (Acrobat en PDF/A lezen die).
 * - De taal staat in /Lang van de catalogus; bij een ondertekende pdf laat de
 *   assistent die ongemoeid (dat maakt de handtekening ongeldig).
 *
 * De bytes worden als "binaire tekst" gelezen: elk teken is één byte (0–255),
 * zodat de posities in de tekst de posities in het bestand zijn.
 */
import { unzlibSync } from "fflate";

export class PdfFout extends Error {}

// ---------------------------------------------------------------------------
// Bytes en binaire tekst
// ---------------------------------------------------------------------------

export function binair(data: Uint8Array): string {
  let s = "";
  for (let i = 0; i < data.length; i += 0x8000) s += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return s;
}

export function naarBytes(s: string): Uint8Array {
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff;
  return b;
}

const utf8 = (t: string) => binair(new TextEncoder().encode(t));
const uitUtf8 = (s: string) => new TextDecoder("utf-8").decode(naarBytes(s));

const SPATIE = " \t\r\n\f\0";
const SCHEIDING = "/<>[]()%{}";
const isSpatie = (c: string | undefined) => c !== undefined && SPATIE.includes(c);

// ---------------------------------------------------------------------------
// Structuur
// ---------------------------------------------------------------------------

function startxref(d: string): number {
  const i = d.lastIndexOf("startxref", d.length);
  if (i < 0 || i < d.length - 4096) throw new PdfFout("geen startxref");
  const m = /^startxref\s+(\d+)/.exec(d.slice(i, i + 40));
  if (!m) throw new PdfFout("onleesbare startxref");
  return Number(m[1]);
}

function eindeTekenreeks(d: string, i: number): number {
  let diepte = 0;
  for (let j = i; j < d.length; j++) {
    const c = d[j];
    if (c === "\\") {
      j++;
      continue;
    }
    if (c === "(") diepte++;
    else if (c === ")" && --diepte === 0) return j + 1;
  }
  throw new PdfFout("tekenreeks niet afgesloten");
}

/** De tekst van het woordenboek dat op of na `begin` begint (<< … >>). */
function dictTekst(d: string, begin: number): string {
  const i = d.indexOf("<<", begin);
  if (i < 0) throw new PdfFout("geen woordenboek");
  let diepte = 0;
  for (let j = i; j < d.length; ) {
    if (d.startsWith("<<", j)) {
      diepte++;
      j += 2;
    } else if (d.startsWith(">>", j)) {
      diepte--;
      j += 2;
      if (diepte === 0) return d.slice(i, j);
    } else if (d[j] === "(") j = eindeTekenreeks(d, j);
    else j++;
  }
  throw new PdfFout("woordenboek niet afgesloten");
}

function getal(d: string, sleutel: string): number | undefined {
  const m = new RegExp(`/${sleutel}\\s+(\\d+)`).exec(d);
  return m ? Number(m[1]) : undefined;
}

function ref(d: string, sleutel: string): [number, number] | null {
  const m = new RegExp(`/${sleutel}\\s+(\\d+)\\s+(\\d+)\\s+R`).exec(d);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

function png(ruw: Uint8Array, kolommen: number): Uint8Array {
  const uit: number[] = [];
  let vorige = new Uint8Array(kolommen);
  const breedte = kolommen + 1;
  for (let r = 0; r + breedte <= ruw.length; r += breedte) {
    const f = ruw[r]!;
    const rij = ruw.slice(r + 1, r + breedte);
    if (f === 2) for (let k = 0; k < kolommen; k++) rij[k] = (rij[k]! + vorige[k]!) & 0xff;
    else if (f === 1) for (let k = 1; k < kolommen; k++) rij[k] = (rij[k]! + rij[k - 1]!) & 0xff;
    else if (f !== 0) throw new PdfFout(`PNG-filter ${f} niet ondersteund`);
    uit.push(...rij);
    vorige = rij;
  }
  return Uint8Array.from(uit);
}

/** De gedecodeerde inhoud (binaire tekst) van de stroom van het object op `begin` met woordenboek w. */
function stroom(d: string, begin: number, w: string): string {
  let i = d.indexOf("stream", d.indexOf(w, begin) + w.length) + "stream".length;
  if (d.startsWith("\r\n", i)) i += 2;
  else if (d[i] === "\n" || d[i] === "\r") i += 1;
  const lengte = getal(w, "Length");
  if (lengte === undefined || /\/Length\s+\d+\s+\d+\s+R/.test(w)) throw new PdfFout("stroom zonder directe /Length");
  let ruw = naarBytes(d.slice(i, i + lengte));
  if (/\/Filter\s*\/FlateDecode|\/Filter\s*\[\s*\/FlateDecode\s*\]/.test(w)) ruw = unzlibSync(ruw);
  else if (w.includes("/Filter")) throw new PdfFout("onbekend filter");
  const p = /\/Predictor\s+(\d+)/.exec(w);
  if (p && Number(p[1]) >= 10) ruw = png(ruw, getal(w, "Columns") ?? 1);
  return binair(ruw);
}

function objectOp(d: string, offset: number): { nummer: number; generatie: number; begin: number } {
  const m = /^\s*(\d+)\s+(\d+)\s+obj\b/.exec(d.slice(offset, offset + 64));
  if (!m) throw new PdfFout(`geen object op ${offset}`);
  return { nummer: Number(m[1]), generatie: Number(m[2]), begin: offset + m[0].length };
}

type Plek = ["n", number, number] | ["c", number, number] | ["f", 0, 0];

class Structuur {
  readonly startxref: number;
  readonly objecten = new Map<number, Plek>();
  trailer = "";
  stroom = false;

  constructor(readonly d: string) {
    this.startxref = startxref(d);
    const gezien = new Set<number>();
    let positie: number | undefined = this.startxref;
    let eerste = true;
    while (positie !== undefined && !gezien.has(positie)) {
      gezien.add(positie);
      const [trailer, vorige, extra] = this.sectie(positie, eerste);
      if (eerste) this.trailer = trailer;
      eerste = false;
      if (extra !== undefined) this.sectie(extra, false);
      positie = vorige;
    }
    if (!this.trailer) throw new PdfFout("geen trailer");
  }

  private sectie(positie: number, eerste: boolean): [string, number | undefined, number | undefined] {
    const d = this.d;
    if (d.startsWith("xref", positie)) {
      const t = d.indexOf("trailer", positie + 4);
      const regels = d.slice(positie + 4, t).split(/\s+/).filter(Boolean);
      for (let k = 0; k + 1 < regels.length; ) {
        const start = Number(regels[k]);
        const aantal = Number(regels[k + 1]);
        k += 2;
        for (let n = 0; n < aantal; n++, k += 3) {
          const nr = start + n;
          if (this.objecten.has(nr)) continue;
          this.objecten.set(nr, regels[k + 2] === "n" ? ["n", Number(regels[k]), Number(regels[k + 1])] : ["f", 0, 0]);
        }
      }
      const trailer = dictTekst(d, t);
      if (eerste) this.stroom = false;
      return [trailer, getal(trailer, "Prev"), getal(trailer, "XRefStm")];
    }
    const { begin } = objectOp(d, positie);
    const w = dictTekst(d, begin);
    if (!w.includes("/XRef")) throw new PdfFout("geen kruisverwijzing op startxref");
    const inhoud = stroom(d, begin, w);
    const breedtes = /\/W\s*\[\s*([\d\s]+)\]/.exec(w)![1]!.trim().split(/\s+/).map(Number);
    const index = /\/Index\s*\[\s*([\d\s]+)\]/.exec(w);
    const getallen = index ? index[1]!.trim().split(/\s+/).map(Number) : [0, getal(w, "Size") ?? 0];
    const breedte = breedtes.reduce((a, b) => a + b, 0);
    const veld = (van: number, lengte: number, standaard: number) => {
      if (!lengte) return standaard;
      let v = 0;
      for (let k = 0; k < lengte; k++) v = v * 256 + inhoud.charCodeAt(van + k);
      return v;
    };
    let p = 0;
    for (let r = 0; r + 1 < getallen.length; r += 2) {
      for (let n = 0; n < getallen[r + 1]!; n++, p += breedte) {
        const nr = getallen[r]! + n;
        if (this.objecten.has(nr)) continue;
        const soort = veld(p, breedtes[0]!, 1);
        const b = veld(p + breedtes[0]!, breedtes[1]!, 0);
        const c = veld(p + breedtes[0]! + breedtes[1]!, breedtes[2]!, 0);
        this.objecten.set(nr, soort === 1 ? ["n", b, c] : soort === 2 ? ["c", b, c] : ["f", 0, 0]);
      }
    }
    if (eerste) this.stroom = true;
    return [w, getal(w, "Prev"), undefined];
  }

  /** De tekst van een (niet-stroom)object, ook uit een objectstroom. */
  objectTekst(nummer: number): string | null {
    const e = this.objecten.get(nummer);
    if (!e || e[0] === "f") return null;
    if (e[0] === "n") {
      const { begin } = objectOp(this.d, e[1]);
      return this.d.slice(begin, this.d.indexOf("endobj", begin));
    }
    const s = this.objecten.get(e[1]);
    if (!s || s[0] !== "n") return null;
    const { begin } = objectOp(this.d, s[1]);
    const w = dictTekst(this.d, begin);
    const inhoud = stroom(this.d, begin, w);
    const eerste = getal(w, "First") ?? 0;
    const kop = inhoud.slice(0, eerste).trim().split(/\s+/).map(Number);
    const idx = e[2];
    if (2 * idx + 1 >= kop.length) return null;
    const van = eerste + kop[2 * idx + 1]!;
    const tot = 2 * idx + 3 < kop.length ? eerste + kop[2 * idx + 3]! : inhoud.length;
    return inhoud.slice(van, tot);
  }
}

// ---------------------------------------------------------------------------
// Woordenboeken (alleen het bovenste niveau) en tekenreeksen
// ---------------------------------------------------------------------------

function tokenEind(d: string, i: number): number {
  if (d.startsWith("<<", i)) return i + dictTekst(d, i).length;
  const c = d[i];
  if (c === "<") return d.indexOf(">", i) + 1;
  if (c === "(") return eindeTekenreeks(d, i);
  if (c === "[") {
    let diepte = 0;
    for (let j = i; j < d.length; ) {
      if (d.startsWith("<<", j)) j += dictTekst(d, j).length;
      else if (d[j] === "(") j = eindeTekenreeks(d, j);
      else {
        if (d[j] === "[") diepte++;
        else if (d[j] === "]" && --diepte === 0) return j + 1;
        j++;
      }
    }
    throw new PdfFout("rij niet afgesloten");
  }
  const r = /^(\d+)\s+(\d+)\s+R\b/.exec(d.slice(i, i + 40));
  if (r) return i + r[0].length;
  let j = i + (c === "/" ? 1 : 0);
  while (j < d.length && !isSpatie(d[j]) && !SCHEIDING.includes(d[j]!)) j++;
  return Math.max(j, i + 1);
}

type Paren = [string, string][];

function naamLees(s: string): string {
  return uitUtf8(s.replace(/#([0-9A-Fa-f]{2})/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16))));
}

function naamSchrijf(naam: string): string {
  return [...utf8(naam)].map((c) => (c.charCodeAt(0) < 33 || c.charCodeAt(0) > 126 || "#/()<>[]{}%".includes(c) ? `#${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}` : c)).join("");
}

export function leesWoordenboek(d: string): Paren {
  const t = dictTekst(d, 0);
  const uit: Paren = [];
  for (let i = 2, n = t.length - 2; i < n; ) {
    while (i < n && isSpatie(t[i])) i++;
    if (i >= n) break;
    if (t[i] === "%") {
      while (i < n && t[i] !== "\r" && t[i] !== "\n") i++;
      continue;
    }
    if (t[i] !== "/") throw new PdfFout("onverwacht teken in woordenboek");
    let e = tokenEind(t, i);
    const sleutel = naamLees(t.slice(i + 1, e));
    i = e;
    while (i < n && isSpatie(t[i])) i++;
    e = tokenEind(t, i);
    uit.push([sleutel, t.slice(i, e)]);
    i = e;
  }
  return uit;
}

const maakWoordenboek = (paren: Paren) => `<< ${paren.map(([k, v]) => `/${naamSchrijf(k)} ${v}`).join(" ")} >>`;
const waarde = (paren: Paren, sleutel: string) => paren.find(([k]) => k === sleutel)?.[1];

function decodeer(b: Uint8Array): string {
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b.subarray(2));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    return binair(b);
  }
}

function letterlijk(s: string): string {
  const uit: number[] = [];
  const vervang: Record<string, number> = { n: 10, r: 13, t: 9, b: 8, f: 12, "(": 40, ")": 41, "\\": 92 };
  for (let i = 1; i < s.length - 1; ) {
    const c = s[i]!;
    if (c === "\\") {
      const v = s[i + 1]!;
      if (v in vervang) {
        uit.push(vervang[v]!);
        i += 2;
        continue;
      }
      const m = /^[0-7]{1,3}/.exec(s.slice(i + 1, i + 4));
      if (m) {
        uit.push(parseInt(m[0], 8) & 0xff);
        i += 1 + m[0].length;
        continue;
      }
      i += v === "\n" || v === "\r" ? 2 : 1;
      continue;
    }
    uit.push(c.charCodeAt(0));
    i++;
  }
  return decodeer(Uint8Array.from(uit));
}

/** De tekst van een tekenreeks (hex of letterlijk), of null. */
export function tekstVan(w: string): string | null {
  const t = w.trim();
  if (t.startsWith("<") && !t.startsWith("<<")) {
    let h = t.slice(1, t.indexOf(">")).replace(/\s/g, "");
    if (h.length % 2) h += "0";
    return decodeer(Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16)));
  }
  if (t.startsWith("(")) return letterlijk(t.slice(0, eindeTekenreeks(t, 0)));
  return null;
}

/** Een tekenreeks voor de pdf: UTF-16BE met BOM, hexadecimaal. */
export function tekenreeks(tekst: string): string {
  let h = "FEFF";
  for (let i = 0; i < tekst.length; i++) h += tekst.charCodeAt(i).toString(16).toUpperCase().padStart(4, "0");
  return `<${h}>`;
}

function refVan(w: string | undefined): [number, number] | null {
  const m = w ? /^\s*(\d+)\s+(\d+)\s+R/.exec(w) : null;
  return m ? [Number(m[1]), Number(m[2])] : null;
}

function rij(w: string | undefined): string[] {
  const t = (w ?? "").trim();
  if (!t.startsWith("[")) return [];
  const uit: string[] = [];
  for (let i = 1, n = t.length - 1; i < n; ) {
    while (i < n && isSpatie(t[i])) i++;
    if (i >= n) break;
    const e = tokenEind(t, i);
    uit.push(t.slice(i, e));
    i = e;
  }
  return uit;
}

// ---------------------------------------------------------------------------
// Info en eigenschappen
// ---------------------------------------------------------------------------

/** Standaardeigenschap → veld in het Info-woordenboek. */
export const INFO: Record<string, string> = { titel: "Title", omschrijving: "Subject", onderwerp: "Subject", auteur: "Author", trefwoorden: "Keywords" };
const TECHNISCH = new Set(["Title", "Subject", "Author", "Keywords", "Creator", "Producer", "CreationDate", "ModDate", "Trapped", "OaAfdruk"]);

function infoParen(s: Structuur): Paren {
  const r = ref(s.trailer, "Info");
  const t = r ? s.objectTekst(r[0]) : null;
  return t ? leesWoordenboek(t) : [];
}

function catalogus(s: Structuur): [number, Paren] {
  const r = ref(s.trailer, "Root");
  if (!r) throw new PdfFout("geen /Root");
  const t = s.objectTekst(r[0]);
  if (!t) throw new PdfFout("geen catalogus");
  return [r[0], leesWoordenboek(t)];
}

export function leesInfo(data: Uint8Array): Record<string, string> {
  const uit: Record<string, string> = {};
  for (const [k, v] of infoParen(new Structuur(binair(data)))) {
    try {
      const t = tekstVan(v);
      if (t !== null) uit[k] = t;
    } catch {
      /* geen tekst */
    }
  }
  return uit;
}

export function eigenschappen(data: Uint8Array): { standaard: Record<string, string>; eigen: Record<string, string> } {
  const d = binair(data);
  const s = new Structuur(d);
  const info: Record<string, string> = {};
  for (const [k, v] of infoParen(s)) {
    try {
      const t = tekstVan(v);
      if (t !== null) info[k] = t;
    } catch {
      /* geen tekst */
    }
  }
  const standaard: Record<string, string> = {};
  for (const [naam, veld] of [["titel", "Title"], ["omschrijving", "Subject"], ["onderwerp", "Subject"], ["auteur", "Author"], ["trefwoorden", "Keywords"]] as const) {
    if (info[veld]?.trim()) standaard[naam] = info[veld]!.trim();
  }
  try {
    const lang = waarde(catalogus(s)[1], "Lang");
    const t = lang ? tekstVan(lang) : null;
    if (t?.trim()) standaard.taal = t.trim();
  } catch {
    /* geen taal */
  }
  const eigen = Object.fromEntries(Object.entries(info).filter(([k]) => !TECHNISCH.has(k)));
  if (info.OaAfdruk) eigen["oa-afdruk"] = info.OaAfdruk;
  return { standaard, eigen };
}

// ---------------------------------------------------------------------------
// XMP
// ---------------------------------------------------------------------------

const X = {
  rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
  dc: "http://purl.org/dc/elements/1.1/",
  pdf: "http://ns.adobe.com/pdf/1.3/",
  xml: "http://www.w3.org/XML/1998/namespace",
} as const;

/** De XMP (binaire tekst, UTF-8) met titel, omschrijving, auteur, trefwoorden en taal bijgewerkt; null als het niet lukt. */
function xmpBij(xmp: string, info: Record<string, string | null>, taal: string | null): string | null {
  const tekst = uitUtf8(xmp);
  const m = /<x:xmpmeta[\s\S]*<\/x:xmpmeta>|<rdf:RDF[\s\S]*<\/rdf:RDF>/.exec(tekst);
  if (!m) return null;
  const doc = new DOMParser().parseFromString(m[0], "text/xml");
  if (doc.getElementsByTagName("parsererror").length) return null;
  const rdf = doc.documentElement.localName === "RDF" ? doc.documentElement : doc.getElementsByTagNameNS(X.rdf, "RDF")[0];
  if (!rdf) return null;
  const beschr = Array.from(rdf.childNodes).filter((k): k is Element => k.nodeType === 1 && (k as Element).namespaceURI === X.rdf && (k as Element).localName === "Description");
  const voorvoegsel: Record<string, string> = { [X.dc]: "dc", [X.pdf]: "pdf", [X.rdf]: "rdf" };
  const kind = (d: Element, ns: string, l: string) => Array.from(d.childNodes).find((k): k is Element => k.nodeType === 1 && (k as Element).namespaceURI === ns && (k as Element).localName === l);
  const zet = (ns: string, l: string, w: string | null, soort: "tekst" | "Alt" | "Seq" | "Bag") => {
    let doel: Element | undefined;
    for (const d of beschr) {
      const el = kind(d, ns, l);
      if (el) {
        d.removeChild(el);
        doel ??= d;
      }
      if (d.hasAttributeNS(ns, l)) {
        d.removeAttributeNS(ns, l);
        doel ??= d;
      }
    }
    if (!w) return;
    if (!doel) {
      doel = beschr[0];
      if (!doel) {
        doel = doc.createElementNS(X.rdf, "rdf:Description");
        doel.setAttributeNS(X.rdf, "rdf:about", "");
        rdf.appendChild(doel);
        beschr.push(doel);
      }
    }
    const el = doc.createElementNS(ns, `${voorvoegsel[ns]}:${l}`);
    doel.appendChild(el);
    if (soort === "tekst") {
      el.textContent = w;
      return;
    }
    const houder = doc.createElementNS(X.rdf, `rdf:${soort}`);
    el.appendChild(houder);
    for (const v of soort === "Alt" ? [w] : w.split(";").map((x) => x.trim()).filter(Boolean)) {
      const li = doc.createElementNS(X.rdf, "rdf:li");
      li.textContent = v;
      if (soort === "Alt") li.setAttributeNS(X.xml, "xml:lang", "x-default");
      houder.appendChild(li);
    }
  };
  if ("Title" in info) zet(X.dc, "title", info.Title ?? null, "Alt");
  if ("Subject" in info) zet(X.dc, "description", info.Subject ?? null, "Alt");
  if ("Author" in info) zet(X.dc, "creator", info.Author ?? null, "Seq");
  if ("Keywords" in info) zet(X.pdf, "Keywords", info.Keywords ?? null, "tekst");
  if (taal !== null) zet(X.dc, "language", taal, "Bag");
  const nieuw = new XMLSerializer().serializeToString(doc).replace(/^<\?xml[^>]*\?>\s*/, "");
  return utf8(tekst.slice(0, m.index) + nieuw + tekst.slice(m.index + m[0].length));
}

// ---------------------------------------------------------------------------
// Incrementeel bijwerken
// ---------------------------------------------------------------------------

/** Wat achter de pdf komt: vervangen objecten en (zo nodig) een nieuw Info-object. */
function bijwerk(d: string, info: Record<string, string | null> | null, objecten: Map<number, string>): string {
  const s = new Structuur(d);
  if (/\/Encrypt\b/.test(s.trailer)) throw new PdfFout("versleutelde pdf");
  const root = ref(s.trailer, "Root");
  if (!root) throw new PdfFout("geen /Root");
  let grootte = Math.max(getal(s.trailer, "Size") ?? 0, s.objecten.size ? Math.max(...s.objecten.keys()) + 1 : 0);
  let infoRef = ref(s.trailer, "Info");
  if (info) {
    const paren: Paren = infoParen(s).filter(([k]) => !(k in info));
    for (const [k, v] of Object.entries(info)) if (v !== null) paren.push([k, tekenreeks(v)]);
    const nr = infoRef ? infoRef[0] : grootte++;
    objecten.set(nr, maakWoordenboek(paren));
    infoRef = [nr, 0];
  }
  const generatie = (nr: number) => {
    const e = s.objecten.get(nr);
    return e && e[0] === "n" ? e[2] : 0;
  };
  let uit = d.endsWith("\n") || d.endsWith("\r") ? "" : "\n";
  const plaatsen: [number, number, number][] = [];
  for (const nr of [...objecten.keys()].sort((a, b) => a - b)) {
    plaatsen.push([nr, d.length + uit.length, generatie(nr)]);
    uit += `${nr} ${generatie(nr)} obj\n${objecten.get(nr)}\nendobj\n`;
  }
  const id = /\/ID\s*\[[^\]]*\]/.exec(s.trailer)?.[0] ?? "";
  const infoTekst = infoRef ? `/Info ${infoRef[0]} ${generatie(infoRef[0])} R ` : "";
  let xrefOffset: number;
  if (s.stroom) {
    const xrefNr = grootte++;
    xrefOffset = d.length + uit.length;
    const rijen = [...plaatsen, [xrefNr, xrefOffset, 0] as [number, number, number]].sort((a, b) => a[0] - b[0]);
    const be = (v: number, n: number) => Array.from({ length: n }, (_x, k) => String.fromCharCode((v >>> (8 * (n - 1 - k))) & 0xff)).join("");
    const data = rijen.map(([, o, g]) => `\x01${be(o, 4)}${be(g, 2)}`).join("");
    const index = rijen.map(([nr]) => `${nr} 1`).join(" ");
    uit += `${xrefNr} 0 obj\n<< /Type /XRef /Size ${grootte} /Index [${index}] /W [1 4 2] /Root ${root[0]} ${root[1]} R ${infoTekst}/Prev ${s.startxref} ${id} /Length ${data.length} >>\nstream\n${data}\nendstream\nendobj\n`;
  } else {
    xrefOffset = d.length + uit.length;
    uit += "xref\n";
    for (const [nr, off, gen] of plaatsen) uit += `${nr} 1\n${String(off).padStart(10, "0")} ${String(gen).padStart(5, "0")} n \n`;
    uit += `trailer\n<< /Size ${grootte} /Root ${root[0]} ${root[1]} R ${infoTekst}/Prev ${s.startxref} ${id} >>\n`;
  }
  return `${uit}startxref\n${xrefOffset}\n%%EOF\n`;
}

/**
 * Info-velden zetten (tekst, of null om weg te halen) en zo nodig de taal; met
 * de XMP-metadata erbij als die er is. Geeft de nieuwe bytes: de oude plus de
 * toevoeging.
 */
export function zetInfo(data: Uint8Array, info: Record<string, string | null>, taal: string | null = null): Uint8Array {
  const d = binair(data);
  const s = new Structuur(d);
  const objecten = new Map<number, string>();
  if (taal !== null || ["Title", "Subject", "Author", "Keywords"].some((k) => k in info)) {
    try {
      const [catNr, cat0] = catalogus(s);
      let cat = cat0;
      if (taal !== null) {
        cat = [...cat.filter(([k]) => k !== "Lang"), ...(taal ? ([["Lang", tekenreeks(taal)]] as Paren) : [])];
        objecten.set(catNr, maakWoordenboek(cat));
      }
      const meta = refVan(waarde(cat, "Metadata"));
      const e = meta ? s.objecten.get(meta[0]) : undefined;
      if (meta && e && e[0] === "n") {
        const { begin } = objectOp(d, e[1]);
        const w = dictTekst(d, begin);
        const nieuw = xmpBij(stroom(d, begin, w), info, taal);
        if (nieuw !== null) objecten.set(meta[0], `<< /Type /Metadata /Subtype /XML /Length ${nieuw.length} >>\nstream\n${nieuw}\nendstream`);
      }
    } catch {
      /* zonder XMP: de Info-velden gaan wel mee */
    }
  }
  const extra = bijwerk(d, info, objecten);
  const uit = new Uint8Array(data.length + extra.length);
  uit.set(data);
  uit.set(naarBytes(extra), data.length);
  return uit;
}

// ---------------------------------------------------------------------------
// Digitale handtekeningen
// ---------------------------------------------------------------------------

export interface Ondertekening {
  formaat: "pdf" | "ooxml" | "odf";
  ondertekend: boolean;
  aantal: number;
  namen: string[];
  /** Een certificering die geen wijzigingen toestaat (DocMDP P=1). */
  geenWijzigingen: boolean;
  /** Na het schrijven van eigenschappen blijft de handtekening geldig voor de ondertekende versie. */
  blijftGeldig: boolean;
  kanVerwijderen: boolean;
}

function velden(s: Structuur, cat: Paren): { af: { ref: [number, number] | null; paren: Paren } | null; lijst: [number, Paren][] } {
  const af = waarde(cat, "AcroForm");
  if (!af) return { af: null, lijst: [] };
  const afRef = refVan(af);
  const afParen = afRef ? leesWoordenboek(s.objectTekst(afRef[0]) ?? "<< >>") : leesWoordenboek(af);
  const lijst: [number, Paren][] = [];
  const gezien = new Set<number>();
  const stapel = rij(waarde(afParen, "Fields")).map(refVan);
  while (stapel.length) {
    const r = stapel.pop();
    if (!r || gezien.has(r[0])) continue;
    gezien.add(r[0]);
    const t = s.objectTekst(r[0]);
    if (!t) continue;
    const paren = leesWoordenboek(t);
    lijst.push([r[0], paren]);
    stapel.push(...rij(waarde(paren, "Kids")).map(refVan));
  }
  return { af: { ref: afRef, paren: afParen }, lijst };
}

export function ondertekening(data: Uint8Array): Ondertekening {
  const d = binair(data);
  try {
    const s = new Structuur(d);
    const [, cat] = catalogus(s);
    const { lijst } = velden(s, cat);
    const namen: string[] = [];
    let aantal = 0;
    let p1 = false;
    for (const [, paren] of lijst) {
      const v = waarde(paren, "V");
      if (waarde(paren, "FT")?.trim() !== "/Sig" || !v) continue;
      const r = refVan(v);
      const sig = r ? leesWoordenboek(s.objectTekst(r[0]) ?? "<< >>") : leesWoordenboek(v);
      aantal++;
      const naam = waarde(sig, "Name");
      const t = naam ? tekstVan(naam) : null;
      if (t) namen.push(t);
      if (/\/DocMDP[\s\S]*?\/P\s+1\b/.test(waarde(sig, "Reference") ?? "")) p1 = true;
    }
    const perms = waarde(cat, "Perms");
    if (perms?.includes("/DocMDP") && !p1) {
      const r = refVan(perms.slice(perms.indexOf("/DocMDP") + 7));
      if (r) p1 = /\/P\s+1\b/.test(s.objectTekst(r[0]) ?? "");
    }
    return { formaat: "pdf", ondertekend: aantal > 0, aantal, namen, geenWijzigingen: p1, blijftGeldig: !p1, kanVerwijderen: aantal > 0 };
  } catch {
    const n = (d.match(/\/ByteRange\s*\[/g) ?? []).length;
    return { formaat: "pdf", ondertekend: n > 0, aantal: n, namen: [], geenWijzigingen: false, blijftGeldig: true, kanVerwijderen: false };
  }
}

/** De handtekeningen uit de pdf halen: de velden zonder waarde en zonder zichtbare stempel. */
export function zonderOndertekening(data: Uint8Array): Uint8Array {
  const d = binair(data);
  const s = new Structuur(d);
  const [catNr, cat] = catalogus(s);
  const { af, lijst } = velden(s, cat);
  const objecten = new Map<number, string>();
  for (const [nr, paren] of lijst) {
    if (waarde(paren, "FT")?.trim() === "/Sig" && waarde(paren, "V")) objecten.set(nr, maakWoordenboek(paren.filter(([k]) => !["V", "AP", "Lock", "SV"].includes(k))));
  }
  let nieuwCat = cat.filter(([k]) => k !== "Perms");
  if (af) {
    const zonder = af.paren.filter(([k]) => k !== "SigFlags");
    if (af.ref) objecten.set(af.ref[0], maakWoordenboek(zonder));
    else nieuwCat = nieuwCat.map(([k, v]) => [k, k === "AcroForm" ? maakWoordenboek(zonder) : v]);
  }
  if (nieuwCat.length !== cat.length || nieuwCat.some(([k, v], i) => cat[i]![0] !== k || cat[i]![1] !== v)) objecten.set(catNr, maakWoordenboek(nieuwCat));
  if (!objecten.size) return data;
  const extra = bijwerk(d, null, objecten);
  const uit = new Uint8Array(data.length + extra.length);
  uit.set(data);
  uit.set(naarBytes(extra), data.length);
  return uit;
}

// ---------------------------------------------------------------------------
// De afdruk
// ---------------------------------------------------------------------------

/** De afdruk (JSON-tekst) uit de pdf, of null. Eerst aan het eind kijken (na een incrementele update staat ze daar). */
export function leesAfdruk(data: Uint8Array): string | null {
  try {
    return leesInfo(data).OaAfdruk ?? null;
  } catch {
    const d = binair(data.subarray(Math.max(0, data.length - 262144)));
    const i = d.lastIndexOf("/OaAfdruk");
    if (i < 0) return null;
    const rest = d.slice(i + 9).trimStart();
    try {
      return tekstVan(rest.slice(0, tokenEind(rest, 0)));
    } catch {
      return null;
    }
  }
}
