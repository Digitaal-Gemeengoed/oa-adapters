/**
 * De Office Assistent in Bestanden van Nextcloud (33 en nieuwer).
 *
 * - Een tabblad *Office Assistent* in de zijbalk: de pagina van de assistent
 *   (dezelfde als in de verkenner, met Overzicht, Objecten, Metadateren en
 *   Classificeren) in een iframe op het adres van de assistent.
 * - Een menu-item *Office Assistent* met Assistent openen, Metadateren en
 *   Classificeren, ook voor meer bestanden tegelijk.
 * - Tekentjes in de lijst, zoals in Nemo (vertrouwelijk, legal hold …).
 *
 * De iframe vraagt de bestanden aan deze pagina (postMessage; zie
 * oa-adapters/src/samenwerk/bericht.ts). Deze pagina doet alleen WebDAV:
 * lezen, schrijven (één versie), metadata (nc:metadata-oa-afdruk en
 * nc:metadata-oa-kenmerken), verwijderen, en de medewerker naar het bestand
 * brengen. Alleen berichten uit de eigen iframe en van het adres van de
 * assistent tellen.
 */
import { getCurrentUser, getRequestToken } from "@nextcloud/auth";
import { emit } from "@nextcloud/event-bus";
import { FileType, getSidebar, registerFileAction, registerSidebarTab, type INode } from "@nextcloud/files";
import { loadState } from "@nextcloud/initial-state";
import { generateOcsUrl } from "@nextcloud/router";
import { TEKENS, tekensVan } from "./tekens";

const APP = "officeassistent";
const TAB = "officeassistent";
const basis = loadState<string>(APP, "basis", "");
const herkomst = basis ? new URL(basis).origin : "";

const ICOON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="M12 2 3 6v6c0 5 3.8 9.7 9 10 5.2-.3 9-5 9-10V6l-9-4zm-1 14.5-3.5-3.5 1.4-1.4 2.1 2.1 4.6-4.6 1.4 1.4-6 6z"/></svg>';

// De eigenschappen nc:metadata-oa-… registreert init.ts, vóór Bestanden de lijst ophaalt.

// ---------------------------------------------------------------------------
// WebDAV
// ---------------------------------------------------------------------------

interface Item {
  id: string;
  naam: string;
  map: string;
  isMap: boolean;
  grootte: number;
  gewijzigd: number;
  schrijfbaar: boolean;
  metadata: { afdruk?: string | null; kenmerken?: string | null };
}

type Bekend = Item & { bron: string; etag?: string };

const DAV = "DAV:";
const OC = "http://owncloud.org/ns";
const NC = "http://nextcloud.org/ns";
const bekend = new Map<string, Bekend>();
/** De nodes van de Bestanden-app (om de lijst bij te werken na een wijziging). */
const nodes = new Map<string, INode>();

function koppen(extra: Record<string, string> = {}): Record<string, string> {
  return { requesttoken: getRequestToken() ?? "", "X-Requested-With": "XMLHttpRequest", ...extra };
}

function davWortel(): string {
  return `${location.origin}${(window as unknown as { OC?: { webroot?: string } }).OC?.webroot ?? ""}/remote.php/dav/files/${encodeURIComponent(getCurrentUser()?.uid ?? "")}`;
}

const PROPS = `<?xml version="1.0"?>
<d:propfind xmlns:d="DAV:" xmlns:oc="${OC}" xmlns:nc="${NC}"><d:prop>
<d:resourcetype/><d:getcontentlength/><d:getlastmodified/><d:getetag/><oc:fileid/><oc:permissions/><oc:size/>
<nc:metadata-oa-afdruk/><nc:metadata-oa-kenmerken/>
</d:prop></d:propfind>`;

async function propfind(bron: string, diepte: 0 | 1): Promise<Bekend[]> {
  const r = await fetch(bron, { method: "PROPFIND", headers: koppen({ Depth: String(diepte), "Content-Type": "application/xml" }), body: PROPS });
  if (!r.ok) throw fout(r.status, "De map of het bestand kon niet worden gelezen");
  return leesMultistatus(await r.text());
}

const xmlTekst = (w: string) => w.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Op naam zoeken in alle bestanden van de medewerker (WebDAV SEARCH, de
 * zoekfunctie van Nextcloud): elk woord moet in de naam staan. Uitsluiten
 * doet de pagina daarna. Nextcloud geeft alleen wat de medewerker mag zien.
 */
async function zoekOpNaam(woorden: string[], maximaal: number): Promise<Bekend[]> {
  const voorwaarden = woorden.map((w) => `<d:like><d:prop><d:displayname/></d:prop><d:literal>%${xmlTekst(w.replace(/[%_]/g, ""))}%</d:literal></d:like>`);
  const waar = voorwaarden.length === 1 ? voorwaarden[0] : `<d:and>${voorwaarden.join("")}</d:and>`;
  const uid = encodeURIComponent(getCurrentUser()?.uid ?? "");
  const body = `<?xml version="1.0"?>
<d:searchrequest xmlns:d="DAV:" xmlns:oc="${OC}" xmlns:nc="${NC}"><d:basicsearch>
<d:select><d:prop><d:resourcetype/><d:getcontentlength/><d:getlastmodified/><d:getetag/><oc:fileid/><oc:permissions/><oc:size/><nc:metadata-oa-afdruk/><nc:metadata-oa-kenmerken/></d:prop></d:select>
<d:from><d:scope><d:href>/files/${uid}</d:href><d:depth>infinity</d:depth></d:scope></d:from>
<d:where>${waar}</d:where>
<d:orderby><d:order><d:prop><d:getlastmodified/></d:prop><d:descending/></d:order></d:orderby>
<d:limit><d:nresults>${maximaal}</d:nresults></d:limit>
</d:basicsearch></d:searchrequest>`;
  const wortel = `${location.origin}${(window as unknown as { OC?: { webroot?: string } }).OC?.webroot ?? ""}/remote.php/dav/`;
  const r = await fetch(wortel, { method: "SEARCH", headers: koppen({ "Content-Type": "text/xml" }), body });
  if (!r.ok) throw fout(r.status, "Zoeken in Nextcloud lukte niet");
  return leesMultistatus(await r.text());
}

function leesMultistatus(tekst: string): Bekend[] {
  const d = new DOMParser().parseFromString(tekst, "application/xml");
  const wortel = davWortel();
  const uit: Bekend[] = [];
  for (const resp of Array.from(d.getElementsByTagNameNS(DAV, "response"))) {
    const href = resp.getElementsByTagNameNS(DAV, "href")[0]?.textContent ?? "";
    const prop = (ns: string, n: string) => {
      for (const ps of Array.from(resp.getElementsByTagNameNS(DAV, "propstat"))) {
        if (!/ 200 /.test(ps.getElementsByTagNameNS(DAV, "status")[0]?.textContent ?? "")) continue;
        const el = ps.getElementsByTagNameNS(ns, n)[0];
        if (el) return el;
      }
      return null;
    };
    const absoluut = new URL(href, location.origin).href;
    const pad = decodeURIComponent(new URL(absoluut).pathname.slice(new URL(wortel).pathname.length)).replace(/\/$/, "") || "/";
    const isMap = !!prop(DAV, "resourcetype")?.getElementsByTagNameNS(DAV, "collection").length;
    const rechten = prop(OC, "permissions")?.textContent ?? "";
    const naam = pad === "/" ? "Alle bestanden" : pad.split("/").pop()!;
    const i: Bekend = {
      id: prop(OC, "fileid")?.textContent ?? absoluut,
      naam,
      map: pad.split("/").slice(0, -1).join("/") || "/",
      isMap,
      grootte: Number(prop(OC, "size")?.textContent ?? prop(DAV, "getcontentlength")?.textContent ?? 0),
      gewijzigd: Math.floor(Date.parse(prop(DAV, "getlastmodified")?.textContent ?? "") / 1000) || 0,
      // Een bestand: W (wijzigen). Een map: metadata wijzigen mag wie de map mag hernoemen (N) of erin mag maken (C).
      schrijfbaar: isMap ? /[NC]/.test(rechten) : rechten.includes("W"),
      metadata: { afdruk: prop(NC, "metadata-oa-afdruk")?.textContent || null, kenmerken: prop(NC, "metadata-oa-kenmerken")?.textContent || null },
      bron: absoluut,
      etag: prop(DAV, "getetag")?.textContent ?? undefined,
    };
    bekend.set(i.id, i);
    uit.push(i);
  }
  return uit;
}

class Fout extends Error {
  constructor(
    readonly status: number,
    melding: string,
  ) {
    super(melding);
  }
}

function fout(status: number, wat: string): Fout {
  if (status === 403) return new Fout(403, `${wat}: je hebt er geen rechten voor.`);
  if (status === 404) return new Fout(404, `${wat}: het bestaat niet meer.`);
  if (status === 412) return new Fout(409, "Het bestand is intussen gewijzigd, door iemand anders of in een editor. Kies het opnieuw; de assistent leest dan de nieuwe versie.");
  if (status === 423) return new Fout(423, "Het bestand is vergrendeld (open in een editor of door iemand anders).");
  if (status === 507) return new Fout(507, "Er is geen ruimte meer in je Nextcloud.");
  return new Fout(status || 500, `${wat} (Nextcloud gaf fout ${status}).`);
}

function item(id: string): Bekend {
  const i = bekend.get(id);
  if (!i) throw new Fout(404, "Dit bestand hoort niet (meer) bij de selectie.");
  return i;
}

const LEESBAAR = /\.(docx|docm|xlsx|xlsm|pptx|pptm|odt|ods|odp|pdf|txt|md|csv)$/i;
const SLEUTEL = { afdruk: "oa-afdruk", kenmerken: "oa-kenmerken" } as const;

/** Wat de iframe vraagt (zie Bron in oa-adapters/src/samenwerk/brug.ts). */
const bron = {
  async selectie() {
    const s = huidig;
    if (!s) return { programma: programma(), os: navigator.platform, module: modulekeuze, items: [] };
    let items: Bekend[];
    if (s.node.type === FileType.Folder) {
      // Een map: de map zelf, dan de documenten erin en de submappen die in het platform staan (zoals in Nemo).
      const [map, ...inhoud] = await propfind(s.node.source, 1);
      items = [map!, ...inhoud.filter((x) => !x.naam.startsWith(".") && (x.isMap ? !!x.metadata.afdruk : LEESBAAR.test(x.naam)))];
    } else if (s.meer.length > 1) {
      // Meer bestanden gekozen (menu bij een selectie): die, in de volgorde van de lijst.
      const map = await propfind(s.meer[0]!.source.replace(/\/[^/]+$/, ""), 1);
      const ids = new Set(s.meer.map((n) => String(n.fileid)));
      items = map.slice(1).filter((x) => ids.has(x.id));
    } else items = await propfind(s.node.source, 0);
    for (const n of [s.node, ...s.meer]) if (n.fileid) nodes.set(String(n.fileid), n);
    const module = modulekeuze;
    modulekeuze = null;
    return { programma: programma(), os: navigator.platform, module, items: items.map(zonderBron) };
  },
  async lees(id: string) {
    const i = item(id);
    const r = await fetch(i.bron, { headers: koppen() });
    if (!r.ok) throw fout(r.status, "Het bestand kon niet worden gelezen");
    i.etag = r.headers.get("etag") ?? i.etag;
    return await r.arrayBuffer();
  },
  async schrijf(id: string, data: Uint8Array) {
    const i = item(id);
    const r = await fetch(i.bron, { method: "PUT", headers: koppen(i.etag ? { "If-Match": i.etag } : {}), body: data as Uint8Array<ArrayBuffer> });
    if (!r.ok) throw fout(r.status, "Het bestand kon niet worden opgeslagen");
    i.etag = r.headers.get("etag") ?? r.headers.get("oc-etag") ?? undefined;
    i.grootte = data.length;
    vernieuw(id, { size: data.length, mtime: new Date() });
  },
  async zetMetadata(id: string, sleutel: "afdruk" | "kenmerken", waarde: string | null) {
    const i = item(id);
    const naam = SLEUTEL[sleutel];
    // Via de app, niet via PROPPATCH (zie MetadataController.php).
    const r = await fetch(generateOcsUrl("apps/officeassistent/api/v1/metadata/{id}", { id }), {
      method: "PUT",
      headers: koppen({ "OCS-APIRequest": "true", "Content-Type": "application/json", Accept: "application/json" }),
      body: JSON.stringify({ sleutel: naam, waarde }),
    });
    if (!r.ok) throw fout(r.status, "De metadata kon niet worden opgeslagen");
    i.metadata[sleutel] = waarde;
    // Een map: ook .oa-map in de map, zoals de verkenner op de eigen computer (gaat mee met de desktopclient).
    if (i.isMap && sleutel === "afdruk") await mapafdruk(i, waarde);
    vernieuw(id, { [`metadata-${naam}`]: waarde ?? undefined });
  },
  async inhoud(id: string) {
    return (await propfind(item(id).bron, 1)).slice(1).map(zonderBron);
  },
  async mapVan(id: string) {
    // De dichtstbijzijnde map erboven met een afdruk, hoogstens zes niveaus.
    let bron = item(id).bron.replace(/\/$/, "");
    const wortel = davWortel();
    for (let n = 0; n < 6; n++) {
      bron = bron.replace(/\/[^/]+$/, "");
      if (bron.length < wortel.length) break;
      const [m] = await propfind(bron, 0).catch(() => [] as Bekend[]);
      if (!m) break;
      try {
        const a = m.metadata.afdruk ? (JSON.parse(m.metadata.afdruk) as { identificatie?: string }) : null;
        if (a?.identificatie) return { identificatie: a.identificatie, naam: m.naam };
      } catch {
        /* geen geldige afdruk */
      }
      if (bron === wortel) break;
    }
    return null;
  },
  async verwijder(id: string) {
    const i = item(id);
    const r = await fetch(i.bron, { method: "DELETE", headers: koppen() });
    if (!r.ok && r.status !== 404) throw fout(r.status, "Het bestand kon niet worden verwijderd");
    const n = nodes.get(id);
    if (n) emit("files:node:deleted", n);
  },
  async tonen(id: string) {
    naarBestand(item(id), false);
  },
  async openen(id: string) {
    naarBestand(item(id), true);
  },
  async zoek(woorden: string[], niet: string[], maximaal: number) {
    const max = Math.min(Math.max(Number(maximaal) || 50, 1), 200);
    const gevonden = await zoekOpNaam(woorden.map((w) => String(w).toLowerCase()).filter(Boolean).slice(0, 10), max + 1);
    const uit = niet.map((w) => String(w).toLowerCase()).filter(Boolean);
    const items = gevonden.filter((i) => (i.isMap || LEESBAAR.test(i.naam)) && !uit.some((w) => i.naam.toLowerCase().includes(w)));
    return { items: items.slice(0, max).map(zonderBron), compleet: gevonden.length <= max };
  },
};

function zonderBron({ bron: _b, etag: _e, ...i }: Bekend): Item {
  return i;
}

async function mapafdruk(i: Bekend, waarde: string | null) {
  const doel = `${i.bron.replace(/\/$/, "")}/.oa-map`;
  if (waarde === null) {
    await fetch(doel, { method: "DELETE", headers: koppen() }).catch(() => undefined);
    return;
  }
  const a = JSON.parse(waarde) as Record<string, unknown>;
  const kort = Object.fromEntries(["identificatie", "versie", "objecttype", "objecttypeVersie", "model"].filter((k) => a[k] != null && a[k] !== "").map((k) => [k, a[k]]));
  await fetch(doel, { method: "PUT", headers: koppen({ "Content-Type": "application/json" }), body: `${JSON.stringify(kort, null, 1)}\n` }).catch(() => undefined);
}

/** De lijst van Bestanden bijwerken (tekentjes, grootte). */
function vernieuw(id: string, attributen: Record<string, unknown>) {
  const n = nodes.get(id);
  if (!n) return;
  try {
    n.update(attributen as Parameters<INode["update"]>[0]);
    emit("files:node:updated", n);
  } catch {
    /* de lijst komt bij de volgende keer openen goed */
  }
}

function naarBestand(i: Bekend, openen: boolean) {
  const router = (window as unknown as { OCP?: { Files?: { Router?: { goToRoute: (n: null, p: object, q: object) => void } } } }).OCP?.Files?.Router;
  const q = { dir: i.isMap ? `${i.map}/${i.naam}`.replace(/^\/\//, "/") : i.map, ...(openen && !i.isMap ? { openfile: "true" } : {}) };
  if (router) router.goToRoute(null, { view: "files", fileid: i.id }, q);
  else location.href = `${(window as unknown as { OC?: { webroot?: string } }).OC?.webroot ?? ""}/index.php/f/${i.id}${openen ? "?openfile=true" : ""}`;
}

function programma(): string {
  const v = (window as unknown as { OC?: { config?: { versionstring?: string; version?: string } } }).OC?.config;
  return `Nextcloud ${v?.versionstring ?? v?.version ?? ""} (Bestanden)`.replace(/\s+/g, " ");
}

// ---------------------------------------------------------------------------
// De iframe en wat de medewerker kiest
// ---------------------------------------------------------------------------

let huidig: { node: INode; meer: INode[] } | null = null;
let modulekeuze: string | null = null;
/** Meer bestanden via het menu: die horen bij elkaar tot de medewerker iets anders kiest. */
let laatsteSelectie: INode[] = [];
let frame: HTMLIFrameElement | null = null;

window.addEventListener("message", async (e: MessageEvent) => {
  if (!frame || e.source !== frame.contentWindow || e.origin !== herkomst) return;
  const d = e.data as { oa?: string; id?: number; methode?: keyof typeof bron; args?: unknown[] };
  if (d?.oa !== "bron" || typeof d.id !== "number" || !d.methode || !(d.methode in bron)) return;
  const antwoord = (w: object, overdracht: Transferable[] = []) => frame?.contentWindow?.postMessage({ oa: "bron-antwoord", id: d.id, ...w }, herkomst, overdracht);
  try {
    const waarde = await (bron[d.methode] as (...a: unknown[]) => Promise<unknown>)(...(d.args ?? []));
    antwoord({ ok: true, waarde }, waarde instanceof ArrayBuffer ? [waarde] : []);
  } catch (x) {
    antwoord({ ok: false, status: (x as Fout).status ?? 500, melding: (x as Error).message });
  }
});

function kies(node: INode, meer: INode[] = []) {
  const zelfde = huidig && huidig.node.source === node.source && huidig.meer.length === meer.length && huidig.meer.every((n, i) => n.source === meer[i]?.source);
  huidig = { node, meer };
  if (!zelfde || modulekeuze) frame?.contentWindow?.postMessage({ oa: "selectie", module: modulekeuze ?? undefined }, herkomst);
}

// ---------------------------------------------------------------------------
// Voorbeeld of assistent
// ---------------------------------------------------------------------------
// Boven de tabbladen toont Nextcloud een voorbeeld van het bestand (tot 250 px
// hoog). Samen met de assistent past dat niet in beeld; daarom toont het
// tabblad één van de twee, met een knop om te wisselen. De keuze blijft bewaard.

const VOORBEELD_SLEUTEL = "officeassistent.voorbeeld";
const VERBORGEN = "oa-zonder-voorbeeld";

function voorbeeldGekozen(): boolean {
  try {
    return localStorage.getItem(VOORBEELD_SLEUTEL) === "ja";
  } catch {
    return false;
  }
}

function bewaarVoorbeeld(ja: boolean) {
  try {
    if (ja) localStorage.setItem(VOORBEELD_SLEUTEL, "ja");
    else localStorage.removeItem(VOORBEELD_SLEUTEL);
  } catch {
    /* geen opslag: alleen voor nu */
  }
}

if (!document.getElementById("officeassistent-stijl")) {
  const st = document.createElement("style");
  st.id = "officeassistent-stijl";
  st.textContent = `
.app-sidebar.${VERBORGEN} .app-sidebar-header__figure { display: none !important; }
.app-sidebar.${VERBORGEN} .app-sidebar-header__desc { padding-inline-end: calc(var(--default-clickable-area, 34px) + var(--app-sidebar-close-button-offset, 8px) + 4px) !important; }
officeassistent-zijbalk { display: flex; flex-direction: column; }
officeassistent-zijbalk .oa-wissel { display: flex; justify-content: flex-end; align-items: center; gap: 8px; padding: 2px 4px 4px; }
officeassistent-zijbalk .oa-wissel span { color: var(--color-text-maxcontrast); font-size: 0.9em; margin-inline-end: auto; }
officeassistent-zijbalk .oa-wissel button { min-height: 30px; padding: 2px 10px; border-radius: var(--border-radius-element, 8px); border: 1px solid var(--color-border-maxcontrast); background: var(--color-main-background); color: var(--color-main-text); cursor: pointer; font: inherit; }
officeassistent-zijbalk .oa-wissel button:hover { background: var(--color-background-hover); }
officeassistent-zijbalk .oa-wissel button:focus-visible { outline: 2px solid var(--color-primary-element); outline-offset: 2px; }
officeassistent-zijbalk iframe { border: 0; width: 100%; display: block; flex: none; }
`;
  document.head.append(st);
}

class Zijbalk extends HTMLElement {
  private _node: INode | null = null;
  private _actief = false;
  private knop: HTMLButtonElement | null = null;
  private uitleg: HTMLSpanElement | null = null;
  private waarnemer: ResizeObserver | null = null;
  private readonly pas = () => this.pasHoogteAan();

  set node(n: INode) {
    this._node = n;
    // Het bestand in de zijbalk hoort bij de laatste selectie via het menu: dan die hele selectie.
    const meer = laatsteSelectie.some((x) => x.source === n.source) ? laatsteSelectie : [];
    if (!meer.length) laatsteSelectie = [];
    kies(n, meer);
    // Een ander bestand heeft misschien wel of geen voorbeeld.
    requestAnimationFrame(() => this.toon());
  }
  get node(): INode {
    return this._node!;
  }

  // Nextcloud zet dit op true als dit tabblad het actieve is.
  set active(ja: boolean) {
    this._actief = ja;
    this.toon();
  }
  get active(): boolean {
    return this._actief;
  }

  private zijbalk(): HTMLElement | null {
    return this.closest<HTMLElement>(".app-sidebar") ?? document.querySelector<HTMLElement>(".app-sidebar");
  }

  /** Voorbeeld of assistent tonen, naar de keuze van de medewerker; alleen zolang dit tabblad actief is. */
  private toon() {
    const balk = this.zijbalk();
    const voorbeeld = voorbeeldGekozen();
    const verberg = this._actief && this.isConnected && !voorbeeld;
    balk?.classList.toggle(VERBORGEN, verberg);
    const heeftVoorbeeld = !!balk?.querySelector(".app-sidebar-header__figure");
    if (this.knop) {
      this.knop.hidden = !heeftVoorbeeld;
      this.knop.textContent = voorbeeld ? "Assistent tonen" : "Voorbeeld tonen";
      this.knop.setAttribute("aria-pressed", String(voorbeeld));
    }
    if (this.uitleg) {
      this.uitleg.hidden = !(heeftVoorbeeld && voorbeeld);
      this.uitleg.textContent = "Het voorbeeld staat boven.";
    }
    if (frame && this.contains(frame)) frame.style.display = heeftVoorbeeld && voorbeeld ? "none" : "block";
    requestAnimationFrame(this.pas);
  }

  /** De assistent vult de ruimte tot onder in de zijbalk, en niet verder. */
  private pasHoogteAan() {
    if (!frame || !this.contains(frame) || frame.style.display === "none") return;
    const balk = this.zijbalk();
    const onder = Math.min(window.innerHeight, balk ? balk.getBoundingClientRect().bottom : window.innerHeight);
    const boven = frame.getBoundingClientRect().top;
    frame.style.height = `${Math.max(320, Math.floor(onder - boven - 4))}px`;
  }

  connectedCallback() {
    if (this.querySelector("iframe")) {
      this.toon();
      return;
    }
    if (!basis) {
      this.innerHTML = '<p style="padding:12px">Het adres van de Office Assistent is niet ingesteld. Vraag de beheerder: <code>occ config:app:set officeassistent basis --value=https://oa.…</code></p>';
      return;
    }
    const balk = document.createElement("div");
    balk.className = "oa-wissel";
    this.uitleg = document.createElement("span");
    this.knop = document.createElement("button");
    this.knop.type = "button";
    this.knop.title = "Wissel tussen het voorbeeld van het bestand en de assistent";
    this.knop.addEventListener("click", () => {
      bewaarVoorbeeld(!voorbeeldGekozen());
      this.toon();
    });
    balk.append(this.uitleg, this.knop);

    const f = document.createElement("iframe");
    const hash = new URLSearchParams({ brug: "bericht", ouder: location.origin, ...(modulekeuze ? { module: modulekeuze } : {}) });
    f.src = `${basis}/verkenner#${hash}`;
    f.title = "Office Assistent";
    f.allow = "clipboard-write";
    f.style.height = "calc(100vh - 220px)";
    this.append(balk, f);
    frame = f;

    window.addEventListener("resize", this.pas);
    const zb = this.zijbalk();
    if (zb && "ResizeObserver" in window) {
      // De kop van de zijbalk verandert van hoogte (ander bestand, wel of geen voorbeeld).
      this.waarnemer = new ResizeObserver(() => this.toon());
      const kop = zb.querySelector(".app-sidebar-header");
      if (kop) this.waarnemer.observe(kop);
      this.waarnemer.observe(zb);
    }
    this.toon();
  }

  disconnectedCallback() {
    if (frame && this.contains(frame)) frame = null;
    this.zijbalk()?.classList.remove(VERBORGEN);
    document.querySelector(".app-sidebar")?.classList.remove(VERBORGEN);
    window.removeEventListener("resize", this.pas);
    this.waarnemer?.disconnect();
    this.waarnemer = null;
  }
}

registerSidebarTab({
  id: TAB,
  // Kort: de tabbladen in de zijbalk zijn smal ("Office Assistent" wordt afgekapt).
  displayName: "Assistent",
  iconSvgInline: ICOON,
  order: 5,
  tagName: "officeassistent-zijbalk",
  enabled: ({ node }) => node.type === FileType.Folder || LEESBAAR.test(node.basename),
  async onInit() {
    if (!customElements.get("officeassistent-zijbalk")) customElements.define("officeassistent-zijbalk", Zijbalk);
  },
});

// ---------------------------------------------------------------------------
// Het menu
// ---------------------------------------------------------------------------

function openZijbalk(nodes: INode[], module: string | null) {
  modulekeuze = module;
  laatsteSelectie = nodes.length > 1 ? nodes : [];
  const zijbalk = getSidebar();
  const eerste = nodes[0]!;
  if (zijbalk.isOpen && zijbalk.node?.source === eerste.source) {
    zijbalk.setActiveTab(TAB);
    kies(eerste, laatsteSelectie);
  } else zijbalk.open(eerste, TAB);
}

const geschikt = (nodes: INode[]) => nodes.length > 0 && nodes.every((n) => n.type === FileType.Folder || LEESBAAR.test(n.basename));

registerFileAction({
  id: "officeassistent",
  displayName: () => "Office Assistent",
  iconSvgInline: () => ICOON,
  enabled: ({ nodes }) => !!basis && geschikt(nodes),
  order: 25,
  exec: async () => null,
});

for (const [id, naam, module] of [
  ["officeassistent-openen", "Assistent openen", null],
  ["officeassistent-meta", "Metadateren", "meta"],
  ["officeassistent-clas", "Classificeren", "clas"],
  ["officeassistent-flow", "Workflow", "flow"],
] as const) {
  registerFileAction({
    id,
    parent: "officeassistent",
    displayName: () => naam,
    iconSvgInline: () => ICOON,
    enabled: ({ nodes }) => !!basis && geschikt(nodes),
    exec: async ({ nodes }) => {
      openZijbalk(nodes, module);
      return null;
    },
    execBatch: async ({ nodes }) => {
      openZijbalk(nodes, module);
      return nodes.map(() => null);
    },
  });
}

// ---------------------------------------------------------------------------
// Tekentjes in de lijst
// ---------------------------------------------------------------------------

registerFileAction({
  id: "officeassistent-tekens",
  displayName: () => "Office Assistent",
  title: ({ nodes }) => tekensVan(nodes[0]!).map((t) => t.uitleg).join(" · "),
  iconSvgInline: () => ICOON,
  enabled: ({ nodes }) => nodes.length === 1 && tekensVan(nodes[0]!).length > 0,
  // Alleen renderInline (geen inline): dan toont Bestanden de tekentjes zonder knop en zonder menu-item.
  async renderInline({ nodes }) {
    const t = tekensVan(nodes[0]);
    if (!t.length) return null;
    const span = document.createElement("span");
    span.className = "officeassistent-tekens";
    span.style.cssText = "display:inline-flex;gap:2px;align-items:center;margin-inline-end:6px";
    span.title = t.map((x) => x.uitleg).join("\n");
    span.style.cursor = "pointer";
    span.addEventListener("click", (e) => {
      e.stopPropagation();
      openZijbalk([nodes[0]], null);
    });
    for (const x of t) {
      const i = document.createElement("span");
      i.innerHTML = TEKENS[x.kenmerk]!;
      i.style.cssText = "display:inline-flex;width:16px;height:16px";
      i.setAttribute("aria-label", x.uitleg);
      i.setAttribute("role", "img");
      span.append(i);
    }
    return span;
  },
  exec: async ({ nodes }) => {
    openZijbalk(nodes, null);
    return null;
  },
  order: -50,
});
