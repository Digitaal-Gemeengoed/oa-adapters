import type { Cursor, RtcBlok, SamenwerkAdapter, VastBlok } from "../samenwerken/adapter.js";
import type { Bewerking } from "../samenwerken/opmaak.js";
import type { EuroOfficeKitTekstverwerker } from "./kit-tekstverwerker.js";

/**
 * Samen bewerken in Euro-Office, met de assistent als plugin in de editor
 * (eurooffice-plugin): brug.js voert de opdrachten uit met
 * Asc.plugin.executeCommand(oaRtc, …) in de editor (pakket/kit-rtc.js).
 *
 * De stand is een goedkope teller uit de editor: de geschiedenis (ongedaan
 * maken) verandert bij elke eigen wijziging. Lukt dat niet (-1), dan leest de
 * binding elke tik. Let op: wijzigingen van andere Euro-Office-gebruikers in
 * dezelfde sessie (Euro-Office synchroniseert die zelf) tellen niet mee in de
 * teller maar staan wel in het document; doe dan met één van hen mee.
 */
export class EuroOfficeSamenwerk implements SamenwerkAdapter {
  readonly editor = "euro-office";
  private laatsteCursor: { cursor: Cursor | null; tijd: number } | null = null;
  private laatsteTeller = -1;

  constructor(private readonly tv: EuroOfficeKitTekstverwerker) {}

  ankersLeggen(): Promise<RtcBlok[]> {
    return this.tv.rtc<RtcBlok[]>("ankers-leggen");
  }
  blokken(): Promise<RtcBlok[]> {
    return this.tv.rtc<RtcBlok[]>("blokken");
  }
  async stand(): Promise<number> {
    const s = await this.tv.rtc<{ teller: number }>("snelle-stand");
    this.laatsteTeller = typeof s.teller === "number" ? s.teller : -1;
    return this.laatsteTeller;
  }
  /** Aantal alinea's, cursor en teller in één aanroep. */
  async snelleStand(): Promise<{ n: number; aantal: number; cursor: Cursor | null }> {
    const s = await this.tv.rtc<{ aantal: number; cursor: Cursor | null; teller: number }>("snelle-stand");
    this.laatsteCursor = { cursor: s.cursor, tijd: Date.now() };
    this.laatsteTeller = typeof s.teller === "number" ? s.teller : -1;
    return { n: this.laatsteTeller, aantal: s.aantal, cursor: s.cursor };
  }
  leesBlok(id: string): Promise<RtcBlok | null> {
    return this.tv.rtc<RtcBlok | null>("blok", { id });
  }
  /** Cursor verplaatst (onTargetPositionChanged, via brug.js): dan meteen een tik. */
  opWijziging(cb: () => void): () => void {
    return this.tv.bij("selectie", cb);
  }
  async cursor(): Promise<Cursor | null> {
    if (this.laatsteCursor && Date.now() - this.laatsteCursor.tijd < 200) return this.laatsteCursor.cursor;
    return this.tv.rtc<Cursor | null>("cursor");
  }
  async schrijfBlok(b: VastBlok): Promise<void> {
    await this.tv.rtc("schrijf-blok", b);
  }
  async pasToe(id: string, bewerkingen: Bewerking[], b: VastBlok): Promise<void> {
    await this.tv.rtc("pas-toe", { id, bewerkingen, blok: b });
  }
  async voegIn(na: string | null, b: VastBlok): Promise<void> {
    await this.tv.rtc("voeg-in", { na, blok: b });
  }
  async verwijder(id: string): Promise<void> {
    await this.tv.rtc("verwijder", { id });
  }
  async vergrendel(id: string, door: string): Promise<void> {
    await this.tv.rtc("vergrendel", { id, wie: door });
  }
  async ontgrendel(id: string): Promise<void> {
    await this.tv.rtc("ontgrendel", { id });
  }
  grendels(): Promise<string[]> {
    return this.tv.rtc<string[]>("grendels");
  }
  async gaNaar(id: string, kolom?: number): Promise<void> {
    await this.tv.rtc("ga-naar", { id, kolom: kolom ?? 0 });
  }
  /** Overnemen (neemStijlenOver) kan in de plugin nog niet: alleen de melding. */
  stijlAfdruk(): Promise<string> {
    return this.tv.rtc<string>("stijl-afdruk");
  }
}
