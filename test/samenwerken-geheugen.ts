import type { Cursor, RtcBlok, SamenwerkAdapter, VastBlok } from "../src/samenwerken/adapter.js";
import { normaliseer, pasToe as pasToeOp, tekstVan, type Bewerking, type Kenmerken, type Stuk } from "../src/samenwerken/opmaak.js";

/**
 * Een editor in het geheugen voor de toetsen van de samenwerkmodule. Gedraagt
 * zich zoals de LibreOffice-brug: ankers als bladwijzers per alinea, een
 * wijzigingsteller, grendels die typen (niet de API) tegenhouden.
 */
interface Alinea {
  anker: string | null;
  soort: RtcBlok["soort"];
  niveau: number;
  stijl: string;
  tekst: string;
  /** Directe opmaak; leeg = geen. */
  stukken?: Stuk[];
  /** Opmaak die het model niet kent (een lettertype): moet blijven staan. */
  lettertype?: string;
}

let teller = 0;

export class GeheugenEditor implements SamenwerkAdapter {
  readonly editor: string;
  alineas: Alinea[];
  wijzigingen = 0;
  cursorOp: number | null = null;
  vergrendeld = new Map<string, string>();
  /** Meldingen aan de sessie (zoals de extensie): uit te zetten om de oude werking te meten. */
  meldt = true;
  private luisteraars = new Set<() => void>();
  leesBlokAanroepen = 0;
  blokkenAanroepen = 0;
  private gebeurd() {
    if (this.meldt) for (const f of this.luisteraars) f();
  }

  constructor(naam: string, teksten: (string | Partial<Alinea>)[]) {
    this.editor = naam;
    this.alineas = teksten.map((t) => ({ anker: null, soort: "alinea", niveau: 0, stijl: "Standard", tekst: "", ...(typeof t === "string" ? { tekst: t } : t) }));
  }

  // --- wat de gebruiker doet ----------------------------------------------------------
  /** Typen in alinea i (achteraan). Gooit als de alinea vergrendeld is, zoals de editor. */
  typ(i: number, tekst: string, plek?: number) {
    const a = this.alineas[i]!;
    if (a.anker && this.vergrendeld.has(a.anker)) throw new Error("vergrendeld");
    const p = plek ?? a.tekst.length;
    if (a.stukken) {
      // Zoals een editor: nieuwe tekst krijgt de opmaak van het teken ervoor.
      let n = 0;
      let erv: Kenmerken = {};
      for (const s of a.stukken) {
        if (p > n && p <= n + s.t.length) erv = s.a ?? {};
        n += s.t.length;
      }
      a.stukken = pasToeOp(a.stukken, [{ soort: "erbij", pos: p, tekst, a: erv }]);
    }
    a.tekst = a.tekst.slice(0, p) + tekst + a.tekst.slice(p);
    this.cursorOp = i;
    this.wijzigingen++;
    this.gebeurd();
  }
  /** Opmaak zetten op tekens van..tot in alinea i (zoals de gebruiker met Ctrl+B). */
  opmaak(i: number, van: number, tot: number, a: Kenmerken) {
    const al = this.alineas[i]!;
    const nu = al.stukken ?? [{ t: al.tekst }];
    al.stukken = pasToeOp(nu, [{ soort: "opmaak", pos: van, n: tot - van, a }]);
    this.cursorOp = i;
    this.wijzigingen++;
    this.gebeurd();
  }
  /** Enter achter alinea i: een nieuwe, lege alinea zonder anker. */
  enter(i: number, tekst = "") {
    this.alineas.splice(i + 1, 0, { anker: null, soort: "alinea", niveau: 0, stijl: "Standard", tekst });
    this.cursorOp = i + 1;
    this.wijzigingen++;
    this.gebeurd();
  }
  wis(i: number) {
    this.alineas.splice(i, 1);
    this.cursorOp = null;
    this.wijzigingen++;
    this.gebeurd();
  }
  teksten(): string[] {
    return this.alineas.map((a) => a.tekst);
  }

  // --- SamenwerkAdapter -------------------------------------------------------------
  async ankersLeggen(): Promise<RtcBlok[]> {
    const gezien = new Set<string>();
    for (const a of this.alineas) {
      if (!a.anker || gezien.has(a.anker)) a.anker = `g${++teller}`;
      gezien.add(a.anker);
    }
    return this.blokken();
  }
  async blokken(): Promise<RtcBlok[]> {
    this.blokkenAanroepen++;
    return this.alineas.map((a) => ({ id: a.anker, soort: a.soort, niveau: a.niveau, stijl: a.stijl, tekst: a.tekst, ...(a.stukken ? { stukken: normaliseer(a.stukken) } : {}) }));
  }
  async stand(): Promise<number> {
    return this.wijzigingen;
  }
  async snelleStand() {
    return { n: this.wijzigingen, aantal: this.alineas.length, cursor: await this.cursor() };
  }
  async leesBlok(id: string): Promise<RtcBlok | null> {
    this.leesBlokAanroepen++;
    const a = this.alineas.find((x) => x.anker === id);
    return a ? { id: a.anker, soort: a.soort, niveau: a.niveau, stijl: a.stijl, tekst: a.tekst, ...(a.stukken ? { stukken: normaliseer(a.stukken) } : {}) } : null;
  }
  opWijziging(cb: () => void): () => void {
    this.luisteraars.add(cb);
    return () => this.luisteraars.delete(cb);
  }
  private index(id: string): number {
    const i = this.alineas.findIndex((a) => a.anker === id);
    if (i < 0) throw new Error(`geen anker ${id}`);
    return i;
  }
  async schrijfBlok(b: VastBlok): Promise<void> {
    const a = this.alineas[this.index(b.id)]!;
    Object.assign(a, { tekst: b.tekst, soort: b.soort, niveau: b.niveau, stijl: b.stijl, stukken: b.stukken ? normaliseer(b.stukken) : undefined, lettertype: undefined });
    this.wijzigingen++;
  }
  /** Bewerkingen: alleen wat verandert; het lettertype blijft. */
  pasToeAanroepen = 0;
  async pasToe(id: string, bw: Bewerking[], b: VastBlok): Promise<void> {
    const a = this.alineas[this.index(id)]!;
    a.stukken = pasToeOp(a.stukken ?? [{ t: a.tekst }], bw);
    a.tekst = tekstVan(a.stukken);
    Object.assign(a, { soort: b.soort, niveau: b.niveau, stijl: b.stijl });
    this.pasToeAanroepen++;
    this.wijzigingen++;
  }
  async voegIn(na: string | null, b: VastBlok): Promise<void> {
    const i = na ? this.index(na) + 1 : 0;
    this.alineas.splice(i, 0, { anker: b.id, soort: b.soort, niveau: b.niveau, stijl: b.stijl, tekst: b.tekst, ...(b.stukken ? { stukken: normaliseer(b.stukken) } : {}) });
    if (this.cursorOp !== null && this.cursorOp >= i) this.cursorOp++;
    this.wijzigingen++;
  }
  async verwijder(id: string): Promise<void> {
    const i = this.index(id);
    this.alineas.splice(i, 1);
    if (this.cursorOp !== null && this.cursorOp > i) this.cursorOp--;
    this.wijzigingen++;
  }
  async cursor(): Promise<Cursor | null> {
    if (this.cursorOp === null) return null;
    const a = this.alineas[this.cursorOp];
    return a ? { id: a.anker, kolom: this.kolomOp } : null;
  }
  async vergrendel(id: string, door: string): Promise<void> {
    this.index(id);
    this.vergrendeld.set(id, door);
  }
  async ontgrendel(id: string): Promise<void> {
    this.vergrendeld.delete(id);
  }
  async grendels(): Promise<string[]> {
    return [...this.vergrendeld.keys()];
  }
  kolomOp = 0;
  async gaNaar(id: string, kolom?: number): Promise<void> {
    this.cursorOp = this.index(id);
    this.kolomOp = kolom ?? 0;
  }
  /** Opmaakprofielen: een getal dat de test ophoogt; overnemen neemt dat van het bestand. */
  profielen = "v1";
  overgenomen: { inhoud: string; formaat: string }[] = [];
  async stijlAfdruk(): Promise<string> {
    return this.profielen;
  }
  async neemStijlenOver(bestand: { inhoud: string; formaat: string }): Promise<void> {
    this.overgenomen.push(bestand);
    this.profielen = bestand.inhoud;
  }
}
