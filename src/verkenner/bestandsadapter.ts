import {
  LEES,
  type Adapter,
  type Afdruk,
  type BestandInMap,
  type Documenteigenschappen,
  type MapVanBestand,
  type Informatieobject,
  type Inhoud,
  type Melding,
  type Standaardeigenschap,
  type Vermogen,
  type Werkomgeving,
} from "@digitaalgemeengoed/oa-contract";

/**
 * De verkenner op de eigen computer (Nemo), via de brug van oa-verkenner.
 * Eén adapter per bestand: de assistent werkt hier niet op een open document
 * maar op een bestand dat de medewerker in de verkenner koos. Zie
 * verkenner-linux/oa_verkenner/brug.py.
 *
 * Wat kan: de tekst lezen (voor suggesties), het bestand zelf vastleggen,
 * de identificatie (afdruk) en de documenteigenschappen in het bestand
 * schrijven (docx, odt …; bij andere bestanden de afdruk als kenmerk van het
 * bestandssysteem). Wat niet kan: de inhoud wijzigen; daarvoor is er de
 * editor.
 */

export interface BestandInfo {
  id: string;
  naam: string;
  map: string;
  /** map: een map (in het platform eventueel een map, dossier of zaak). */
  soort: "ooxml" | "odf" | "tekst" | "pdf" | "map" | "overig";
  formaat: string | null;
  /** Netwerkschijf: wijzigingen wachten nog op terugzetten, of dat mislukte. */
  opslaan?: { wacht?: boolean; fout?: string } | null;
  grootte: number;
  gewijzigd: number;
  schrijfbaar: boolean;
  kanAfdruk: boolean;
  /** De brug kan documenteigenschappen in dit bestand (kantoorbestanden, en pdf vanaf verkenner 0.11.0). */
  eigenschappen?: boolean;
  /** De brug kent digitale handtekeningen (GET/DELETE …/ondertekening). */
  ondertekening?: boolean;
  kenmerken: Kenmerken;
}

/** Een digitale handtekening in het bestand (zie bestanden.py en samenwerk/pdfbestand.ts). */
export interface Ondertekening {
  formaat: "pdf" | "ooxml" | "odf";
  ondertekend: boolean;
  aantal: number;
  namen: string[];
  geenWijzigingen: boolean;
  /** Pdf: de handtekening blijft geldig voor de ondertekende versie als de assistent er iets achter zet. */
  blijftGeldig: boolean;
  kanVerwijderen: boolean;
}

/** Wat de medewerker kiest bij een ondertekend bestand. */
export type KeuzeOndertekening = "laten" | "verwijderen" | "niet";
export type VraagOndertekening = (o: Ondertekening, naam: string) => Promise<KeuzeOndertekening>;

const KEUZE_SLEUTEL = (id: string) => `oa-ondertekening:${id}`;

/** Wat de verkenner bij het bestand toont (emblemen, kolommen); zie bestanden.py. */
export interface Kenmerken {
  identificatie?: string;
  objecttype?: string;
  versie?: number;
  status?: string;
  classificatie?: string;
  bewarenTot?: string;
  vergrendeld?: boolean;
  geanonimiseerd?: boolean;
  persoonlijk?: boolean;
  /** In het platform vernietigd of overgebracht: deze kopie hoort er niet meer. */
  vernietigd?: "vernietigd" | "overgebracht";
  bijgewerkt?: string;
  /** Zoals in de demo: legal hold (ook van de aggregatie), onder bewaartermijn, nog metadateren, vertrouwelijk, een wijzigingsvoorstel dat wacht. */
  legalHold?: boolean;
  bewaartermijn?: boolean;
  onvolledig?: boolean;
  vertrouwelijk?: boolean;
  voorstellen?: number;
  /** Zaaknummer of dossierkenmerk. */
  kenmerk?: string;
  /** Wie het laatst iets vastlegde in het platform. */
  gewijzigdDoor?: string;
  /** Bij een map: map, dossier of zaak, en de soort dossier (voor het pictogram). */
  aggregatie?: string;
  soort?: string;
}

/** Waarden van vertrouwelijkheid die we als vertrouwelijk tonen (eenvoudige lijst en RGBZ). */
const VERTROUWELIJK = new Set(["vertrouwelijk", "zaakvertrouwelijk", "confidentieel", "geheim", "zeer geheim"]);
const tekst = (w: unknown): string | undefined => (typeof w === "string" && w.trim() ? w.trim() : undefined);

export interface BrugStatus {
  versie: string;
  os: string;
  programma: string;
  module: string | null;
  /** Het paneel staat in de verkenner zelf (Nemo), niet in een eigen venster. */
  ingebed?: boolean;
  bestanden: BestandInfo[];
}

// ---------------------------------------------------------------------------
// Het berichtkanaal van de webweergave (zoals in de zijbalk van LibreOffice)
// ---------------------------------------------------------------------------

interface Kanaal {
  postMessage(bericht: unknown): void;
}
type Wachtend = { klaar: (w: unknown) => void; fout: (e: Error) => void };
const wachtend = new Map<number, Wachtend>();
let volgnummer = 0;

export function kanaal(): Kanaal | null {
  const w = globalThis as unknown as { webkit?: { messageHandlers?: { oaBrug?: Kanaal } } };
  return w.webkit?.messageHandlers?.oaBrug ?? (pywebview() ? { postMessage: () => undefined } : null);
}

/**
 * Windows: het naastvenster draait het paneel in WebView2 via pywebview; de
 * brug is dan een functie (window.pywebview.api.vraag) die een belofte teruggeeft.
 */
type Pywebview = { api?: { vraag?: (sleutel: string, methode: string, pad: string, lichaam: unknown) => Promise<{ status: number; lichaam: { melding?: string } }> } };
function pywebview(): Pywebview["api"] | null {
  if (lokaleBrug) return lokaleBrug;
  const w = globalThis as unknown as { pywebview?: Pywebview };
  return w.pywebview?.api?.vraag ? w.pywebview.api : null;
}

/**
 * Een brug in de pagina zelf (Nextcloud, SharePoint: src/samenwerk/brug.ts).
 * Werkt zoals die van pywebview: een functie die {status, lichaam} teruggeeft.
 */
let lokaleBrug: Pywebview["api"] | null = null;
export function zetLokaleBrug(vraag: NonNullable<NonNullable<Pywebview["api"]>["vraag"]>): void {
  lokaleBrug = { vraag };
}

/** Wacht (kort) tot de brug van het venster er is: in WebView2 komt die pas na het laden (pywebviewready). */
export function wachtOpKanaal(ms = 4000): Promise<boolean> {
  if (kanaal()) return Promise.resolve(true);
  return new Promise((klaar) => {
    const tijd = setTimeout(() => klaar(!!kanaal()), ms);
    globalThis.addEventListener?.("pywebviewready", () => (clearTimeout(tijd), klaar(!!kanaal())), { once: true });
  });
}

export class Brug {
  constructor(private readonly sleutel: string) {}

  vraag<T>(methode: string, pad: string, lichaam?: unknown): Promise<T> {
    const api = pywebview();
    if (api?.vraag) {
      return api.vraag(this.sleutel, methode, pad, lichaam ?? null).then((a) => {
        if (a && a.status >= 200 && a.status < 300) return a.lichaam as T;
        throw new Error(a?.lichaam?.melding ?? `De verkenner gaf fout ${a?.status ?? "onbekend"}`);
      });
    }
    const k = kanaal();
    if (!k) return Promise.reject(new Error("Deze pagina werkt alleen in het assistentvenster van de verkenner (oa-verkenner)."));
    const g = globalThis as unknown as { __oaBrugAntwoord?: (id: number, a: { status: number; lichaam: { melding?: string } }) => void };
    g.__oaBrugAntwoord ??= (id, a) => {
      const w = wachtend.get(id);
      if (!w) return;
      wachtend.delete(id);
      if (a.status >= 200 && a.status < 300) w.klaar(a.lichaam);
      else w.fout(new Error(a.lichaam?.melding ?? `De verkenner gaf fout ${a.status}`));
    };
    const id = ++volgnummer;
    return new Promise<T>((klaar, fout) => {
      const tijd = setTimeout(() => {
        wachtend.delete(id);
        fout(new Error("De assistent op deze computer antwoordt niet. Sluit het venster en kies opnieuw Office Assistent in de verkenner."));
      }, 120_000);
      wachtend.set(id, {
        klaar: (w) => (clearTimeout(tijd), klaar(w as T)),
        fout: (e) => (clearTimeout(tijd), fout(e)),
      });
      k.postMessage({ id, sleutel: this.sleutel, methode, pad, lichaam: lichaam ?? null });
    });
  }

  status(): Promise<BrugStatus> {
    return this.vraag<BrugStatus>("GET", "/status");
  }
}

// ---------------------------------------------------------------------------
// De adapter
// ---------------------------------------------------------------------------

const KANTOOR = new Set(["ooxml", "odf"]);

export class BestandAdapter implements Adapter {
  constructor(
    private readonly brug: Brug,
    readonly bestand: BestandInfo,
    private readonly omgeving: { programma: string; os: string },
    private readonly melden: (m: Melding) => void,
    /** Na elke schrijfactie: de verkenner toont de nieuwe kenmerken. */
    private readonly gewijzigd: () => void = () => undefined,
    /** Bij een ondertekend bestand: de medewerker vragen wat er moet gebeuren. */
    private readonly vraag?: VraagOndertekening,
  ) {}

  private besluit: Promise<boolean> | null = null;

  /**
   * Mag de assistent in dit bestand schrijven? Bij een digitaal ondertekend
   * bestand eerst de medewerker vragen (één keer; de keuze blijft bewaard):
   * de handtekening laten staan (pdf: die blijft geldig voor de ondertekende
   * versie), haar verwijderen, of niets in het bestand zetten (dan staat de
   * afdruk alleen naast het bestand en de metadata alleen in het platform).
   */
  private magInBestand(): Promise<boolean> {
    if (!this.bestand.ondertekening) return Promise.resolve(true);
    this.besluit ??= this.beslis().catch((e) => {
      this.besluit = null;
      throw e;
    });
    return this.besluit;
  }

  private async beslis(): Promise<boolean> {
    const { ondertekening: o } = await this.brug.vraag<{ ondertekening: Ondertekening | null }>("GET", `${this.pad}/ondertekening`);
    if (!o?.ondertekend) return true;
    let keuze: KeuzeOndertekening | null = null;
    try {
      const k = localStorage.getItem(KEUZE_SLEUTEL(this.bestand.id));
      if (k === "laten" || k === "niet") keuze = k;
    } catch {
      /* geen opslag */
    }
    if (keuze === "laten" && !o.blijftGeldig) keuze = null;
    keuze ??= this.vraag ? await this.vraag(o, this.bestand.naam) : "niet";
    if (keuze === "verwijderen") {
      await this.brug.vraag("DELETE", `${this.pad}/ondertekening`);
      this.gewijzigd();
      this.melden({ soort: "info", tekst: `De digitale handtekening is uit ${this.bestand.naam} gehaald. Onderteken (waarmerk) het document opnieuw als dat nodig is.` });
      return true;
    }
    try {
      localStorage.setItem(KEUZE_SLEUTEL(this.bestand.id), keuze);
    } catch {
      /* alleen voor nu */
    }
    if (keuze === "niet") this.melden({ soort: "info", tekst: `${this.bestand.naam} blijft ongewijzigd: de gegevens staan in het platform, de afdruk naast het bestand.` });
    return keuze === "laten";
  }

  private get pad() {
    return `/bestand/${encodeURIComponent(this.bestand.id)}`;
  }

  werkomgeving(): Werkomgeving {
    if (this.isMap()) {
      // Een map: geen inhoud om vast te leggen, wel een afdruk (.oa-map) en de namen erin (voor voorstellen).
      const v: Vermogen[] = ["inhoud-opleveren", "tonen"];
      if (this.bestand.kanAfdruk) v.push("afdruk-schrijven");
      return { ...this.naam(), vermogens: v, versie: this.omgeving.programma, platform: this.omgeving.os };
    }
    const v: Vermogen[] = ["inhoud-opleveren", "tonen", "bestand-opleveren"];
    if (this.bestand.kanAfdruk) v.push("afdruk-schrijven");
    if (KANTOOR.has(this.bestand.soort) || this.bestand.eigenschappen) {
      v.push("eigenschappen-lezen");
      if (this.bestand.schrijfbaar) v.push("eigenschap-schrijven", "standaardeigenschap-schrijven");
    }
    return { ...this.naam(), vermogens: v, versie: this.omgeving.programma, platform: this.omgeving.os };
  }

  /** Nemo (Linux) of de Windows Verkenner (het naastvenster): de brug zegt welk programma. */
  private naam(): { id: string; naam: string } {
    const p = this.omgeving.programma;
    if (/^nextcloud/i.test(p)) return { id: "nextcloud", naam: "Nextcloud" };
    if (/^sharepoint/i.test(p)) return { id: "sharepoint", naam: "SharePoint" };
    if (/^teams/i.test(p)) return { id: "teams", naam: "Microsoft Teams" };
    return /windows/i.test(p) ? { id: "verkenner-windows", naam: "Windows Verkenner" } : { id: "verkenner-nemo", naam: "Nemo (verkenner)" };
  }

  async leverInhoud(): Promise<Inhoud> {
    const { html } = await this.brug.vraag<{ html: string }>("GET", `${this.pad}/inhoud`);
    return { formaat: "html", mediaType: "text/html", codering: "tekst", data: html };
  }

  async vervangInhoud(): Promise<void> {
    throw new Error("In de verkenner wijzigt de assistent de inhoud niet. Open het bestand in de editor.");
  }

  toon(melding: Melding): void {
    this.melden(melding);
  }

  async leverBestand(): Promise<Inhoud> {
    const b = await this.brug.vraag<{ formaat: string; mediaType: string; data: string }>("GET", `${this.pad}/data`);
    return { formaat: b.formaat as Inhoud["formaat"], mediaType: b.mediaType, codering: "base64", data: b.data };
  }

  async leesAfdruk(): Promise<Afdruk | null> {
    return (await this.brug.vraag<{ afdruk: Afdruk | null }>("GET", `${this.pad}/afdruk`)).afdruk;
  }

  async schrijfAfdruk(afdruk: Afdruk): Promise<void> {
    const inBestand = this.isMap() || (await this.magInBestand());
    await this.brug.vraag("PUT", `${this.pad}/afdruk`, inBestand ? { afdruk } : { afdruk, alleenErnaast: true });
    this.gewijzigd();
  }

  async leesEigenschappen(): Promise<Documenteigenschappen> {
    return this.brug.vraag<Documenteigenschappen>("GET", `${this.pad}/eigenschappen`);
  }

  async schrijfStandaardeigenschap(naam: Standaardeigenschap, waarde: string): Promise<void> {
    if (!(await this.magInBestand())) return;
    await this.brug.vraag("PUT", `${this.pad}/eigenschap`, { naam, waarde, standaard: true });
    this.gewijzigd();
  }

  async schrijfDocumenteigenschap(naam: string, waarde: string): Promise<void> {
    if (!(await this.magInBestand())) return;
    await this.brug.vraag("PUT", `${this.pad}/eigenschap`, { naam, waarde });
    this.gewijzigd();
  }

  /** De map in de verkenner, met dit bestand geselecteerd. */
  async tonenInVerkenner(): Promise<void> {
    await this.brug.vraag("POST", `${this.pad}/tonen`);
  }

  /** Het stuk is vernietigd of overgebracht: dit bestand echt verwijderen (niet naar de prullenbak); bij een map alleen de markering. */
  async verwijderKopie(): Promise<void> {
    await this.brug.vraag("DELETE", this.pad);
    this.gewijzigd();
    // De selectie opnieuw lezen: dit bestand is er niet meer.
    globalThis.dispatchEvent?.(new CustomEvent("oa-verkenner-selectie", { detail: {} }));
  }

  /** Is dit een map (map, dossier of zaak in het platform)? */
  isMap(): boolean {
    return this.bestand.soort === "map";
  }

  /** De bestanden en mappen in deze map, met hun identificatie. */
  async mapInhoud(): Promise<BestandInMap[]> {
    return (await this.brug.vraag<{ inhoud: BestandInMap[] }>("GET", `${this.pad}/mapinhoud`)).inhoud;
  }

  /** De dichtstbijzijnde geregistreerde map waar dit bestand in staat. */
  async mapVanBestand(): Promise<MapVanBestand | null> {
    if (this.isMap()) return null;
    return (await this.brug.vraag<{ map: MapVanBestand | null }>("GET", `${this.pad}/map`)).map;
  }

  /** Het bestand openen in het programma dat erbij hoort (de editor). */
  async openen(): Promise<void> {
    await this.brug.vraag("POST", `${this.pad}/openen`);
  }

  /** Wat het platform over het stuk weet, naar de verkenner (emblemen en kolommen). */
  async zetKenmerken(k: Kenmerken): Promise<Kenmerken> {
    return (await this.brug.vraag<{ kenmerken: Kenmerken }>("PUT", `${this.pad}/kenmerken`, k)).kenmerken;
  }
}

/** De kenmerken van een stuk in het platform, voor de verkenner. */
export function kenmerkenVan(o: Informatieobject, nu = new Date()): Kenmerken {
  const laatste = o.versies.at(-1);
  const b = o.bewaren;
  const m = (o.metadata ?? {}) as Record<string, unknown>;
  return {
    identificatie: o.identificatie,
    objecttype: o.objecttype.naam,
    versie: laatste?.nummer,
    status: o.status ?? undefined,
    // Kort, zoals in de demo: het nummer en de naam van het resultaat ("11.1.6 Verleend"), niet de hele omschrijving.
    classificatie: b ? `${b.resultaat} ${b.klasse.split(" · ")[0]}`.trim() : (o.classificatie?.resultaat ?? undefined),
    bewarenTot: b ? (b.waardering === "blijvend-bewaren" ? "blijvend" : (b.archiefactiedatum ?? termijn(b.bewaartermijn))) : undefined,
    vergrendeld: !!o.vergrendeld,
    geanonimiseerd: laatste?.soort === "anonimisering",
    persoonlijk: o.aard === "persoonlijk",
    ...(o.vernietigd ? { vernietigd: o.vernietigd.soort === "overbrenging" ? ("overgebracht" as const) : ("vernietigd" as const) } : {}),
    bijgewerkt: nu.toISOString(),
    legalHold: !!o.legalHold,
    // Onder bewaartermijn: zakelijk en geclassificeerd (de opslag houdt het vast, Object Lock), behalve na vernietigen.
    bewaartermijn: !o.vernietigd && o.aard !== "persoonlijk" && !!b,
    onvolledig: !o.vernietigd && o.aard !== "persoonlijk" && (o as { volledigheid?: { volledig: boolean } }).volledigheid?.volledig === false,
    vertrouwelijk: VERTROUWELIJK.has(String(m.vertrouwelijkheid ?? m.vertrouwelijkheidaanduiding ?? m.beperkingGebruik ?? "").toLowerCase()),
    voorstellen: o.voorstellen ?? 0,
    kenmerk: tekst(m.zaaknummer) ?? tekst(m.kenmerk) ?? tekst(m.zaak) ?? tekst(m.zaakidentificatie) ?? tekst(m.dossier),
    gewijzigdDoor: o.laatsteWijziging?.door ?? undefined,
    aggregatie: o.aggregatie ?? undefined,
    soort: o.aggregatie === "dossier" ? tekst(m.soort) : undefined,
  };
}

/** "P5Y" → "5 jaar (nog niet ingegaan)": de termijn loopt pas vanaf de brondatum (definitief, of het afsluiten van het dossier). */
function termijn(t: string | undefined): string | undefined {
  const m = /^P(?:(\d+)Y)?(?:(\d+)M)?$/.exec(t ?? "");
  if (!m || (!m[1] && !m[2])) return t;
  return `${[m[1] ? `${m[1]} jaar` : "", m[2] ? `${m[2]} maanden` : ""].filter(Boolean).join(" en ")} (nog niet ingegaan)`;
}

/** Het object in het platform, met het cookie van de webweergave. */
export async function leesObject(identificatie: string): Promise<Informatieobject | null> {
  const r = await fetch(LEES.object(identificatie), { credentials: "same-origin", headers: { "x-oa-verzoek": "1" } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Het platform gaf fout ${r.status}`);
  return (await r.json()) as Informatieobject;
}
