/**
 * De verkennerpagina in een iframe van een samenwerkomgeving (Nextcloud,
 * straks SharePoint): de Bron praat met de omgeving via postMessage, alleen
 * met het venster erboven en alleen met het adres dat de omgeving bij het
 * openen opgaf (#ouder=). De omgeving controleert op haar beurt dat de
 * berichten uit haar eigen iframe en van het adres van de assistent komen.
 *
 * Berichten:
 *   pagina → omgeving   { oa: "bron", id, methode, args }
 *   omgeving → pagina   { oa: "bron-antwoord", id, ok, waarde | melding, status }
 *   omgeving → pagina   { oa: "selectie", module? }   (de medewerker koos iets anders)
 *   pagina → omgeving   { oa: "klaar" }                (de pagina luistert)
 */
import type { Bron, BronItem, BronSelectie } from "./brug";
import { BestandFout } from "./bestanden";

type Wacht = { klaar: (w: unknown) => void; fout: (e: Error) => void };

export class BerichtBron implements Bron {
  private volgnummer = 0;
  private wachtend = new Map<number, Wacht>();

  constructor(
    private readonly ouder: Window,
    private readonly herkomst: string,
    bijSelectie: (module?: string) => void,
  ) {
    window.addEventListener("message", (e: MessageEvent) => {
      if (e.source !== this.ouder || e.origin !== this.herkomst) return;
      const d = e.data as { oa?: string; id?: number; ok?: boolean; waarde?: unknown; melding?: string; status?: number; module?: string };
      if (d?.oa === "selectie") bijSelectie(d.module);
      if (d?.oa !== "bron-antwoord" || typeof d.id !== "number") return;
      const w = this.wachtend.get(d.id);
      if (!w) return;
      this.wachtend.delete(d.id);
      if (d.ok) w.klaar(d.waarde);
      else w.fout(new BestandFout(d.status ?? 500, d.melding ?? "De omgeving gaf een fout."));
    });
    this.ouder.postMessage({ oa: "klaar" }, this.herkomst);
  }

  private vraag<T>(methode: string, ...args: unknown[]): Promise<T> {
    const id = ++this.volgnummer;
    return new Promise<T>((klaar, fout) => {
      const tijd = setTimeout(() => {
        this.wachtend.delete(id);
        fout(new BestandFout(504, "De omgeving antwoordt niet. Sluit het paneel en open het opnieuw."));
      }, 120_000);
      this.wachtend.set(id, { klaar: (w) => (clearTimeout(tijd), klaar(w as T)), fout: (e) => (clearTimeout(tijd), fout(e)) });
      this.ouder.postMessage({ oa: "bron", id, methode, args }, this.herkomst);
    });
  }

  selectie() {
    return this.vraag<BronSelectie>("selectie");
  }
  lees(id: string) {
    return this.vraag<ArrayBuffer | Uint8Array>("lees", id).then((d) => (d instanceof Uint8Array ? d : new Uint8Array(d)));
  }
  schrijf(id: string, data: Uint8Array) {
    return this.vraag<void>("schrijf", id, data);
  }
  zetMetadata(id: string, sleutel: "afdruk" | "kenmerken", waarde: string | null) {
    return this.vraag<void>("zetMetadata", id, sleutel, waarde);
  }
  inhoud(id: string) {
    return this.vraag<BronItem[]>("inhoud", id);
  }
  mapVan(id: string) {
    return this.vraag<{ identificatie: string; naam: string } | null>("mapVan", id);
  }
  verwijder(id: string) {
    return this.vraag<void>("verwijder", id);
  }
  tonen(id: string) {
    return this.vraag<void>("tonen", id);
  }
  openen(id: string) {
    return this.vraag<void>("openen", id);
  }
  zoek(woorden: string[], niet: string[], maximaal: number) {
    return this.vraag<{ items: BronItem[]; compleet: boolean }>("zoek", woorden, niet, maximaal);
  }
}

// ---------------------------------------------------------------------------
// Inloggen in een iframe
// ---------------------------------------------------------------------------

const SESSIE = "oa-samenwerk-sessie";

/**
 * In een iframe op een ander domein bewaart de browser het inlogcookie niet
 * (en de inlogpagina laat zich niet in een iframe zetten). Daarom inloggen in
 * een eigen venster op het adres van de assistent; dat venster vraagt een
 * sessiesleutel (zoals het aanmeldvenster van Word) en geeft die terug. De
 * pagina stuurt de sleutel daarna mee als Authorization-kop.
 */
export function bewaardeSessie(): string | null {
  try {
    return sessionStorage.getItem(SESSIE);
  } catch {
    return null;
  }
}

export function vergeetSessie(): void {
  try {
    sessionStorage.removeItem(SESSIE);
  } catch {
    /* niets bewaard */
  }
}

/** Alle vragen van deze pagina aan haar eigen /api met de sessiesleutel. */
export function gebruikSessie(sessie: string): void {
  try {
    sessionStorage.setItem(SESSIE, sessie);
  } catch {
    /* alleen voor nu */
  }
  const g = globalThis as unknown as { __oaFetch?: typeof fetch };
  if (g.__oaFetch) return;
  const origineel = (g.__oaFetch = window.fetch.bind(window));
  window.fetch = (invoer: RequestInfo | URL, init?: RequestInit) => {
    const adres = new URL(invoer instanceof Request ? invoer.url : String(invoer), location.href);
    if (adres.origin !== location.origin || !adres.pathname.startsWith("/api/")) return origineel(invoer, init);
    const koppen = new Headers(init?.headers ?? (invoer instanceof Request ? invoer.headers : undefined));
    const s = bewaardeSessie();
    if (s && !koppen.has("authorization")) koppen.set("authorization", `Bearer ${s}`);
    return origineel(invoer, { ...init, headers: koppen });
  };
}

/** Opent het inlogvenster; geeft de sessiesleutel als het inloggen lukte. */
export function inloggenInVenster(): Promise<string | null> {
  return new Promise((klaar) => {
    const venster = window.open(`/api/auth/login?terug=${encodeURIComponent("/verkenner/koppel.html")}`, "oa-inloggen", "popup,width=520,height=680");
    if (!venster) return klaar(null);
    const bijBericht = (e: MessageEvent) => {
      if (e.origin !== location.origin || e.source !== venster) return;
      const d = e.data as { oa?: string; sessie?: string };
      if (d?.oa !== "sessie") return;
      opruimen();
      klaar(d.sessie ?? null);
    };
    const kijk = setInterval(() => {
      if (venster.closed) {
        opruimen();
        klaar(null);
      }
    }, 500);
    const opruimen = () => {
      clearInterval(kijk);
      window.removeEventListener("message", bijBericht);
    };
    window.addEventListener("message", bijBericht);
  });
}
