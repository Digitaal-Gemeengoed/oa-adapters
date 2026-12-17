import * as Y from "yjs";
import type { RtcBlok, SamenwerkAdapter, VastBlok } from "./adapter.js";
import { aanwezig, bewerkingen, gelijkeKenmerken, normaliseer, uitDelta, voorYjs, type Stuk } from "./opmaak.js";

/**
 * De modelbinding: houdt het gedeelde model (Y.Doc) en het document in de
 * editor gelijk. Zie het ontwerp, "Werking per stap", stap 3 tot en met 6.
 *
 * Het model:
 *
 *   blokken: Y.Array<Y.Map>  in documentvolgorde
 *     id, soort, niveau, stijl: waarden (stijl in de gedeelde naam)
 *     tekst: Y.Text, met de directe opmaak als kenmerken (opmaak.ts)
 *
 * De binding onthoudt de *basis*: hoe het document eruitzag na de laatste
 * keer dat het met het model gelijk was. Zo is het een drieweg-vergelijking:
 *
 * - wat in de editor anders is dan de basis, heeft de gebruiker gedaan; dat
 *   gaat als bewerking naar het model (Y.Text voegt het samen met wat
 *   anderen tegelijk deden);
 * - wat in het model anders is dan de basis, deden anderen; dat schrijft de
 *   adapter in het document.
 *
 * Een blok waar de eigen cursor staat, schrijft de binding niet; dat wacht
 * tot de cursor weg is (de grendel van de anderen maakt het zeldzaam).
 */
export const BLOKKEN = "blokken";

type Basis = Map<string, VastBlok>;

export interface Wijziging {
  /** Blokken die naar het model gingen (lokale wijziging). */
  naarModel: number;
  /** Blokken die in het document zijn geschreven, ingevoegd of verwijderd. */
  naarDocument: number;
  /** Blokken die wachten omdat de eigen cursor erin staat. */
  wachtend: string[];
}

export class Modelbinding {
  private basis: Basis = new Map();
  private volgorde: string[] = [];
  private laatsteStand = Number.NaN;

  constructor(
    private readonly doc: Y.Doc,
    private readonly adapter: SamenwerkAdapter,
    /** Herkomst van eigen transacties, om ze van die van anderen te onderscheiden. */
    readonly herkomst: object = {},
  ) {}

  get model(): Y.Array<Y.Map<unknown>> {
    return this.doc.getArray<Y.Map<unknown>>(BLOKKEN);
  }

  /** Het model als lijst (alleen blokken met een anker). */
  modelBlokken(): VastBlok[] {
    const uit: VastBlok[] = [];
    for (const m of this.model.toArray()) {
      const id = m.get("id");
      if (typeof id !== "string") continue;
      const t = m.get("tekst");
      const stukken = t instanceof Y.Text ? uitDelta(t.toDelta()) : normaliseer([{ t: String(t ?? "") }]);
      uit.push({
        id,
        soort: (m.get("soort") as VastBlok["soort"]) ?? "alinea",
        niveau: Number(m.get("niveau") ?? 0),
        stijl: String(m.get("stijl") ?? ""),
        tekst: stukken.map((x) => x.t).join(""),
        stukken,
      });
    }
    return uit;
  }

  leeg(): boolean {
    return this.model.length === 0;
  }

  /** Stap 3: de eerste deelnemer vult het model uit zijn document. */
  async vul(): Promise<number> {
    const blokken = vast(await this.adapter.ankersLeggen());
    this.doc.transact(() => {
      if (this.model.length) this.model.delete(0, this.model.length);
      this.model.insert(0, blokken.map(maakBlok));
    }, this.herkomst);
    this.zetBasis(blokken);
    return blokken.length;
  }

  /**
   * Stap 4: een volgende deelnemer sluit aan. Het eigen document wordt gelijk
   * gemaakt aan het model: wat ontbreekt komt erbij, wat het model niet kent
   * gaat weg, wat afwijkt wordt overschreven. Zelfde ankers (zelfde versie):
   * alleen de afwijkende blokken.
   */
  async sluitAan(): Promise<Wijziging> {
    const lokaal = vast(await this.adapter.ankersLeggen());
    this.zetBasis(lokaal);
    return this.naarDocument(new Set());
  }

  /**
   * Stap 5: lokale wijzigingen naar het model. `forceer`: ook lezen als de
   * stand van de editor niet veranderde.
   */
  async vanDocument(forceer = false): Promise<number> {
    // Het snelle pad: zelfde structuur en de cursor in een bekend blok: alleen dat blok lezen.
    if (this.adapter.snelleStand && this.adapter.leesBlok) {
      const s = await this.adapter.snelleStand();
      this.laatsteSnelle = s;
      if (!forceer && s.n >= 0 && s.n === this.laatsteStand) return 0;
      // Het vangnet (forceer) alleen als er sinds de vorige keer alles lezen iets veranderde.
      if (forceer && s.n >= 0 && s.n === this.standVolledig) return 0;
      const id = s.cursor?.id;
      if (!forceer && id && s.aantal === this.volgorde.length && this.basis.has(id)) {
        const b = await this.adapter.leesBlok(id);
        if (b && b.id === id && verschilt(this.basis.get(id)!, b)) {
          this.laatsteStand = s.n;
          let n = 0;
          this.doc.transact(() => (n = this.blokNaarModel(this.basis.get(id)!, b as VastBlok) ? 1 : 0), this.herkomst);
          this.basis.set(id, { ...(b as VastBlok) });
          return n;
        }
        // Het blok van de cursor is niet veranderd: dan ergens anders (zoeken en vervangen,
        // een menu): alles lezen, hieronder.
      }
      return this.vanHeelDocument(s.n);
    }
    return this.vanHeelDocument(await this.adapter.stand(), forceer);
  }

  /** De laatste snelle stand (met de cursor), voor de sessie: dan hoeft die niet nog eens te vragen. */
  laatsteSnelle: { n: number; aantal: number; cursor: { id: string | null; kolom: number } | null } | null = null;

  private standVolledig = Number.NaN;

  private async vanHeelDocument(stand: number, forceer = false): Promise<number> {
    this.standVolledig = stand;
    if (!forceer && !this.adapter.snelleStand && stand >= 0 && stand === this.laatsteStand) return 0;
    let lokaal = await this.adapter.blokken();
    if (lokaal.some((b) => !b.id)) lokaal = await this.adapter.ankersLeggen();
    // De stand van vóór het lezen: wat daarna nog veranderde, leest de volgende tik.
    this.laatsteStand = stand;
    const nu = vast(lokaal);
    // Dubbele ankers (een alinea gekopieerd): de tweede telt niet mee tot de adapter een nieuw anker legt.
    const gezien = new Set<string>();
    const uniek = nu.filter((b) => (gezien.has(b.id) ? false : (gezien.add(b.id), true)));

    let n = 0;
    const ids = new Set(uniek.map((b) => b.id));
    this.doc.transact(() => {
      // Verwijderd in het document.
      for (const id of this.volgorde) {
        if (ids.has(id)) continue;
        const i = this.indexVan(id);
        if (i >= 0) {
          this.model.delete(i, 1);
          n++;
        }
      }
      // Nieuw en gewijzigd.
      for (let i = 0; i < uniek.length; i++) {
        const b = uniek[i]!;
        const oud = this.basis.get(b.id);
        if (!oud) {
          if (this.indexVan(b.id) >= 0) continue; // al in het model (van een ander)
          let na = -1;
          for (let j = i - 1; j >= 0 && na < 0; j--) na = this.indexVan(uniek[j]!.id);
          this.model.insert(na + 1, [maakBlok(b)]);
          n++;
          continue;
        }
        if (this.blokNaarModel(oud, b)) n++;
      }
    }, this.herkomst);
    this.zetBasis(uniek);
    return n;
  }

  /** Eén blok van het document naar het model (binnen een transactie). */
  private blokNaarModel(oud: VastBlok, b: VastBlok): boolean {
    const i2 = this.indexVan(b.id);
    if (i2 < 0) return false; // door een ander verwijderd; dat volgt in naarDocument
    const m = this.model.get(i2);
    let gewijzigd = false;
    if (!gelijkeStukken(stukkenVan(oud), stukkenVan(b))) {
      const t = m.get("tekst") as Y.Text;
      if (t.toString() === oud.tekst) {
        // Het gewone geval: het model is nog gelijk aan de basis. Tekst en opmaak precies.
        for (const x of bewerkingen(stukkenVan(oud), stukkenVan(b))) {
          if (x.soort === "weg") t.delete(x.pos, x.n);
          else if (x.soort === "erbij") t.insert(x.pos, x.tekst, voorYjs(x.a));
          else t.format(x.pos, x.n, voorYjs(x.a));
        }
      } else {
        // Een ander wijzigde dit blok intussen (zeldzaam, door de grendel): alleen de tekst,
        // op een plek die meeschuift met wat de ander deed.
        const v = verschil(oud.tekst, b.tekst);
        const pos = Math.min(verschuif(v.pos, verschil(oud.tekst, t.toString())), t.length);
        if (v.weg) t.delete(pos, Math.min(v.weg, t.length - pos));
        if (v.erbij) t.insert(pos, v.erbij);
      }
      gewijzigd = true;
    }
    if (oud.soort !== b.soort || oud.niveau !== b.niveau || oud.stijl !== b.stijl) {
      m.set("soort", b.soort);
      m.set("niveau", b.niveau);
      m.set("stijl", b.stijl);
      gewijzigd = true;
    }
    return gewijzigd;
  }

  /**
   * Stap 6: wat anderen deden naar het document. `bezet`: blokken waar de
   * eigen cursor staat; die wachten.
   */
  async naarDocument(bezet: Set<string>): Promise<Wijziging> {
    const model = this.modelBlokken();
    const inModel = new Set(model.map((b) => b.id));
    let n = 0;
    for (const id of [...this.volgorde]) {
      if (inModel.has(id)) continue;
      await this.adapter.verwijder(id);
      this.basis.delete(id);
      n++;
    }
    const wachtend: string[] = [];
    const nieuweVolgorde: string[] = [];
    let vorige: string | null = null;
    for (const b of model) {
      const oud = this.basis.get(b.id);
      if (!oud) {
        await this.adapter.voegIn(vorige, b);
        this.basis.set(b.id, b);
        n++;
      } else if (verschilt(oud, b)) {
        if (bezet.has(b.id)) wachtend.push(b.id);
        else {
          // Liefst als bewerkingen: dan blijft staan wat het model niet kent (lettertype, markering …).
          if (this.adapter.pasToe) await this.adapter.pasToe(b.id, bewerkingen(stukkenVan(oud), stukkenVan(b)), b);
          else await this.adapter.schrijfBlok(b);
          this.basis.set(b.id, b);
          n++;
        }
      }
      nieuweVolgorde.push(b.id);
      vorige = b.id;
    }
    this.volgorde = nieuweVolgorde;
    // Eigen schrijfacties veranderen de stand van de editor: niet terug naar het model sturen.
    if (n) this.laatsteStand = this.adapter.snelleStand ? (await this.adapter.snelleStand()).n : await this.adapter.stand();
    return { naarModel: 0, naarDocument: n, wachtend };
  }

  /** Voor de vastlegger en de toetsen: wijkt het document af van het model? */
  async afwijkingen(): Promise<string[]> {
    const lokaal = new Map(vast(await this.adapter.blokken()).map((b) => [b.id, b]));
    const uit: string[] = [];
    for (const b of this.modelBlokken()) {
      const l = lokaal.get(b.id);
      if (!l || verschilt(l, b)) uit.push(b.id);
    }
    return uit;
  }

  private indexVan(id: string): number {
    const a = this.model.toArray();
    for (let i = 0; i < a.length; i++) if (a[i]!.get("id") === id) return i;
    return -1;
  }

  private zetBasis(blokken: VastBlok[]) {
    this.basis = new Map(blokken.map((b) => [b.id, { ...b }]));
    this.volgorde = blokken.map((b) => b.id);
  }
}

function vast(blokken: RtcBlok[]): VastBlok[] {
  return blokken.filter((b): b is VastBlok => typeof b.id === "string" && b.id.length > 0);
}

function maakBlok(b: VastBlok): Y.Map<unknown> {
  const m = new Y.Map<unknown>();
  m.set("id", b.id);
  m.set("soort", b.soort);
  m.set("niveau", b.niveau);
  m.set("stijl", b.stijl);
  const t = new Y.Text();
  let pos = 0;
  for (const s of stukkenVan(b)) {
    t.insert(pos, s.t, aanwezig(s.a ?? {}));
    pos += s.t.length;
  }
  m.set("tekst", t);
  return m;
}

/** De stukken van een blok; zonder stukken: de tekst zonder opmaak. */
export function stukkenVan(b: Pick<RtcBlok, "tekst" | "stukken">): Stuk[] {
  return normaliseer(b.stukken ?? [{ t: b.tekst }]);
}

function gelijkeStukken(a: Stuk[], b: Stuk[]): boolean {
  return a.length === b.length && a.every((x, i) => x.t === b[i]!.t && gelijkeKenmerken(x.a, b[i]!.a));
}

/** Verschilt het blok in tekst, opmaak, soort, niveau of stijl? */
function verschilt(a: RtcBlok, b: RtcBlok): boolean {
  return a.soort !== b.soort || a.niveau !== b.niveau || a.stijl !== b.stijl || !gelijkeStukken(stukkenVan(a), stukkenVan(b));
}

/** Een plek in de oude tekst, na een wijziging `r` van een ander. */
function verschuif(pos: number, r: { pos: number; weg: number; erbij: string }): number {
  if (pos <= r.pos) return pos;
  if (pos >= r.pos + r.weg) return pos + r.erbij.length - r.weg;
  return r.pos + r.erbij.length;
}

/** Het kleinste aaneengesloten verschil: gemeenschappelijk begin en einde eraf. */
export function verschil(oud: string, nieuw: string): { pos: number; weg: number; erbij: string } {
  let begin = 0;
  const max = Math.min(oud.length, nieuw.length);
  while (begin < max && oud.charCodeAt(begin) === nieuw.charCodeAt(begin)) begin++;
  let eind = 0;
  while (eind < max - begin && oud.charCodeAt(oud.length - 1 - eind) === nieuw.charCodeAt(nieuw.length - 1 - eind)) eind++;
  return { pos: begin, weg: oud.length - begin - eind, erbij: nieuw.slice(begin, nieuw.length - eind) };
}
