/**
 * De brug van de verkennerpagina voor een samenwerkomgeving (Nextcloud,
 * straks SharePoint): dezelfde vragen als de brug op de eigen computer
 * (verkenner-linux/oa_verkenner/brug.py), maar de bestanden komen van een
 * Bron: de omgeving zelf (de app in Nextcloud), die alleen leest, schrijft en
 * metadata bijhoudt. Wat er met de bytes gebeurt (tekst, eigenschappen,
 * afdruk), doet deze pagina; dan hoeft de app in de omgeving bijna nooit bij.
 *
 * Schrijven gaat via een werkkopie in het geheugen: alle wijzigingen van één
 * handeling (afdruk, documenteigenschappen) gaan in één keer terug, kort na
 * de laatste. Elke upload is in de samenwerkomgeving een versie.
 */
import * as b from "./bestanden";

/** Een bestand of map zoals de omgeving het geeft. */
export interface BronItem {
  id: string;
  naam: string;
  /** De map waarin het staat, zoals de medewerker die kent (pad in de omgeving). */
  map: string;
  isMap: boolean;
  grootte: number;
  /** Seconden sinds 1970. */
  gewijzigd: number;
  schrijfbaar: boolean;
  /** Wat de omgeving bij het bestand bewaart (Nextcloud: metadata). */
  metadata: { afdruk?: string | null; kenmerken?: string | null };
}

export interface BronSelectie {
  /** Bijvoorbeeld "Nextcloud 33.0.11 (Bestanden)". */
  programma: string;
  os: string;
  module?: string | null;
  items: BronItem[];
}

/** Wat de omgeving moet kunnen; de rest doet de pagina. */
export interface Bron {
  selectie(): Promise<BronSelectie>;
  lees(id: string): Promise<Uint8Array>;
  /** Schrijft het bestand terug (één versie); faalt als het intussen door iemand anders is gewijzigd. */
  schrijf(id: string, data: Uint8Array): Promise<void>;
  /** Metadata van het bestand of de map; null haalt haar weg. */
  zetMetadata(id: string, sleutel: "afdruk" | "kenmerken", waarde: string | null): Promise<void>;
  /** Wat er in een map staat (niet dieper). */
  inhoud(id: string): Promise<BronItem[]>;
  /** De dichtstbijzijnde map erboven met een afdruk. */
  mapVan(id: string): Promise<{ identificatie: string; naam: string } | null>;
  verwijder(id: string): Promise<void>;
  tonen(id: string): Promise<void>;
  openen(id: string): Promise<void>;
  /** Op naam zoeken in de bestanden van de medewerker (OA-ontwerp woo, fase 3); niet elke omgeving kan het. */
  zoek?(woorden: string[], niet: string[], maximaal: number): Promise<{ items: BronItem[]; compleet: boolean }>;
}

type Antwoord = { status: number; lichaam: unknown };
type Kopie = { data: Uint8Array; vuil: boolean; timer?: ReturnType<typeof setTimeout>; fout?: string; bezig?: Promise<void> };

const WACHT = 1500;

export class BrugSamenwerk {
  private items = new Map<string, BronItem>();
  /** Uit de laatste zoekvraag: aan te wijzen (tonen, openen, de afdruk) zonder bij de selectie te horen. */
  private gevonden = new Map<string, BronItem>();
  private volgorde: string[] = [];
  private kopieen = new Map<string, Kopie>();
  private selectie: BronSelectie | null = null;

  constructor(
    private readonly bron: Bron,
    private readonly pdfTekst?: b.PdfTekst,
    /** Na een schrijfactie (de omgeving kan haar lijst bijwerken). */
    private readonly gewijzigd: (id: string) => void = () => undefined,
  ) {}

  /** Zoals window.pywebview.api.vraag: nooit een uitzondering, altijd {status, lichaam}. */
  async vraag(methode: string, adres: string, lichaam: unknown): Promise<Antwoord> {
    try {
      return { status: 200, lichaam: await this.antwoord(methode.toUpperCase(), adres, (lichaam ?? {}) as Record<string, unknown>) };
    } catch (e) {
      if (e instanceof b.BestandFout) return { status: e.status, lichaam: { fout: "bestand", melding: e.message } };
      return { status: 500, lichaam: { fout: "intern", melding: `Er ging iets mis met het bestand: ${(e as Error).message}` } };
    }
  }

  /** Alles wat nog in de werkkopie wacht, nu terugzetten (bij sluiten van de pagina). */
  async spoel(): Promise<void> {
    await Promise.all([...this.kopieen.keys()].map((id) => this.schrijfTerug(id)));
  }

  private item(id: string): BronItem {
    const i = this.items.get(id) ?? this.gevonden.get(id);
    if (!i) throw new b.BestandFout(404, "Dit bestand hoort niet (meer) bij de selectie. Kies het opnieuw.");
    return i;
  }

  private async antwoord(methode: string, adres: string, lichaam: Record<string, unknown>): Promise<unknown> {
    const u = new URL(adres, "http://brug");
    const delen = u.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    if (delen.length === 1 && delen[0] === "status" && methode === "GET") return this.status();
    if (delen.length === 1 && delen[0] === "zoek" && methode === "GET") {
      if (!this.bron.zoek) throw new b.BestandFout(501, "Zoeken in de bestanden kan in deze omgeving niet.");
      const woorden = u.searchParams.getAll("woord").filter((w) => w.trim()).slice(0, 10);
      const niet = u.searchParams.getAll("niet").filter((w) => w.trim()).slice(0, 10);
      const max = Math.min(Math.max(Number(u.searchParams.get("max")) || 50, 1), 200);
      if (!woorden.length) return { bestanden: [], compleet: true };
      const r = await this.bron.zoek(woorden, niet, max);
      this.gevonden = new Map(r.items.map((x) => [x.id, x]));
      const programma = this.selectie?.programma.replace(/\s*\(.*\)$/, "").replace(/\s+[\d.]+$/, "") || "Samenwerkomgeving";
      return { bestanden: await Promise.all(r.items.map(async (i) => ({ ...(await this.beschrijving(i, false)), schijf: programma }))), compleet: r.compleet };
    }
    if (delen[0] !== "bestand" || !delen[1]) throw new b.BestandFout(404, `Onbekende vraag: ${methode} ${u.pathname}`);
    const id = delen[1];
    const i = this.item(id);
    const actie = delen[2] ?? "";
    switch (`${methode} ${actie}`) {
      case "GET ":
        return this.beschrijving(i, true);
      case "DELETE ":
        if (i.isMap) {
          await this.bron.zetMetadata(id, "afdruk", null);
          await this.bron.zetMetadata(id, "kenmerken", null).catch(() => undefined);
          i.metadata = {};
        } else {
          this.kopieen.delete(id);
          await this.bron.verwijder(id);
          this.items.delete(id);
          this.volgorde = this.volgorde.filter((x) => x !== id);
        }
        this.gewijzigd(id);
        return {};
      case "GET inhoud":
        if (i.isMap) return { html: b.mapHtml(i.naam, (await this.bron.inhoud(id)).filter((x) => x.isMap || b.soort(x.naam) !== "overig").map((x) => x.naam)) };
        return { html: await b.inhoudHtml(i.naam, await this.data(id), this.pdfTekst) };
      case "GET mapinhoud":
        if (!i.isMap) throw new b.BestandFout(400, "Dit is geen map.");
        return {
          inhoud: (await this.bron.inhoud(id))
            .filter((x) => !x.naam.startsWith(".") && (x.isMap || b.soort(x.naam) !== "overig"))
            .map((x) => {
              const a = b.leesAfdrukTekst(x.metadata.afdruk);
              return { naam: x.naam, ...(x.isMap ? { map: true } : {}), ...(a ? { identificatie: a.identificatie } : {}) };
            }),
        };
      case "GET map":
        return { map: await this.bron.mapVan(id) };
      case "GET data": {
        if (i.isMap) throw new b.BestandFout(400, "Een map heeft geen inhoud om vast te leggen.");
        if (i.grootte > 200 * 1024 * 1024) throw new b.BestandFout(413, "Dit bestand is groter dan 200 MB; dat legt de assistent niet vast.");
        const d = await this.data(id);
        return { formaat: b.formaat(i.naam), mediaType: b.mediatype(i.naam), data: b.base64(d), sha256: await b.sha256(d) };
      }
      case "GET afdruk":
        return { afdruk: await this.afdruk(i) };
      case "PUT afdruk": {
        const a = lichaam.afdruk as b.Afdruk | undefined;
        if (!a || typeof a !== "object" || !a.identificatie) throw new b.BestandFout(400, "Geen geldige afdruk.");
        if (!i.schrijfbaar) throw new b.BestandFout(403, `Je mag dit bestand niet wijzigen: ${i.naam}`);
        const tekst = b.afdrukTekst(a);
        // Altijd in de metadata van de omgeving (zo herkent iedereen het stuk in de lijst) ...
        await this.bron.zetMetadata(id, "afdruk", tekst);
        i.metadata.afdruk = tekst;
        // ... en bij kantoorbestanden en pdf ook in het bestand zelf (herkenbaar als het gemaild of gedownload wordt),
        // tenzij de medewerker een ondertekend bestand ongemoeid wil laten.
        let waar = i.isMap ? "map" : "attribuut";
        if (b.heeftEigenschappen(i.naam) && !lichaam.alleenErnaast) {
          await this.wijzig(id, (d) => b.zetEigen(i.naam, d, b.AFDRUK, tekst));
          waar = "bestand";
        }
        this.gewijzigd(id);
        return { waar };
      }
      case "GET eigenschappen":
        return i.isMap ? { standaard: {}, eigen: {} } : b.eigenschappen(i.naam, await this.data(id));
      case "GET ondertekening":
        return { ondertekening: i.isMap ? null : b.ondertekening(i.naam, await this.data(id)) };
      case "DELETE ondertekening": {
        if (i.isMap) return { ondertekening: null };
        if (!i.schrijfbaar) throw new b.BestandFout(403, `Je mag dit bestand niet wijzigen: ${i.naam}`);
        await this.wijzig(id, (d) => b.zonderOndertekening(i.naam, d));
        this.gewijzigd(id);
        return { ondertekening: b.ondertekening(i.naam, await this.data(id)) };
      }
      case "PUT eigenschap": {
        const naam = String(lichaam.naam ?? "");
        const waarde = lichaam.waarde as string | null | undefined;
        if (!naam) throw new b.BestandFout(400, "Geen naam.");
        if (!i.schrijfbaar) throw new b.BestandFout(403, `Je mag dit bestand niet wijzigen: ${i.naam}`);
        if (lichaam.standaard) await this.wijzig(id, (d) => b.zetStandaard(i.naam, d, naam, waarde == null ? "" : String(waarde)));
        else await this.wijzig(id, (d) => b.zetEigen(i.naam, d, naam, waarde == null || waarde === "" ? null : String(waarde)));
        this.gewijzigd(id);
        return {};
      }
      case "PUT kenmerken": {
        const k = Object.fromEntries(b.VELDEN.filter((n) => lichaam[n] !== undefined && lichaam[n] !== null && lichaam[n] !== "").map((n) => [n, lichaam[n]]));
        const tekst = JSON.stringify(k);
        if (tekst !== (i.metadata.kenmerken ?? "") && i.schrijfbaar) {
          // Wie alleen mag lezen, kan de kenmerken niet bijwerken; dan blijft wat er stond.
          await this.bron.zetMetadata(id, "kenmerken", tekst).then(
            () => {
              i.metadata.kenmerken = tekst;
              this.gewijzigd(id);
            },
            () => undefined,
          );
        }
        return { kenmerken: this.kenmerken(i) };
      }
      case "POST tonen":
        await this.bron.tonen(id);
        return {};
      case "POST openen":
        await this.spoelEen(id);
        await this.bron.openen(id);
        return {};
      case "POST opslaan":
        await this.schrijfTerug(id);
        return { opslaan: this.opslaanStand(id) };
    }
    throw new b.BestandFout(404, `Onbekende vraag: ${methode} ${u.pathname}`);
  }

  private async status() {
    // Wat nog in de werkkopie wacht, eerst terug: een nieuwe selectie kan een ander bestand zijn.
    const s = await this.bron.selectie();
    this.selectie = s;
    const oud = this.items;
    this.items = new Map(s.items.map((x) => [x.id, x]));
    this.volgorde = s.items.map((x) => x.id);
    for (const id of oud.keys()) if (!this.items.has(id) && this.kopieen.has(id)) void this.schrijfTerug(id);
    // Wat alleen gelezen was, opnieuw ophalen: iemand kan het bestand intussen hebben gewijzigd.
    for (const [id, k] of this.kopieen) if (!k.vuil && !k.bezig) this.kopieen.delete(id);
    return {
      versie: "samenwerk",
      os: s.os,
      programma: s.programma,
      module: s.module ?? null,
      ingebed: true,
      bestanden: await Promise.all(this.volgorde.map((id) => this.beschrijving(this.items.get(id)!, false))),
    };
  }

  private async beschrijving(i: BronItem, metBestand: boolean) {
    // Eén bestand gekozen: ook de afdruk in het bestand zelf (een kopie die nog geen metadata heeft).
    if (metBestand && !i.isMap && !b.leesAfdrukTekst(i.metadata.afdruk) && b.heeftEigenschappen(i.naam)) await this.afdruk(i).catch(() => null);
    return {
      id: i.id,
      naam: i.naam,
      map: i.map,
      soort: b.soort(i.naam, i.isMap),
      formaat: i.isMap ? null : b.formaat(i.naam),
      grootte: i.grootte,
      gewijzigd: i.gewijzigd,
      schrijfbaar: i.schrijfbaar,
      kanAfdruk: i.schrijfbaar,
      eigenschappen: b.heeftEigenschappen(i.naam),
      ondertekening: true,
      kenmerken: this.kenmerken(i),
      opslaan: this.opslaanStand(i.id),
    };
  }

  /** De afdruk: uit de metadata; anders uit het bestand (en dan meteen in de metadata, als dat mag). */
  private async afdruk(i: BronItem): Promise<b.Afdruk | null> {
    const m = b.leesAfdrukTekst(i.metadata.afdruk);
    if (m || i.isMap || !b.heeftEigenschappen(i.naam)) return m;
    const a = b.leesAfdruk(i.naam, await this.data(i.id));
    if (a && i.schrijfbaar) {
      const tekst = b.afdrukTekst(a);
      await this.bron.zetMetadata(i.id, "afdruk", tekst).then(() => (i.metadata.afdruk = tekst), () => undefined);
    }
    return a;
  }

  private kenmerken(i: BronItem): Record<string, unknown> {
    let k: Record<string, unknown> = {};
    try {
      k = i.metadata.kenmerken ? (JSON.parse(i.metadata.kenmerken) as Record<string, unknown>) : {};
    } catch {
      k = {};
    }
    const a = b.leesAfdrukTekst(i.metadata.afdruk);
    if (a) {
      // De afdruk wint: een kopie van een ander stuk heeft een andere.
      if (k.identificatie && k.identificatie !== a.identificatie) k = {};
      k.identificatie ??= a.identificatie;
      k.objecttype ??= a.objecttype;
      if (!i.isMap) k.versie ??= a.versie;
    } else if (k.identificatie) k = {};
    return Object.fromEntries(Object.entries(k).filter(([, v]) => v !== null && v !== undefined && v !== ""));
  }

  // -- werkkopie ------------------------------------------------------------

  private async data(id: string): Promise<Uint8Array> {
    const k = this.kopieen.get(id);
    if (k) return k.data;
    const data = await this.bron.lees(id);
    this.kopieen.set(id, { data, vuil: false });
    return data;
  }

  private async wijzig(id: string, f: (d: Uint8Array) => Uint8Array): Promise<void> {
    const nieuw = f(await this.data(id));
    const k = this.kopieen.get(id)!;
    if (nieuw === k.data) return;
    k.data = nieuw;
    k.vuil = true;
    clearTimeout(k.timer);
    k.timer = setTimeout(() => void this.schrijfTerug(id), WACHT);
  }

  private async spoelEen(id: string) {
    if (this.kopieen.get(id)?.vuil) await this.schrijfTerug(id);
  }

  private async schrijfTerug(id: string): Promise<void> {
    const k = this.kopieen.get(id);
    if (!k) return;
    clearTimeout(k.timer);
    if (k.bezig) await k.bezig;
    if (!k.vuil) return;
    const data = k.data;
    k.bezig = this.bron.schrijf(id, data).then(
      () => {
        if (k.data === data) k.vuil = false;
        k.fout = undefined;
        const i = this.items.get(id);
        if (i) i.grootte = data.length;
        this.gewijzigd(id);
      },
      (e: Error) => {
        k.fout = e.message;
      },
    );
    await k.bezig;
    k.bezig = undefined;
  }

  private opslaanStand(id: string): { wacht?: boolean; fout?: string } | null {
    const k = this.kopieen.get(id);
    if (!k?.vuil) return null;
    return k.fout ? { wacht: true, fout: k.fout } : { wacht: true };
  }
}
