/// <reference types="office-js" />
/**
 * Spike W1 (RTC 0.1), Word-kant: dezelfde opdrachten als kit-rtc.js, via Office.js.
 *
 * - Ankers: verborgen bladwijzers "_oa_<id>" om elke alinea (WordApi 1.4).
 * - Grendel: tijdelijk inhoudsbesturingselement met cannotEdit (WordApi 1.1).
 * - Wijzigingen: onParagraphChanged/Added/Deleted (WordApi 1.6), met de bron
 *   (Local/Remote) in de gebeurtenis.
 *
 * Bewust zonder afhankelijkheid van oa-paneel of oa-kern, zodat de spike los
 * te draaien is.
 */

export const VOORVOEGSEL = "_oa_";
export const GRENDEL_TAG = "oa-grendel:";

export interface Blok {
  id: string | null;
  soort: "alinea" | "kop" | "lijst" | "eenheid";
  niveau: number;
  stijl: string;
  tekst: string;
}

const KOP = /^heading(\d)$/i;

function nieuwId(): string {
  const tekens = "abcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  for (let i = 0; i < 8; i++) s += tekens[Math.floor(Math.random() * tekens.length)];
  return s;
}

function soortVan(p: Word.Paragraph): Pick<Blok, "soort" | "niveau" | "stijl"> {
  const stijl = p.styleBuiltIn && p.styleBuiltIn !== "Other" ? p.styleBuiltIn : p.style;
  const m = KOP.exec(String(p.styleBuiltIn));
  if (m) return { soort: "kop", niveau: Math.min(Number(m[1]), 6), stijl };
  if (p.isListItem) return { soort: "lijst", niveau: 1, stijl };
  return { soort: "alinea", niveau: 0, stijl };
}

/** Ondersteunt deze Word de API's die de spike nodig heeft? (S6) */
export function ondersteuning(): Record<string, boolean> {
  const r = (v: string) => Office.context.requirements.isSetSupported("WordApi", v);
  return { "WordApi 1.4 (bladwijzers)": r("1.4"), "WordApi 1.6 (gebeurtenissen per alinea)": r("1.6") };
}

/** Legt ontbrekende ankers en geeft de blokken in documentvolgorde (S1). */
export async function ankersLeggen(maak = true): Promise<Blok[]> {
  return Word.run(async (ctx) => {
    const alineas = ctx.document.body.paragraphs;
    alineas.load("items/text,items/style,items/styleBuiltIn,items/isListItem,items/tableNestingLevel");
    await ctx.sync();
    const namen = alineas.items.map((p) => (p.tableNestingLevel > 0 ? null : p.getRange("Whole").getBookmarks(true, false)));
    await ctx.sync();
    const uit: Blok[] = [];
    const gezien = new Set<string>();
    let inTabel = false;
    alineas.items.forEach((p, i) => {
      if (p.tableNestingLevel > 0) {
        if (!inTabel) uit.push({ id: null, soort: "eenheid", niveau: 0, stijl: "", tekst: "" });
        inTabel = true;
        return;
      }
      inTabel = false;
      let id = (namen[i]?.value ?? []).find((n) => n.startsWith(VOORVOEGSEL))?.slice(VOORVOEGSEL.length) ?? null;
      if (id && gezien.has(id)) id = null;
      if (!id && maak) {
        id = nieuwId();
        p.getRange("Content").insertBookmark(VOORVOEGSEL + id);
      }
      if (id) gezien.add(id);
      uit.push({ id, ...soortVan(p), tekst: p.text });
    });
    await ctx.sync();
    return uit;
  });
}

/** Vervangt de tekst (en eventueel de stijl) binnen het anker (S2). */
export async function schrijfBlok(b: Blok): Promise<{ hersteld: boolean }> {
  if (!b.id) throw new Error("Blok zonder anker.");
  return Word.run(async (ctx) => {
    const naam = VOORVOEGSEL + b.id;
    const bereik = ctx.document.getBookmarkRangeOrNullObject(naam);
    await ctx.sync();
    if (bereik.isNullObject) throw new Error("Anker " + b.id + " niet gevonden.");
    const alinea = bereik.paragraphs.getFirst();
    const nieuw = alinea.getRange("Content").insertText(b.tekst, "Replace");
    if (b.stijl) alinea.style = b.stijl;
    await ctx.sync();
    const na = ctx.document.getBookmarkRangeOrNullObject(naam);
    na.load("text");
    await ctx.sync();
    if (na.isNullObject || na.text !== b.tekst) {
      nieuw.paragraphs.getFirst().getRange("Content").insertBookmark(naam);
      await ctx.sync();
      return { hersteld: true };
    }
    return { hersteld: false };
  });
}

/** Anker van de alinea waar de selectie begint (S3). */
export async function cursor(): Promise<{ id: string | null; tekst: string } | null> {
  return Word.run(async (ctx) => {
    const sel = ctx.document.getSelection();
    const p = sel.paragraphs.getFirstOrNullObject();
    p.load("text");
    await ctx.sync();
    if (p.isNullObject) return null;
    const namen = p.getRange("Whole").getBookmarks(true, false);
    await ctx.sync();
    const id = namen.value.find((n) => n.startsWith(VOORVOEGSEL))?.slice(VOORVOEGSEL.length) ?? null;
    return { id, tekst: p.text };
  });
}

/** Zet de grendel: een inhoudsbesturingselement met cannotEdit om de alinea (S4). */
export async function vergrendel(id: string, wie: string): Promise<void> {
  await Word.run(async (ctx) => {
    const bereik = ctx.document.getBookmarkRangeOrNullObject(VOORVOEGSEL + id);
    await ctx.sync();
    if (bereik.isNullObject) throw new Error("Anker " + id + " niet gevonden.");
    const cc = bereik.paragraphs.getFirst().getRange("Content").insertContentControl();
    cc.tag = GRENDEL_TAG + id;
    cc.title = wie;
    cc.appearance = "BoundingBox";
    cc.cannotDelete = true;
    cc.cannotEdit = true;
    await ctx.sync();
  });
}

export async function ontgrendel(id: string): Promise<boolean> {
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

export async function grendels(): Promise<string[]> {
  return Word.run(async (ctx) => {
    const ccs = ctx.document.contentControls;
    ccs.load("items/tag");
    await ctx.sync();
    return ccs.items.filter((c) => c.tag?.startsWith(GRENDEL_TAG)).map((c) => c.tag.slice(GRENDEL_TAG.length));
  });
}

/** Volgt wijzigingen per alinea (WordApi 1.6); geeft een functie om te stoppen. */
export async function volgWijzigingen(
  cb: (soort: string, bron: string, aantal: number) => void,
): Promise<() => Promise<void>> {
  const handlers: OfficeExtension.EventHandlerResult<unknown>[] = [];
  await Word.run(async (ctx) => {
    const d = ctx.document;
    handlers.push(d.onParagraphChanged.add(async (e) => cb("gewijzigd", e.source, e.uniqueLocalIds.length)));
    handlers.push(d.onParagraphAdded.add(async (e) => cb("toegevoegd", e.source, e.uniqueLocalIds.length)));
    handlers.push(d.onParagraphDeleted.add(async (e) => cb("verwijderd", e.source, e.uniqueLocalIds.length)));
    await ctx.sync();
  });
  return async () => {
    for (const h of handlers) {
      h.remove();
      await h.context.sync();
    }
  };
}

/**
 * Eenvoudige vingerafdruk (FNV-1a), gelijk aan die in kit-rtc.js. Op soort en
 * niveau, niet op de stijlnaam: die verschilt per editor en per taal
 * ("Heading 2", "Kop 2").
 */
export function vingerafdruk(b: Pick<Blok, "soort" | "niveau" | "tekst">): string {
  const s = b.soort + ":" + b.niveau + "\u0001" + b.tekst.replace(/\s+/g, " ").trim();
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return ("0000000" + h.toString(16)).slice(-8);
}
