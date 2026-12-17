import type { Cursor, RtcBlok, SamenwerkAdapter, VastBlok } from "../samenwerken/adapter.js";
import type { Bewerking } from "../samenwerken/opmaak.js";
import type { CollaboraKitTekstverwerker } from "./kit-tekstverwerker.js";

/**
 * Samen bewerken in Collabora Online, met de assistent als extensie in
 * Collabora (collabora-extensie): brug.js voert de opdrachten uit met
 * cool.callRemote(oaRtc, …) in de kit van het document (pakket/kit-rtc.js).
 *
 * Collabora heeft geen goedkope wijzigingsteller: de stand telt
 * cool.document.onModified mee, en zonder die gebeurtenis leest de binding
 * elke tik (stand -1).
 */
export class CollaboraSamenwerk implements SamenwerkAdapter {
  readonly editor = "collabora";
  private teller = 0;
  private gebeurtenissen = false;
  private tikken = 0;

  constructor(private readonly tv: CollaboraKitTekstverwerker) {
    tv.bij("gewijzigd", () => {
      this.gebeurtenissen = true;
      this.teller++;
    });
  }

  ankersLeggen(): Promise<RtcBlok[]> {
    return this.tv.rtc<RtcBlok[]>("ankers-leggen");
  }
  blokken(): Promise<RtcBlok[]> {
    return this.tv.rtc<RtcBlok[]>("blokken");
  }
  async stand(): Promise<number> {
    // onModified meldt in Collabora vooral dat het document gewijzigd *is*, niet elke wijziging:
    // pas vertrouwen als hij al eens kwam, en dan nog elke vijfde tik toch lezen.
    if (!this.gebeurtenissen || ++this.tikken % 5 === 0) return -1;
    return this.teller;
  }
  cursor(): Promise<Cursor | null> {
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
  /** Overnemen (neemStijlenOver) kan in de kit nog niet: daar moet het bestand naar de server; dan herladen. */
  stijlAfdruk(): Promise<string> {
    return this.tv.rtc<string>("stijl-afdruk");
  }
}
