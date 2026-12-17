import * as Y from "yjs";
import * as syncProtocol from "y-protocols/sync";
import * as awarenessProtocol from "y-protocols/awareness";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import type { SamenwerkAdapter } from "./adapter.js";
import { vingerafdruk } from "./adapter.js";
import { Modelbinding } from "./binding.js";

/**
 * De samenwerkmodule (W3): verbinding met de samenwerkdienst, het lokale
 * model, de binding met de editor, aanwezigheid en grendels. Het paneel
 * ziet alleen de toestand (SamenwerkStand) en roept de acties aan; het weet
 * niets van Yjs. Zie het ontwerp, "C4 niveau 3: componenten van de
 * samenwerkmodule in het paneel".
 */

/** Berichtsoorten, zoals oa-samenwerken/src/protocol.ts. */
export const SOORT = {
  sync: 0,
  awareness: 1,
  rol: 100,
  opslaan: 101,
  vastleggen: 102,
  vastgelegd: 103,
  nieuweVersie: 104,
  geweigerd: 105,
  afwijking: 106,
  modus: 107,
  toegangVraag: 108,
  toegangAntwoord: 109,
  toegangUitkomst: 110,
  gastheerOver: 111,
  toegangVragen: 112,
} as const;

export type Modus = "open" | "exclusief";
export type Besluit = "toelaten" | "lezen" | "weigeren" | "iedereen";

export interface Deelnemer {
  /** Yjs-clientnummer; uniek per verbinding. */
  client: number;
  sub: string;
  naam: string;
  initialen: string;
  kleur: string;
  editor: string;
  blok: string | null;
  /** De plek in de tekst van dat blok, in mijn model (omgerekend via een relatieve positie). */
  kolom: number | null;
  zelf: boolean;
  /** Langer dan 30 seconden niets gedaan. */
  gedimd: boolean;
}

/** Eén blok op de kaart van het document in het paneel. */
export interface KaartBlok {
  id: string;
  soort: "alinea" | "kop" | "lijst";
  niveau: number;
  lengte: number;
  /** Het begin van de tekst, voor de tooltip. */
  begin: string;
}

export interface Banner {
  id: number;
  soort: "uitnodiging" | "versie" | "geweigerd" | "verbinding" | "toegang" | "stijlen" | "info";
  tekst: string;
}

export interface SamenwerkStand {
  /**
   * uit: geen object; klaar: wel een object, niet in de kamer; verbinden;
   * verbonden; opnieuw: verbinding weg, wordt hersteld; fout: gestopt.
   */
  fase: "uit" | "klaar" | "verbinden" | "verbonden" | "opnieuw" | "fout";
  rol: "schrijven" | "lezen" | null;
  modus: Modus;
  gastheer: string | null;
  ikBenGastheer: boolean;
  /** Anderen die dit document open hebben, buiten de kamer (meldingen). */
  uitnodiging: { sub: string; naam: string }[];
  deelnemers: Deelnemer[];
  /** Alinea's die voor mij vergrendeld zijn. */
  grendels: { blok: string; door: string; tekst: string }[];
  /** Voor de gastheer: wie schrijftoegang vraagt. */
  vragen: { vraagId: string; naam: string }[];
  wachtOpToegang: boolean;
  laatsteVersie: { versie: number; door: string } | null;
  /** De blokken van het document, voor de kaart met de cursors van de anderen. */
  kaart: KaartBlok[];
  /**
   * Een ander heeft opmaakprofielen gewijzigd en een versie vastgelegd: overnemen.
   * kan: false als deze editor dat (nog) niet kan; dan herladen.
   */
  stijlenOvernemen: { versie: number; door: string; kan: boolean } | null;
  banners: Banner[];
  melding: string | null;
}

export interface Kaartje {
  kaartje: string;
  /** Adres van de dienst, bijvoorbeeld "/samenwerken". */
  adres: string;
  recht?: "schrijven" | "lezen";
}

export interface SamenwerkOpties {
  /**
   * Tik van de binding in ms als er niets gebeurt (standaard 1000; met meldingen
   * van de editor 2000). Na een wijziging (eigen of van een ander) tikt de sessie
   * meteen, en daarna een paar seconden snel (actiefTik, standaard 150).
   */
  tik?: number;
  actiefTik?: number;
  grendelS?: number;
  /** Adres waartegen een relatief `adres` wordt opgelost; standaard de pagina. */
  basis?: string;
  WebSocket?: typeof WebSocket;
  /** Zonder (Node): geen meldingen, wel meedoen. */
  EventSource?: typeof EventSource;
  /** De vastlegger (W6): de werkkopie opslaan met If-Match op `etag`. */
  legVast?: (etag: string | null) => Promise<{ etag: string; versie: number }>;
}

const KLEUREN = ["#2E7D32", "#1565C0", "#AD1457", "#6A1B9A", "#E65100", "#00838F", "#4E342E", "#283593"];
const HERSTEL_MS = [500, 1000, 2000, 5000, 10000];

/** "Ans de Vries" → "AV": eerste en laatste woord met een hoofdletter (tussenvoegsels tellen niet). */
export function initialenVan(naam: string): string {
  const w = naam.trim().split(/\s+/).filter(Boolean);
  const hoofd = w.filter((x, i) => i === 0 || /^\p{Lu}/u.test(x));
  const eerst = hoofd[0]?.[0] ?? "?";
  const laatst = hoofd.length > 1 ? hoofd[hoofd.length - 1]![0]! : "";
  return (eerst + laatst).toUpperCase();
}

export function kleurVan(sub: string): string {
  let h = 0;
  for (let i = 0; i < sub.length; i++) h = (h * 31 + sub.charCodeAt(i)) >>> 0;
  return KLEUREN[h % KLEUREN.length]!;
}

/** Wie ben ik volgens het kaartje (het lijf is base64url-JSON). */
export function leesKaartjeLijf(k: string): { o: string; g: string; s: string; n: string; r: string } | null {
  try {
    const lijf = k.split(".")[0]!.replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(lijf.padEnd(Math.ceil(lijf.length / 4) * 4, "=")), (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

type Luisteraar = (s: SamenwerkStand) => void;
/** Gedeelde gegevens naast de blokken: wijzigingen in opmaakprofielen, vastgelegde versies. */
const META = "meta";

function naarBase64(b: Uint8Array): string {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
}
function vanBase64(s: string): Uint8Array {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
const VAN_DIENST = Symbol("dienst");

export class Samenwerken {
  private stand: SamenwerkStand = beginStand();
  private luisteraars = new Set<Luisteraar>();
  private object: string | null = null;
  private haalKaartje: ((modus?: Modus) => Promise<Kaartje>) | null = null;
  private ik: { sub: string; naam: string } | null = null;

  private es: EventSource | null = null;
  private esTimer: ReturnType<typeof setTimeout> | null = null;
  private afgewezen = false;

  private ws: WebSocket | null = null;
  private doc: Y.Doc | null = null;
  private awareness: awarenessProtocol.Awareness | null = null;
  private binding: Modelbinding | null = null;
  private gesynct = false;
  private bindingKlaar = false;
  private modelVeranderd = false;
  private bezig = false;
  private herstelPoging = 0;
  private herstelTimer: ReturnType<typeof setTimeout> | null = null;
  private stoppen = false;
  private gewensteModus: Modus = "open";
  private laatsteCursor: string | null = null;
  private toegepast = new Map<string, string>(); // grendels: blok → door
  private laatsteKolom: number | null = null;
  private volgendeTik: ReturnType<typeof setTimeout> | null = null;
  private nogEenTik = false;
  private actiefTot = 0;
  private laatsteVolledig = 0;
  private stopMeldingen: (() => void) | null = null;
  private haalVersie: ((versie: number) => Promise<{ inhoud: string; formaat: string }>) | null = null;
  private stijlAfdruk: string | null = null;
  private stijlTik = 0;
  private stijlenGewijzigd = false;
  private bannerTeller = 0;

  constructor(
    readonly adapter: SamenwerkAdapter,
    private readonly opties: SamenwerkOpties = {},
  ) {}

  // --- voor het paneel ----------------------------------------------------------

  abonneer(f: Luisteraar): () => void {
    this.luisteraars.add(f);
    f(this.stand);
    return () => this.luisteraars.delete(f);
  }

  huidig(): SamenwerkStand {
    return this.stand;
  }

  /** Het paneel weet welk object open is: meldingen aan (wie heeft het nog meer open). */
  koppel(o: { object: string; kaartje: (modus?: Modus) => Promise<Kaartje>; haalVersie?: (versie: number) => Promise<{ inhoud: string; formaat: string }> }): void {
    if (this.object === o.object) return;
    this.ontkoppel();
    this.object = o.object;
    this.haalKaartje = o.kaartje;
    this.haalVersie = o.haalVersie ?? null;
    this.zet({ fase: "klaar" });
    void this.openMeldingen();
  }

  ontkoppel(): void {
    void this.verlaat();
    this.sluitMeldingen();
    this.object = null;
    this.haalKaartje = null;
    this.stand = beginStand();
    this.meld();
  }

  /** Samen bewerken: de kamer in. */
  async doeMee(modus: Modus = "open"): Promise<void> {
    if (!this.object || !this.haalKaartje || this.ws) return;
    this.gewensteModus = modus;
    this.stoppen = false;
    this.zet({ fase: "verbinden", uitnodiging: [], melding: null });
    this.banners((b) => b.filter((x) => x.soort !== "uitnodiging"));
    await this.verbind();
  }

  /** Nee, alleen lezen: de uitnodiging weg (tot er iemand bij komt). */
  weiger(): void {
    this.afgewezen = true;
    this.zet({ uitnodiging: [] });
  }

  async verlaat(): Promise<void> {
    this.stoppen = true;
    if (this.herstelTimer) clearTimeout(this.herstelTimer);
    this.herstelTimer = null;
    if (this.volgendeTik) clearTimeout(this.volgendeTik);
    this.volgendeTik = null;
    this.stopMeldingen?.();
    this.stopMeldingen = null;
    // Eerst de laatste eigen wijzigingen naar het model, dan de grendels weg.
    if (this.binding && this.bindingKlaar && this.stand.rol === "schrijven" && this.ws?.readyState === 1) {
      try {
        await this.binding.vanDocument(true);
      } catch {
        /* document weg */
      }
    }
    await this.ontgrendelAlles();
    this.sluitKamer();
    if (this.object) this.zet({ fase: "klaar", rol: null, deelnemers: [], grendels: [], vragen: [], wachtOpToegang: false });
  }

  zetModus(modus: Modus): void {
    this.stuurJson(SOORT.modus, { modus });
  }

  beantwoord(vraagId: string, besluit: Besluit): void {
    this.stuurJson(SOORT.toegangAntwoord, { vraagId, besluit });
    this.zet({ vragen: this.stand.vragen.filter((v) => v.vraagId !== vraagId) });
  }

  vraagToegang(): void {
    this.stuurJson(SOORT.toegangVragen, {});
    this.zet({ wachtOpToegang: true });
  }

  draagOver(sub: string): void {
    this.stuurJson(SOORT.gastheerOver, { naar: sub });
  }

  opslaan(): void {
    this.stuurJson(SOORT.opslaan, {});
  }

  async gaNaar(blok: string, kolom?: number): Promise<void> {
    await this.adapter.gaNaar?.(blok, kolom);
  }

  /**
   * Het paneel heeft een versie vastgelegd. De anderen horen het via het model;
   * had ik opmaakprofielen gewijzigd, dan kunnen zij die nu overnemen.
   */
  versieVastgelegd(v: { versie: number }): void {
    if (!this.doc || !this.ik || this.stand.rol !== "schrijven") return;
    this.doc.getMap(META).set("versie", { versie: v.versie, door: this.ik.naam, sub: this.ik.sub, tijd: Date.now(), stijlen: this.stijlenGewijzigd });
    this.stijlenGewijzigd = false;
    this.zet({ laatsteVersie: { versie: v.versie, door: this.ik.naam } });
  }

  /** De opmaakprofielen uit de laatst vastgelegde versie overnemen (alleen de profielen, niet de tekst). */
  async neemStijlenOver(): Promise<void> {
    const o = this.stand.stijlenOvernemen;
    if (!o) return;
    if (!this.adapter.neemStijlenOver || !this.haalVersie) {
      this.banner("info", "Overnemen kan in deze editor nog niet. Sluit het document en open het opnieuw om de nieuwe opmaakprofielen te krijgen.", true);
      return;
    }
    try {
      const bestand = await this.haalVersie(o.versie);
      await this.adapter.neemStijlenOver(bestand);
      // Mijn nieuwe afdruk is geen eigen wijziging: niet doorgeven.
      this.stijlAfdruk = (await this.adapter.stijlAfdruk?.()) ?? null;
      this.zet({ stijlenOvernemen: null });
      this.banners((b) => b.filter((x) => x.soort !== "stijlen"));
      this.banner("info", `De opmaakprofielen van versie ${o.versie} zijn overgenomen.`, true);
    } catch (e) {
      this.banner("info", `Overnemen is niet gelukt: ${(e as Error).message}`, true);
    }
  }

  sluitBanner(id: number): void {
    this.banners((b) => b.filter((x) => x.id !== id));
  }

  // --- meldingen (SSE) ---------------------------------------------------------------

  private async openMeldingen(): Promise<void> {
    const ES = this.opties.EventSource ?? (globalThis as { EventSource?: typeof EventSource }).EventSource;
    if (!ES || !this.object || !this.haalKaartje) return;
    const object = this.object;
    let k: Kaartje;
    try {
      k = await this.haalKaartje();
    } catch (e) {
      // Samen bewerken staat uit (503) of het object is er niet: stil, geen module.
      this.zet({ melding: (e as Error).message });
      return;
    }
    if (this.object !== object) return;
    this.ik = leesKaartjeLijf(k.kaartje) ? { sub: leesKaartjeLijf(k.kaartje)!.s, naam: leesKaartjeLijf(k.kaartje)!.n } : null;
    const url = this.adresVan(k.adres, "/meldingen", false);
    url.searchParams.set("kaartje", k.kaartje);
    const es = new ES(url.toString());
    this.es = es;
    es.addEventListener("uitnodiging", (ev) => {
      if (this.ws || this.afgewezen) return;
      const d = JSON.parse((ev as MessageEvent).data) as { anderen: { sub: string; naam: string }[] };
      this.zet({ uitnodiging: d.anderen });
    });
    es.addEventListener("aanwezig", (ev) => {
      const d = JSON.parse((ev as MessageEvent).data) as { aantal: number; deelnemers: { sub: string; naam: string }[] };
      // Iemand nieuw erbij: opnieuw uitnodigen; alleen: geen uitnodiging.
      const anderen = d.deelnemers.filter((x) => x.sub !== this.ik?.sub);
      if (anderen.length > this.stand.uitnodiging.length) this.afgewezen = false;
      if (!anderen.length) this.zet({ uitnodiging: [] });
    });
    // Het kaartje geldt maar even: bij een fout zelf opnieuw verbinden met een nieuw kaartje.
    es.onerror = () => {
      es.close();
      if (this.es !== es) return;
      this.es = null;
      this.esTimer = setTimeout(() => void this.openMeldingen(), 5000);
    };
  }

  private sluitMeldingen(): void {
    if (this.esTimer) clearTimeout(this.esTimer);
    this.esTimer = null;
    this.es?.close();
    this.es = null;
  }

  // --- de kamer (WebSocket) ----------------------------------------------------------

  private async verbind(): Promise<void> {
    if (!this.object || !this.haalKaartje) return;
    let k: Kaartje;
    try {
      k = await this.haalKaartje(this.gewensteModus);
    } catch (e) {
      this.zet({ fase: "fout", melding: (e as Error).message });
      return;
    }
    if (this.stoppen) return;
    const lijf = leesKaartjeLijf(k.kaartje);
    if (lijf) this.ik = { sub: lijf.s, naam: lijf.n };
    if (!this.doc) this.nieuwModel();
    const url = this.adresVan(k.adres, `/kamer/${this.object}`, true);
    url.searchParams.set("kaartje", k.kaartje);
    const WS = this.opties.WebSocket ?? globalThis.WebSocket;
    const ws = new WS(url.toString());
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    this.gesynct = false;
    ws.onopen = () => {
      this.herstelPoging = 0;
      // Eigen toestand vragen en eigen wijzigingen aanbieden (zoals y-websocket).
      const e = encoding.createEncoder();
      encoding.writeVarUint(e, SOORT.sync);
      syncProtocol.writeSyncStep1(e, this.doc!);
      ws.send(encoding.toUint8Array(e));
      this.zetAanwezigheid();
    };
    ws.onmessage = (ev) => this.ontvang(new Uint8Array(ev.data as ArrayBuffer));
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.stoppen) return;
      if (ev.code === 4429) {
        this.zet({ fase: "fout", melding: "De kamer is vol." });
        return;
      }
      this.zet({ fase: "opnieuw" });
      this.banner("verbinding", "Verbinding weg. Je wijzigingen worden bewaard en straks samengevoegd.", true);
      const wacht = HERSTEL_MS[Math.min(this.herstelPoging++, HERSTEL_MS.length - 1)]!;
      this.herstelTimer = setTimeout(() => void this.verbind(), wacht);
    };
  }

  private nieuwModel(): void {
    this.awareness?.destroy();
    this.doc?.destroy();
    const doc = new Y.Doc();
    const awareness = new awarenessProtocol.Awareness(doc);
    this.doc = doc;
    this.awareness = awareness;
    this.binding = new Modelbinding(doc, this.adapter);
    this.bindingKlaar = false;
    doc.on("update", (u: Uint8Array, herkomst: unknown) => {
      if (herkomst === VAN_DIENST) {
        this.modelVeranderd = true;
        this.plan(0, true);
        return;
      }
      if (this.stand.rol !== "schrijven") return;
      const e = encoding.createEncoder();
      encoding.writeVarUint(e, SOORT.sync);
      syncProtocol.writeUpdate(e, u);
      this.stuur(encoding.toUint8Array(e));
    });
    // Berichten van anderen via het model: opmaakprofielen gewijzigd, versie vastgelegd.
    doc.getMap(META).observe((ev, tr) => {
      if (tr.origin !== VAN_DIENST || !this.bindingKlaar) return;
      for (const sleutel of ev.keysChanged) this.bijMeta(sleutel, doc.getMap(META).get(sleutel) as Record<string, unknown> | undefined);
    });
    awareness.on("update", ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, herkomst: unknown) => {
      const veranderd = added.concat(updated, removed);
      if (herkomst !== VAN_DIENST && veranderd.includes(doc.clientID)) {
        const e = encoding.createEncoder();
        encoding.writeVarUint(e, SOORT.awareness);
        encoding.writeVarUint8Array(e, awarenessProtocol.encodeAwarenessUpdate(awareness, [doc.clientID]));
        this.stuur(encoding.toUint8Array(e));
      }
      this.werkDeelnemersBij();
    });
  }

  private sluitKamer(): void {
    const ws = this.ws;
    this.ws = null;
    try {
      ws?.close();
    } catch {
      /* al dicht */
    }
    this.awareness?.destroy();
    this.doc?.destroy();
    this.awareness = null;
    this.doc = null;
    this.binding = null;
    this.bindingKlaar = false;
    this.gesynct = false;
  }

  private ontvang(b: Uint8Array): void {
    const d = decoding.createDecoder(b);
    const soort = decoding.readVarUint(d);
    if (soort === SOORT.sync) {
      const e = encoding.createEncoder();
      encoding.writeVarUint(e, SOORT.sync);
      const sub = syncProtocol.readSyncMessage(d, e, this.doc!, VAN_DIENST);
      // Een lezer stuurt geen eigen toestand terug: de dienst zou dat weigeren.
      if (encoding.length(e) > 1 && this.stand.rol === "schrijven") this.stuur(encoding.toUint8Array(e));
      if (sub === syncProtocol.messageYjsSyncStep2 && !this.gesynct) {
        this.gesynct = true;
        void this.naSync();
      }
      return;
    }
    if (soort === SOORT.awareness) {
      awarenessProtocol.applyAwarenessUpdate(this.awareness!, decoding.readVarUint8Array(d), VAN_DIENST);
      return;
    }
    let inhoud: Record<string, unknown> = {};
    try {
      inhoud = JSON.parse(decoding.readVarString(d)) ?? {};
    } catch {
      return;
    }
    this.bijBericht(soort, inhoud);
  }

  private bijBericht(soort: number, i: Record<string, unknown>): void {
    switch (soort) {
      case SOORT.rol: {
        const gastheer = (i.gastheer as string) ?? null;
        this.zet({
          rol: i.rol as "schrijven" | "lezen",
          modus: (i.modus as Modus) ?? "open",
          gastheer,
          ikBenGastheer: !!gastheer && gastheer === this.ik?.sub,
          wachtOpToegang: this.stand.wachtOpToegang && i.rol !== "schrijven",
        });
        break;
      }
      case SOORT.modus: {
        const gastheer = (i.gastheer as string) ?? null;
        this.zet({ modus: i.modus as Modus, gastheer, ikBenGastheer: !!gastheer && gastheer === this.ik?.sub });
        break;
      }
      case SOORT.geweigerd: {
        const door = (i.door as string) ?? "een collega";
        if (i.reden === "vergrendeld") this.banner("geweigerd", `Deze alinea wordt nu bewerkt door ${door}.`, true);
        else if (i.reden === "alleen-lezen" || i.reden === "niet-toegelaten") this.banner("geweigerd", "Je kunt hier nu alleen lezen; je wijziging is teruggezet.", true);
        if (i.herladen) this.herlaad();
        break;
      }
      case SOORT.nieuweVersie: {
        const versie = Number(i.versie);
        const door = String(i.door ?? "");
        this.zet({ laatsteVersie: { versie, door } });
        this.banner("versie", `${door || "Een collega"} heeft een nieuwe versie opgeslagen (versie ${versie}).`, true);
        break;
      }
      case SOORT.toegangVraag: {
        const g = i.gebruiker as { naam?: string } | undefined;
        this.zet({ vragen: [...this.stand.vragen, { vraagId: String(i.vraagId), naam: g?.naam ?? "Een collega" }] });
        break;
      }
      case SOORT.toegangUitkomst: {
        const b = String(i.besluit);
        const tekst =
          b === "toelaten" || b === "iedereen"
            ? "Je bent toegelaten: je kunt nu meeschrijven."
            : b === "lezen"
              ? "Je kijkt mee; schrijven kan nu niet."
              : b === "verlopen"
                ? "Geen antwoord gekregen. Je leest de vastgelegde versie."
                : "Je toegang is niet toegestaan. Je leest de vastgelegde versie.";
        this.zet({ wachtOpToegang: false });
        this.banner("toegang", tekst, true);
        break;
      }
      case SOORT.vastleggen:
        void this.legVast(typeof i.etag === "string" ? i.etag : null);
        break;
      case SOORT.afwijking:
        this.modelVeranderd = true;
        break;
    }
  }

  /** Mijn wijziging is geweigerd: model opnieuw van de dienst, document gelijk aan het model. */
  private herlaad(): void {
    const ws = this.ws;
    this.ws = null;
    try {
      ws?.close();
    } catch {
      /* al dicht */
    }
    this.nieuwModel();
    void this.verbind();
  }

  private async naSync(): Promise<void> {
    const binding = this.binding!;
    if (this.bindingKlaar) {
      // Terug na een onderbreking: de sync van Yjs heeft beide kanten al samengevoegd;
      // wat ik intussen in het document deed, stuurt de volgende tik.
      this.zet({ fase: "verbonden" });
      this.banners((b) => b.filter((x) => x.soort !== "verbinding"));
      return;
    }
    try {
      if (binding.leeg()) {
        if (this.stand.ikBenGastheer && this.stand.rol === "schrijven") await binding.vul();
        else {
          // Wachten tot de gastheer het model heeft gevuld.
          await new Promise<void>((klaar) => {
            const kijk = () => {
              if (!binding.leeg() || this.binding !== binding) {
                binding.model.unobserve(kijk);
                klaar();
              }
            };
            binding.model.observe(kijk);
          });
          if (this.binding !== binding) return;
          await binding.sluitAan();
        }
      } else await binding.sluitAan();
    } catch (e) {
      this.zet({ fase: "fout", melding: `Het document kon niet met de anderen gelijk worden gemaakt: ${(e as Error).message}` });
      return;
    }
    if (this.binding !== binding) return;
    this.bindingKlaar = true;
    this.modelVeranderd = false;
    // Grendels van een vorige sessie die niet netjes werd afgesloten.
    try {
      for (const id of await this.adapter.grendels()) if (!this.toegepast.has(id)) await this.adapter.ontgrendel(id);
    } catch {
      /* niet erg */
    }
    this.zet({ fase: "verbonden" });
    this.banners((b) => b.filter((x) => x.soort !== "verbinding"));
    // Meldt de editor zelf wat er gebeurt, dan tikken we meteen; anders kijken we geregeld.
    if (this.adapter.opWijziging && !this.stopMeldingen) this.stopMeldingen = this.adapter.opWijziging(() => this.plan(0, true));
    this.plan(0);
  }

  /** Eén ronde van de binding: eigen wijzigingen, cursor, grendels, wijzigingen van anderen. */
  /**
   * De volgende tik plannen. `meteen`: er gebeurde iets (in de editor of bij een
   * ander); dan tikken we zo snel mogelijk en blijven we een paar seconden snel.
   */
  private plan(ms: number, meteen = false): void {
    if (this.stoppen || !this.bindingKlaar) return;
    if (meteen) this.actiefTot = Date.now() + 3000;
    if (this.bezig) {
      // Er loopt al een tik: daarna meteen nog een.
      if (meteen) this.nogEenTik = true;
      return;
    }
    if (this.volgendeTik) {
      if (!meteen) return;
      clearTimeout(this.volgendeTik);
    }
    this.volgendeTik = setTimeout(() => {
      this.volgendeTik = null;
      void this.tik();
    }, meteen ? 0 : ms);
  }

  private wachttijd(): number {
    if (Date.now() < this.actiefTot) return this.opties.actiefTik ?? 150;
    return this.opties.tik ?? (this.adapter.opWijziging ? 2000 : 1000);
  }

  async tik(): Promise<void> {
    if (this.bezig || !this.binding || !this.bindingKlaar) return;
    this.bezig = true;
    this.nogEenTik = false;
    const binding = this.binding;
    try {
      let actief = false;
      // Af en toe het hele document lezen, als vangnet naast het snelle pad.
      const volledig = Date.now() - this.laatsteVolledig > 5000;
      if (volledig) this.laatsteVolledig = Date.now();
      if (this.stand.rol === "schrijven" && this.ws?.readyState === 1) actief = (await binding.vanDocument(volledig)) > 0;
      if (actief) this.actiefTot = Date.now() + 3000;
      // De cursor kwam al mee met de snelle stand; anders apart vragen.
      const c = binding.laatsteSnelle && this.stand.rol === "schrijven" && this.ws?.readyState === 1 ? binding.laatsteSnelle.cursor : await this.adapter.cursor();
      const blok = c?.id ?? null;
      const kolom = c ? c.kolom : null;
      if (blok !== this.laatsteCursor || kolom !== this.laatsteKolom) actief = true;
      this.laatsteCursor = blok;
      this.laatsteKolom = kolom;
      if (actief) this.zetAanwezigheid();
      await this.werkGrendelsBij();
      if (this.modelVeranderd && this.binding === binding) {
        this.modelVeranderd = false;
        const w = await binding.naarDocument(new Set(blok ? [blok] : []));
        if (w.wachtend.length) this.modelVeranderd = true;
      }
      this.werkKaartBij();
      await this.kijkNaarStijlen();
    } catch (e) {
      this.zet({ melding: (e as Error).message });
    } finally {
      this.bezig = false;
      if (this.binding === binding) this.plan(this.nogEenTik ? 0 : this.wachttijd(), this.nogEenTik);
    }
  }

  private bijMeta(sleutel: string, w: Record<string, unknown> | undefined): void {
    if (!w || w.sub === this.ik?.sub) return;
    const door = String(w.door ?? "Een collega");
    if (sleutel === "stijlen") {
      this.banner("stijlen", `${door} heeft opmaakprofielen gewijzigd; ze komen mee met de volgende versie.`, true);
    } else if (sleutel === "versie") {
      const versie = Number(w.versie);
      this.zet({ laatsteVersie: { versie, door } });
      if (w.stijlen) {
        this.banners((b) => b.filter((x) => x.soort !== "stijlen"));
        this.zet({ stijlenOvernemen: { versie, door, kan: !!this.adapter.neemStijlenOver && !!this.haalVersie } });
      } else this.banner("versie", `${door} heeft versie ${versie} vastgelegd.`, true);
    }
  }

  /** Eigen wijziging van de opmaakprofielen? Niet elke tik: het kost wat. */
  private async kijkNaarStijlen(): Promise<void> {
    if (!this.adapter.stijlAfdruk || this.stand.rol !== "schrijven" || ++this.stijlTik % 10 !== 1) return;
    const nu = await this.adapter.stijlAfdruk();
    if (this.stijlAfdruk !== null && nu !== this.stijlAfdruk && this.doc && this.ik) {
      this.stijlenGewijzigd = true;
      this.doc.getMap(META).set("stijlen", { door: this.ik.naam, sub: this.ik.sub, tijd: Date.now() });
    }
    this.stijlAfdruk = nu;
  }

  private werkKaartBij(): void {
    if (!this.binding) return;
    const kaart: KaartBlok[] = this.binding.modelBlokken().map((b) => ({ id: b.id, soort: b.soort, niveau: b.niveau, lengte: b.tekst.length, begin: b.tekst.slice(0, 60) }));
    if (JSON.stringify(kaart) !== JSON.stringify(this.stand.kaart)) this.zet({ kaart });
  }

  private zetAanwezigheid(): void {
    if (!this.awareness || !this.ik) return;
    // De plek als relatieve positie in het model: blijft kloppen als anderen intussen in
    // het blok typen, en hangt niet af van hoe een editor tekens telt.
    let rel: string | null = null;
    const t = this.laatsteCursor ? this.tekstVan(this.laatsteCursor) : null;
    if (t && this.laatsteKolom !== null) {
      const r = Y.createRelativePositionFromTypeIndex(t, Math.min(this.laatsteKolom, t.length));
      rel = naarBase64(Y.encodeRelativePosition(r));
    }
    this.awareness.setLocalState({
      gebruiker: { sub: this.ik.sub, naam: this.ik.naam, initialen: initialenVan(this.ik.naam), kleur: kleurVan(this.ik.sub) },
      editor: this.adapter.editor,
      blok: this.laatsteCursor,
      kolom: this.laatsteKolom,
      rel,
      actief: Date.now(),
    });
  }

  private tekstVan(blok: string): Y.Text | null {
    if (!this.binding) return null;
    for (const m of this.binding.model.toArray()) if (m.get("id") === blok) return (m.get("tekst") as Y.Text) ?? null;
    return null;
  }

  /** De plek van een ander, in mijn model; zonder relatieve positie de kolom zoals hij hem gaf. */
  private kolomVan(blok: string | null, rel: unknown, kolom: unknown): number | null {
    if (!blok) return null;
    if (typeof rel === "string" && this.doc) {
      try {
        const abs = Y.createAbsolutePositionFromRelativePosition(Y.decodeRelativePosition(vanBase64(rel)), this.doc);
        if (abs) return abs.index;
      } catch {
        /* oud of ongeldig: dan de kolom */
      }
    }
    return typeof kolom === "number" ? kolom : null;
  }

  private werkDeelnemersBij(): void {
    if (!this.awareness || !this.doc) return;
    const nu = Date.now();
    const grens = (this.opties.grendelS ?? 30) * 1000;
    const deelnemers: Deelnemer[] = [];
    for (const [client, s] of this.awareness.getStates()) {
      const st = s as { gebruiker?: { sub?: string; naam?: string; initialen?: string; kleur?: string }; editor?: string; blok?: string | null; kolom?: number | null; rel?: string | null; actief?: number };
      if (!st.gebruiker) continue;
      const naam = st.gebruiker.naam ?? "?";
      deelnemers.push({
        client,
        sub: st.gebruiker.sub ?? "",
        naam,
        initialen: st.gebruiker.initialen ?? initialenVan(naam),
        kleur: st.gebruiker.kleur ?? kleurVan(st.gebruiker.sub ?? naam),
        editor: st.editor ?? "",
        blok: st.blok ?? null,
        kolom: this.kolomVan(st.blok ?? null, st.rel, st.kolom),
        zelf: client === this.doc.clientID,
        gedimd: nu - Number(st.actief ?? 0) > grens,
      });
    }
    deelnemers.sort((a, b) => (a.zelf === b.zelf ? a.naam.localeCompare(b.naam) : a.zelf ? -1 : 1));
    this.zet({ deelnemers });
  }

  /** De zachte grendel: alinea's met de cursor van een ander erin, voor mij alleen-lezen. */
  private async werkGrendelsBij(): Promise<void> {
    if (!this.binding) return;
    this.werkDeelnemersBij();
    const gewenst = new Map<string, string>();
    for (const d of this.stand.deelnemers) {
      if (d.zelf || d.gedimd || !d.blok || d.blok === this.laatsteCursor) continue;
      if (!gewenst.has(d.blok)) gewenst.set(d.blok, d.naam);
    }
    for (const [id] of this.toegepast) {
      if (gewenst.has(id)) continue;
      try {
        await this.adapter.ontgrendel(id);
      } catch {
        /* blok weg */
      }
      this.toegepast.delete(id);
    }
    for (const [id, door] of gewenst) {
      if (this.toegepast.has(id)) continue;
      try {
        await this.adapter.vergrendel(id, door);
        this.toegepast.set(id, door);
      } catch {
        /* nog niet in het document */
      }
    }
    const teksten = new Map(this.binding.modelBlokken().map((b) => [b.id, b.tekst]));
    const grendels = [...this.toegepast].map(([blok, door]) => ({ blok, door, tekst: (teksten.get(blok) ?? "").slice(0, 60) }));
    if (JSON.stringify(grendels) !== JSON.stringify(this.stand.grendels)) this.zet({ grendels });
  }

  private async ontgrendelAlles(): Promise<void> {
    for (const id of [...this.toegepast.keys()]) {
      try {
        await this.adapter.ontgrendel(id);
      } catch {
        /* blok of document weg */
      }
    }
    this.toegepast.clear();
  }

  /** De dienst wijst mij aan als vastlegger (W6). */
  private async legVast(etag: string | null): Promise<void> {
    if (!this.opties.legVast || !this.binding) return;
    try {
      // Grendels gaan anders mee in het bestand (spike B7).
      await this.ontgrendelAlles();
      const uit = await this.opties.legVast(etag);
      const afdruk = this.binding.modelBlokken().map((b) => vingerafdruk(b)).join("");
      this.stuurJson(SOORT.vastgelegd, { etag: uit.etag, versie: uit.versie, vingerafdruk: vingerafdruk({ soort: "alinea", niveau: 0, tekst: afdruk }) });
    } catch (e) {
      this.banner("info", `Opslaan voor iedereen is niet gelukt: ${(e as Error).message}`, true);
    }
  }

  // --- hulp -----------------------------------------------------------------------

  private adresVan(adres: string, pad: string, ws: boolean): URL {
    const basis = this.opties.basis ?? (typeof location !== "undefined" ? location.href : "http://localhost/");
    const url = new URL(adres.replace(/\/$/, "") + pad, basis);
    if (ws) url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    return url;
  }

  private stuur(b: Uint8Array): void {
    if (this.ws?.readyState === 1) this.ws.send(b);
  }

  private stuurJson(soort: number, inhoud: unknown): void {
    const e = encoding.createEncoder();
    encoding.writeVarUint(e, soort);
    encoding.writeVarString(e, JSON.stringify(inhoud ?? null));
    this.stuur(encoding.toUint8Array(e));
  }

  private banner(soort: Banner["soort"], tekst: string, vervang = false): void {
    this.banners((b) => [...(vervang ? b.filter((x) => x.soort !== soort) : b), { id: ++this.bannerTeller, soort, tekst }].slice(-4));
  }

  private banners(f: (b: Banner[]) => Banner[]): void {
    this.zet({ banners: f(this.stand.banners) });
  }

  private zet(deel: Partial<SamenwerkStand>): void {
    this.stand = { ...this.stand, ...deel };
    this.meld();
  }

  private meld(): void {
    for (const f of this.luisteraars) {
      try {
        f(this.stand);
      } catch {
        /* luisteraar mag de sessie niet breken */
      }
    }
  }
}

function beginStand(): SamenwerkStand {
  return {
    fase: "uit",
    rol: null,
    modus: "open",
    gastheer: null,
    ikBenGastheer: false,
    uitnodiging: [],
    deelnemers: [],
    grendels: [],
    vragen: [],
    wachtOpToegang: false,
    laatsteVersie: null,
    kaart: [],
    stijlenOvernemen: null,
    banners: [],
    melding: null,
  };
}
