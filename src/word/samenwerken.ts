/// <reference types="office-js" />
import type { Cursor, RtcBlok, SamenwerkAdapter, VastBlok } from "../samenwerken/adapter.js";
import { bewerkingen, type Bewerking } from "../samenwerken/opmaak.js";
import { alineaXml, blokVan, leesPakket, nieuweAlinea, pakketMet, pasToeOpItems, stukkenVan, VOORVOEGSEL, type Dom, type WAlinea } from "./ooxml-rtc.js";

/**
 * Samen bewerken in Word (desktop en web), via Office.js. Zie het ontwerp,
 * "De adapter", en de spike in spikes/rtc/word.
 *
 * - Ankers: verborgen bladwijzers "_oa_<id>" om elke alinea (WordApi 1.4).
 * - Lezen en schrijven via de OOXML van de alinea (ooxml-rtc.ts): tekst en
 *   opmaak als bewerkingen op de runs; wat het model niet kent blijft staan.
 * - Grendel: een tijdelijk inhoudsbesturingselement, niet te bewerken, met de
 *   naam als titel en in de kleur van de ander: in Word zichtbaar.
 * - Snel: Word meldt wijzigingen per alinea (WordApi 1.6) en een andere
 *   selectie; zonder 1.6 een goedkope afdruk van de tekst als teller.
 *
 * Niet getoetst in een echte Word (zie de README van de spike); het deel met
 * de OOXML wel (test/word-rtc.test.ts, ook heen en terug via LibreOffice).
 */
const GRENDEL_TAG = "oa-grendel:";

const dom: Dom = {
  parser: typeof DOMParser !== "undefined" ? new DOMParser() : (undefined as never),
  serializer: typeof XMLSerializer !== "undefined" ? new XMLSerializer() : (undefined as never),
};

/** Gedeelde stijlnaam → Word: ingebouwd (styleBuiltIn, taalonafhankelijk) of op naam. */
function wordStijl(gedeeld: string): { ingebouwd?: Word.BuiltInStyleName | string; naam?: string } {
  const kop = /^kop(\d)$/.exec(gedeeld);
  if (kop) return { ingebouwd: `Heading${Math.min(Number(kop[1]), 9)}` };
  const vast: Record<string, string> = { standaard: "Normal", titel: "Title", ondertitel: "Subtitle", citaat: "Quote", bijschrift: "Caption" };
  if (vast[gedeeld]) return { ingebouwd: vast[gedeeld] };
  const namen: Record<string, string> = { "platte-tekst": "Body Text", "lijst-opsomming": "List Bullet", "lijst-nummering": "List Number", lijstalinea: "List Paragraph" };
  if (namen[gedeeld]) return { naam: namen[gedeeld] };
  if (gedeeld.startsWith("eigen:")) return { naam: gedeeld.slice(6) };
  return {};
}

function nieuwId(): string {
  const tekens = "abcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  for (let i = 0; i < 8; i++) s += tekens[Math.floor(Math.random() * tekens.length)];
  return s;
}

function afdruk(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

export class WordSamenwerk implements SamenwerkAdapter {
  readonly editor: string;
  /** Teller uit de gebeurtenissen per alinea; null zonder WordApi 1.6 (dan een afdruk van de tekst). */
  private teller: number | null = null;
  private laatsteCursor: { cursor: Cursor | null; tijd: number } | null = null;
  private grendelDoor = new Map<string, string>();

  constructor() {
    this.editor = Office.context.platform === Office.PlatformType.OfficeOnline ? "word-web" : "word-desktop";
    if (!Office.context.requirements.isSetSupported("WordApi", "1.5")) (this as { stijlAfdruk?: unknown }).stijlAfdruk = undefined;
  }

  // --- lezen --------------------------------------------------------------------

  private async lichaam(ctx: Word.RequestContext): Promise<WAlinea[]> {
    const ox = ctx.document.body.getOoxml();
    await ctx.sync();
    return leesPakket(ox.value, dom).alineas.filter((a): a is WAlinea => !("tabel" in a && a.tabel === true));
  }

  async ankersLeggen(): Promise<RtcBlok[]> {
    return Word.run(async (ctx) => {
      const alineas = await this.lichaam(ctx);
      const gezien = new Set<string>();
      const ids = alineas.map((a) => {
        const id = a.ankers.find((x) => !gezien.has(x)) ?? null;
        if (id) gezien.add(id);
        return id;
      });
      if (ids.some((x) => !x)) {
        // De alinea's van Word op het hoogste niveau, in dezelfde volgorde als in de OOXML.
        const ps = ctx.document.body.paragraphs;
        ps.load("items/tableNestingLevel");
        await ctx.sync();
        const boven = ps.items.filter((p) => p.tableNestingLevel === 0);
        if (boven.length !== alineas.length) throw new Error("De opbouw van dit document wordt nog niet ondersteund voor samen bewerken (alinea's in tekstvakken of velden).");
        ids.forEach((id, i) => {
          if (id) return;
          ids[i] = nieuwId();
          boven[i]!.getRange("Content").insertBookmark(VOORVOEGSEL + ids[i]);
        });
        await ctx.sync();
      }
      return alineas.map((a, i) => blokVan(a, ids[i]!, dom));
    });
  }

  async blokken(): Promise<RtcBlok[]> {
    return Word.run(async (ctx) => {
      const gezien = new Set<string>();
      return (await this.lichaam(ctx)).map((a) => {
        const id = a.ankers.find((x) => !gezien.has(x)) ?? null;
        if (id) gezien.add(id);
        return blokVan(a, id, dom);
      });
    });
  }

  private async alineaVan(ctx: Word.RequestContext, id: string): Promise<{ p: Word.Paragraph; a: WAlinea } | null> {
    const bm = ctx.document.getBookmarkRangeOrNullObject(VOORVOEGSEL + id);
    await ctx.sync();
    if (bm.isNullObject) return null;
    const p = bm.paragraphs.getFirst();
    const ox = p.getOoxml();
    await ctx.sync();
    const a = leesPakket(ox.value, dom).alineas.find((x): x is WAlinea => !("tabel" in x && x.tabel === true));
    return a && a.ankers[0] === id ? { p, a } : null;
  }

  async leesBlok(id: string): Promise<RtcBlok | null> {
    return Word.run(async (ctx) => {
      const r = await this.alineaVan(ctx, id);
      return r ? blokVan(r.a, id, dom) : null;
    });
  }

  // --- stand, cursor en meldingen --------------------------------------------------

  async snelleStand(): Promise<{ n: number; aantal: number; cursor: Cursor | null }> {
    return Word.run(async (ctx) => {
      const ps = ctx.document.body.paragraphs;
      ps.load("items/tableNestingLevel");
      const sel = ctx.document.getSelection();
      const p = sel.paragraphs.getFirstOrNullObject();
      p.load("tableNestingLevel");
      const tekst = this.teller === null ? ctx.document.body.load("text") : null;
      await ctx.sync();
      let cursor: Cursor | null = null;
      if (!p.isNullObject && p.tableNestingLevel === 0) {
        const namen = p.getRange("Whole").getBookmarks(true, false);
        const voor = p.getRange("Start").expandTo(sel.getRange("Start"));
        voor.load("text");
        await ctx.sync();
        const id = namen.value.find((n) => n.startsWith(VOORVOEGSEL) && !n.startsWith("_oa_grendel_"))?.slice(VOORVOEGSEL.length) ?? null;
        cursor = { id, kolom: voor.text.length };
      }
      this.laatsteCursor = { cursor, tijd: Date.now() };
      return {
        n: this.teller ?? afdruk(tekst!.text),
        aantal: ps.items.filter((x) => x.tableNestingLevel === 0).length,
        cursor,
      };
    });
  }

  async stand(): Promise<number> {
    return (await this.snelleStand()).n;
  }

  async cursor(): Promise<Cursor | null> {
    if (this.laatsteCursor && Date.now() - this.laatsteCursor.tijd < 200) return this.laatsteCursor.cursor;
    return (await this.snelleStand()).cursor;
  }

  opWijziging(cb: () => void): () => void {
    const weg: (() => void)[] = [];
    const selectie = () => cb();
    Office.context.document.addHandlerAsync(Office.EventType.DocumentSelectionChanged, selectie);
    weg.push(() => Office.context.document.removeHandlerAsync(Office.EventType.DocumentSelectionChanged, { handler: selectie }));
    if (Office.context.requirements.isSetSupported("WordApi", "1.6")) {
      this.teller = 0;
      const wijziging = async () => {
        this.teller!++;
        cb();
      };
      void Word.run(async (ctx) => {
        const d = ctx.document;
        const h = [d.onParagraphChanged.add(wijziging), d.onParagraphAdded.add(wijziging), d.onParagraphDeleted.add(wijziging)];
        await ctx.sync();
        weg.push(() => {
          void (async () => {
            for (const x of h) {
              x.remove();
              await x.context.sync();
            }
          })().catch(() => undefined);
        });
      }).catch(() => {
        this.teller = null; // geen gebeurtenissen: dan de afdruk van de tekst
      });
    }
    return () => {
      for (const f of weg) f();
      this.teller = null;
    };
  }

  // --- schrijven -------------------------------------------------------------------

  private async zetStijl(ctx: Word.RequestContext, p: Word.Paragraph, a: WAlinea | null, b: VastBlok): Promise<void> {
    if (a && blokVan(a, b.id, dom).stijl === b.stijl) return;
    const w = wordStijl(b.stijl);
    try {
      if (w.ingebouwd) p.styleBuiltIn = w.ingebouwd as Word.BuiltInStyleName;
      else if (w.naam) p.style = w.naam;
      else return;
      await ctx.sync();
    } catch {
      // De stijl bestaat hier niet (of heeft een andere naam in deze taal): dan op soort en niveau.
      if (b.soort === "kop") p.styleBuiltIn = `Heading${Math.min(b.niveau || 1, 9)}` as Word.BuiltInStyleName;
      else if (b.soort === "alinea") p.styleBuiltIn = Word.BuiltInStyleName.normal;
      await ctx.sync().catch(() => undefined);
    }
  }

  /** Grendel even weg (een inhoudsbesturingselement dat niet bewerkt mag worden), daarna terug. */
  private async zonderGrendel<T>(id: string, doe: () => Promise<T>): Promise<T> {
    const door = this.grendelDoor.get(id);
    const had = await this.haalGrendelWeg(id);
    try {
      return await doe();
    } finally {
      if (had) await this.vergrendel(id, door ?? "").catch(() => undefined);
    }
  }

  async pasToe(id: string, bw: Bewerking[], b: VastBlok): Promise<void> {
    await this.zonderGrendel(id, () =>
      Word.run(async (ctx) => {
        const r = await this.alineaVan(ctx, id);
        if (!r) throw new Error(`Anker ${id} niet gevonden.`);
        const na = pasToeOpItems(r.a, bw, dom);
        const nieuw = r.p.getRange("Content").insertOoxml(pakketMet(alineaXml(na)), "Replace");
        await ctx.sync();
        const p = nieuw.paragraphs.getFirst();
        await this.zetStijl(ctx, p, r.a, b);
        // Het anker moet er nog zijn (Word maakt bladwijzers in ingevoegde OOXML soms opnieuw).
        const bm = ctx.document.getBookmarkRangeOrNullObject(VOORVOEGSEL + id);
        await ctx.sync();
        if (bm.isNullObject) {
          p.getRange("Content").insertBookmark(VOORVOEGSEL + id);
          await ctx.sync();
        }
      }),
    );
  }

  async schrijfBlok(b: VastBlok): Promise<void> {
    const nu = await this.leesBlok(b.id);
    if (!nu) throw new Error(`Anker ${b.id} niet gevonden.`);
    await this.pasToe(b.id, bewerkingen(nu.stukken ?? [{ t: nu.tekst }], b.stukken ?? [{ t: b.tekst }]), b);
  }

  async voegIn(na: string | null, b: VastBlok): Promise<void> {
    await Word.run(async (ctx) => {
      let p: Word.Paragraph;
      if (na) {
        const bm = ctx.document.getBookmarkRangeOrNullObject(VOORVOEGSEL + na);
        await ctx.sync();
        if (bm.isNullObject) throw new Error(`Anker ${na} niet gevonden.`);
        p = bm.paragraphs.getFirst().insertParagraph("", "After");
      } else p = ctx.document.body.paragraphs.getFirst().insertParagraph("", "Before");
      await ctx.sync();
      const nieuw = p.getRange("Content").insertOoxml(pakketMet(alineaXml(nieuweAlinea(b.id, b.stukken ?? [{ t: b.tekst }], dom))), "Replace");
      await ctx.sync();
      await this.zetStijl(ctx, nieuw.paragraphs.getFirst(), null, b);
    });
  }

  async verwijder(id: string): Promise<void> {
    await this.ontgrendel(id);
    await Word.run(async (ctx) => {
      const bm = ctx.document.getBookmarkRangeOrNullObject(VOORVOEGSEL + id);
      const ps = ctx.document.body.paragraphs;
      ps.load("items");
      await ctx.sync();
      if (bm.isNullObject) return;
      const p = bm.paragraphs.getFirst();
      // De laatste alinea van een document kan niet weg: dan leeg.
      if (ps.items.length <= 1) p.getRange("Content").insertText("", "Replace");
      else p.delete();
      await ctx.sync();
    });
  }

  // --- grendels ----------------------------------------------------------------------

  async vergrendel(id: string, door: string): Promise<void> {
    await Word.run(async (ctx) => {
      const al = ctx.document.contentControls.getByTag(GRENDEL_TAG + id);
      al.load("items");
      const bm = ctx.document.getBookmarkRangeOrNullObject(VOORVOEGSEL + id);
      await ctx.sync();
      if (al.items.length) return;
      if (bm.isNullObject) throw new Error(`Anker ${id} niet gevonden.`);
      const cc = bm.paragraphs.getFirst().getRange("Content").insertContentControl();
      cc.tag = GRENDEL_TAG + id;
      cc.title = door ? `${door} typt hier` : "Een collega typt hier";
      cc.appearance = "Tags";
      cc.color = "#1565C0";
      cc.cannotDelete = true;
      cc.cannotEdit = true;
      await ctx.sync();
    });
    this.grendelDoor.set(id, door);
  }

  async ontgrendel(id: string): Promise<void> {
    this.grendelDoor.delete(id);
    await this.haalGrendelWeg(id);
  }

  private haalGrendelWeg(id: string): Promise<boolean> {
    return Word.run(async (ctx) => {
      const ccs = ctx.document.contentControls.getByTag(GRENDEL_TAG + id);
      ccs.load("items");
      await ctx.sync();
      for (const cc of ccs.items) {
        cc.cannotEdit = false;
        cc.cannotDelete = false;
        cc.delete(true);
      }
      await ctx.sync();
      return ccs.items.length > 0;
    });
  }

  async grendels(): Promise<string[]> {
    return Word.run(async (ctx) => {
      const ccs = ctx.document.contentControls;
      ccs.load("items/tag");
      await ctx.sync();
      return ccs.items.filter((c) => c.tag?.startsWith(GRENDEL_TAG)).map((c) => c.tag.slice(GRENDEL_TAG.length));
    });
  }

  // --- overig ---------------------------------------------------------------------------

  /** Naar het begin van het blok (Word kan niet zomaar naar teken n; de alinea is genoeg). */
  async gaNaar(id: string): Promise<void> {
    await Word.run(async (ctx) => {
      const bm = ctx.document.getBookmarkRangeOrNullObject(VOORVOEGSEL + id);
      await ctx.sync();
      if (bm.isNullObject) return;
      bm.paragraphs.getFirst().getRange("Start").select();
      await ctx.sync();
    });
  }

  /** De opmaakprofielen in gebruik (WordApi 1.5). Overnemen kan in Word nog niet: dan opnieuw openen. */
  async stijlAfdruk(): Promise<string> {
    return Word.run(async (ctx) => {
      const st = ctx.document.getStyles();
      st.load("items/nameLocal,items/type,items/inUse,items/font/name,items/font/size,items/font/bold,items/font/italic,items/font/color");
      await ctx.sync();
      const delen = st.items
        .filter((s) => s.inUse)
        .map((s) => `${s.nameLocal}|${s.type}|${s.font.name}|${s.font.size}|${s.font.bold}|${s.font.italic}|${s.font.color}`)
        .sort();
      return afdruk(delen.join("\n")).toString(16);
    });
  }
}

/** Voor de toetsen: de stukken van een alinea zoals Word ze geeft. */
export { stukkenVan as stukkenVanWordAlinea };
