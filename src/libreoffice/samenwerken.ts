import type { Cursor, RtcBlok, SamenwerkAdapter, VastBlok } from "../samenwerken/adapter.js";
import type { Bewerking } from "../samenwerken/opmaak.js";
import type { LibreOfficeTekstverwerker } from "./tekstverwerker.js";

/**
 * Samen bewerken in LibreOffice Writer op de eigen computer, via de brug van
 * de extensie (libreoffice-extensie/pythonpath/oa_rtc.py, vanaf extensie
 * 0.20.0). De stand en de cursor komen in één vraag per tik.
 */
export class LibreOfficeSamenwerk implements SamenwerkAdapter {
  readonly editor = "libreoffice";
  private laatsteCursor: { cursor: Cursor | null; tijd: number } | null = null;

  constructor(private readonly tv: LibreOfficeTekstverwerker) {}

  async ankersLeggen(): Promise<RtcBlok[]> {
    return (await this.tv.rtc<{ blokken: RtcBlok[] }>("POST", "ankers", {})).blokken;
  }
  async blokken(): Promise<RtcBlok[]> {
    return (await this.tv.rtc<{ blokken: RtcBlok[] }>("GET", "blokken")).blokken;
  }
  async stand(): Promise<number> {
    const s = await this.tv.rtc<{ n: number; cursor: Cursor | null }>("GET", "stand");
    this.laatsteCursor = { cursor: s.cursor, tijd: Date.now() };
    return s.n;
  }
  async cursor(): Promise<Cursor | null> {
    // Net met de stand meegekomen: niet nog een keer vragen.
    if (this.laatsteCursor && Date.now() - this.laatsteCursor.tijd < 200) return this.laatsteCursor.cursor;
    return (await this.tv.rtc<{ cursor: Cursor | null }>("GET", "cursor")).cursor;
  }
  async schrijfBlok(b: VastBlok): Promise<void> {
    await this.tv.rtc("POST", "schrijf", { blok: b });
  }
  async pasToe(id: string, bewerkingen: Bewerking[], b: VastBlok): Promise<void> {
    await this.tv.rtc("POST", "pas-toe", { id, bewerkingen, blok: b });
  }
  async voegIn(na: string | null, b: VastBlok): Promise<void> {
    await this.tv.rtc("POST", "voeg-in", { na, blok: b });
  }
  async verwijder(id: string): Promise<void> {
    await this.tv.rtc("POST", "verwijder", { id });
  }
  async vergrendel(id: string, door: string): Promise<void> {
    await this.tv.rtc("POST", "vergrendel", { id, door });
  }
  async ontgrendel(id: string): Promise<void> {
    await this.tv.rtc("POST", "ontgrendel", { id });
  }
  async grendels(): Promise<string[]> {
    return (await this.tv.rtc<{ grendels: string[] }>("GET", "grendels")).grendels;
  }
  async gaNaar(id: string, kolom?: number): Promise<void> {
    await this.tv.rtc("POST", "ga-naar", { id, kolom: kolom ?? 0 });
  }
  async stijlAfdruk(): Promise<string> {
    return (await this.tv.rtc<{ afdruk: string }>("GET", "stijl-afdruk")).afdruk;
  }
  async neemStijlenOver(bestand: { inhoud: string; formaat: string }): Promise<void> {
    await this.tv.rtc("POST", "stijlen-overnemen", bestand);
  }
}
