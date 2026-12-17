import type { Cursor, RtcBlok, SamenwerkAdapter, VastBlok } from "../src/samenwerken/adapter.js";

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
}

let teller = 0;

export class GeheugenEditor implements SamenwerkAdapter {
  readonly editor: string;
  alineas: Alinea[];
  wijzigingen = 0;
  cursorOp: number | null = null;
  vergrendeld = new Map<string, string>();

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
    a.tekst = a.tekst.slice(0, p) + tekst + a.tekst.slice(p);
    this.cursorOp = i;
    this.wijzigingen++;
  }
  /** Enter achter alinea i: een nieuwe, lege alinea zonder anker. */
  enter(i: number, tekst = "") {
    this.alineas.splice(i + 1, 0, { anker: null, soort: "alinea", niveau: 0, stijl: "Standard", tekst });
    this.cursorOp = i + 1;
    this.wijzigingen++;
  }
  wis(i: number) {
    this.alineas.splice(i, 1);
    this.cursorOp = null;
    this.wijzigingen++;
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
    return this.alineas.map((a) => ({ id: a.anker, soort: a.soort, niveau: a.niveau, stijl: a.stijl, tekst: a.tekst }));
  }
  async stand(): Promise<number> {
    return this.wijzigingen;
  }
  private index(id: string): number {
    const i = this.alineas.findIndex((a) => a.anker === id);
    if (i < 0) throw new Error(`geen anker ${id}`);
    return i;
  }
  async schrijfBlok(b: VastBlok): Promise<void> {
    const a = this.alineas[this.index(b.id)]!;
    Object.assign(a, { tekst: b.tekst, soort: b.soort, niveau: b.niveau, stijl: b.stijl });
    this.wijzigingen++;
  }
  async voegIn(na: string | null, b: VastBlok): Promise<void> {
    const i = na ? this.index(na) + 1 : 0;
    this.alineas.splice(i, 0, { anker: b.id, soort: b.soort, niveau: b.niveau, stijl: b.stijl, tekst: b.tekst });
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
    return a ? { id: a.anker, kolom: 0 } : null;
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
  async gaNaar(id: string): Promise<void> {
    this.cursorOp = this.index(id);
  }
}
