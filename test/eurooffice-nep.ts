/**
 * Een nagebootste Euro-Office-editor voor de toetsen van
 * eurooffice-plugin/pakket/kit.js en kit-rtc.js: precies de stukken van de
 * Office JavaScript API (Api, ApiDocument, ApiParagraph, ApiRun …) en de
 * interne objecten (bladwijzerbeheerder, geschiedenis) die de kit gebruikt,
 * met het gedrag zoals in sdkjs/word/apiBuilder.js. Dit toetst de logica van
 * de kit, niet de editor zelf: in een echte Euro-Office is het nog niet
 * geprobeerd.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

type Pr = { Bold?: boolean; Italic?: boolean; Underline?: boolean; Strikeout?: boolean; VertAlign?: number; Color?: string };
const SUPER = 1;
const SUB = 2;
const BASIS = 0;

let teller = 0;
const nieuwId = () => String(++teller);

export class Merk {
  readonly id = nieuwId();
  Paragraph: Alinea | null = null;
  constructor(
    readonly start: boolean,
    readonly naam: string,
  ) {}
  GetBookmarkName() {
    return this.naam;
  }
  GetParagraph() {
    return this.Paragraph;
  }
}

export class Run {
  readonly id = nieuwId();
  pr: Pr = {};
  State = { ContentPos: 0 };
  constructor(
    public tekst = "",
    public object = false,
  ) {}
}
export class Link {
  constructor(
    public url: string,
    public runs: Run[],
  ) {}
}
type Inhoud = Run | Link | Merk;

export class Alinea {
  readonly id = nieuwId();
  inhoud: Inhoud[] = [];
  stijl = "Normal";
  lijst: { Lvl: number; label: string } | null = null;
  ouder: Houder | null = null;
  constructor(public editor: NepEditor) {}
  GetId() {
    return this.id;
  }
  GetOutlineLvl() {
    const m = /^Heading (\d)$/.exec(this.stijl);
    return m ? Number(m[1]) - 1 : undefined;
  }
  GetNumPr() {
    return this.lijst ? { Lvl: this.lijst.Lvl, IsValid: () => true } : null;
  }
  tekst(): string {
    let s = "";
    for (const x of this.inhoud) {
      if (x instanceof Run) s += x.tekst;
      else if (x instanceof Link) s += x.runs.map((r) => r.tekst).join("");
    }
    return s;
  }
  GetText(o?: { Numbering?: boolean }) {
    return (o?.Numbering !== false && this.lijst ? this.lijst.label + "\t" : "") + this.tekst();
  }
}

export class Sdt {
  readonly id = nieuwId();
  tag = "";
  alias = "";
  lock = "unlocked";
  inhoud: Alinea[] = [];
  ouder: Houder | null = null;
  constructor(public editor: NepEditor) {}
}

type Element = Alinea | Sdt;
interface Houder {
  inhoud: Element[];
}

// --- de openbare API ---------------------------------------------------------------
class ApiTextPr {
  constructor(
    private readonly run: Run | null,
    readonly TextPr: Pr,
  ) {}
  private zet(k: keyof Pr, w: unknown) {
    (this.TextPr as Record<string, unknown>)[k] = w;
    this.private_OnChange();
    return this;
  }
  private_OnChange() {
    if (this.run) this.run.pr = { ...this.TextPr };
  }
  GetBold() {
    return this.TextPr.Bold;
  }
  GetItalic() {
    return this.TextPr.Italic;
  }
  GetUnderline() {
    return this.TextPr.Underline;
  }
  GetStrikeout() {
    return this.TextPr.Strikeout;
  }
  GetVertAlign() {
    const v = this.TextPr.VertAlign;
    return v === SUPER ? "superscript" : v === SUB ? "subscript" : v === BASIS ? "baseline" : undefined;
  }
  SetBold(b?: boolean) {
    return this.zet("Bold", b);
  }
  SetItalic(b?: boolean) {
    return this.zet("Italic", b);
  }
  SetUnderline(b?: boolean) {
    return this.zet("Underline", b);
  }
  SetStrikeout(b?: boolean) {
    return this.zet("Strikeout", b);
  }
  SetVertAlign(s: string) {
    return this.zet("VertAlign", s === "superscript" ? SUPER : s === "subscript" ? SUB : BASIS);
  }
  ToJSON() {
    return { ...this.TextPr };
  }
}

class ApiRun {
  constructor(
    readonly Run: Run,
    private readonly ed: NepEditor,
  ) {}
  GetClassType() {
    return "run";
  }
  GetText() {
    return this.Run.tekst;
  }
  GetTextPr() {
    return new ApiTextPr(this.Run, { ...this.Run.pr });
  }
  SetTextPr(p: ApiTextPr) {
    const t = this.GetTextPr();
    Object.assign(t.TextPr, p.TextPr);
    t.private_OnChange();
    return t;
  }
  AddText(t: string) {
    this.Run.tekst += t;
  }
  SetBold(b?: boolean) {
    return this.GetTextPr().SetBold(b);
  }
  SetItalic(b?: boolean) {
    return this.GetTextPr().SetItalic(b);
  }
  SetUnderline(b?: boolean) {
    return this.GetTextPr().SetUnderline(b);
  }
  SetStrikeout(b?: boolean) {
    return this.GetTextPr().SetStrikeout(b);
  }
  SetVertAlign(s: string) {
    return this.GetTextPr().SetVertAlign(s);
  }
  Copy() {
    const r = new Run(this.Run.tekst, this.Run.object);
    r.pr = { ...this.Run.pr };
    return new ApiRun(r, this.ed);
  }
  /** Zoals ApiRun.AddHyperlink: de run (al in een alinea) wordt een link. */
  AddHyperlink(url: string) {
    const al = this.ed.alineaMet(this.Run);
    if (!al || !this.Run.tekst) return null;
    const i = al.inhoud.indexOf(this.Run);
    al.inhoud.splice(i, 1, new Link(url, [this.Run]));
    return {};
  }
  MoveCursorToPos(n: number) {
    this.ed.cursor = { run: this.Run, pos: n };
  }
}

class ApiHyperlink {
  constructor(
    readonly link: Link,
    private readonly ed: NepEditor,
  ) {}
  GetClassType() {
    return "hyperlink";
  }
  GetLinkedText() {
    return this.link.url;
  }
  GetDisplayedText() {
    return this.link.runs.map((r) => r.tekst).join("");
  }
  GetElementsCount() {
    return this.link.runs.length;
  }
  GetElement(i: number) {
    return new ApiRun(this.link.runs[i], this.ed);
  }
  SetDisplayedText(t: string) {
    this.link.runs = [Object.assign(new Run(t), { pr: { ...(this.link.runs[0]?.pr ?? {}) } })];
  }
  SetLink(u: string) {
    this.link.url = u;
  }
  GetRange() {
    return { Select: () => {} };
  }
}

class ApiStyle {
  constructor(readonly naam: string) {}
  GetName() {
    return this.naam;
  }
  GetType() {
    return "paragraph";
  }
  GetTextPr() {
    return new ApiTextPr(null, {});
  }
  GetParaPr() {
    return { ToJSON: () => ({ naam: this.naam }) };
  }
}

class ApiParagraph {
  constructor(
    readonly Paragraph: Alinea,
    private readonly ed: NepEditor,
  ) {}
  GetClassType() {
    return "paragraph";
  }
  GetText(o?: { Numbering?: boolean }) {
    return this.Paragraph.GetText(o) + "\r\n";
  }
  GetElementsCount() {
    return this.Paragraph.inhoud.length;
  }
  GetElement(i: number) {
    const x = this.Paragraph.inhoud[i];
    if (x instanceof Run) return new ApiRun(x, this.ed);
    if (x instanceof Link) return new ApiHyperlink(x, this.ed);
    return null; // bladwijzers biedt de API niet aan
  }
  RemoveAllElements() {
    this.Paragraph.inhoud = [];
    return true;
  }
  AddElement(el: ApiRun) {
    this.Paragraph.inhoud.push(el.Run);
    return true;
  }
  GetStyle() {
    return new ApiStyle(this.Paragraph.stijl);
  }
  SetStyle(s: ApiStyle) {
    this.Paragraph.stijl = s.naam;
  }
  /** Zoals in apiBuilder: een leeg bereik (lege alinea) geeft null. */
  GetRange() {
    if (!this.Paragraph.tekst()) return null;
    return { AddBookmark: (naam: string) => this.ed.legBladwijzer(this.Paragraph, naam) };
  }
  Select() {
    this.ed.selectie = this.Paragraph;
  }
  GetAllDrawingObjects() {
    return [];
  }
  InsertParagraph(p: ApiParagraph, waar: "before" | "after") {
    const h = this.Paragraph.ouder!;
    const i = h.inhoud.indexOf(this.Paragraph);
    h.inhoud.splice(waar === "before" ? i : i + 1, 0, p.Paragraph);
    p.Paragraph.ouder = h;
    return p;
  }
  Delete() {
    const h = this.Paragraph.ouder!;
    h.inhoud.splice(h.inhoud.indexOf(this.Paragraph), 1);
    return true;
  }
  /** Zoals apiBuilder: selecteert de alinea (de cursor verspringt) en zet er een besturingselement om. */
  InsertInContentControl(type: number) {
    this.Select();
    this.ed.cursor = null;
    const h = this.Paragraph.ouder!;
    const i = h.inhoud.indexOf(this.Paragraph);
    const s = new Sdt(this.ed);
    s.inhoud = [this.Paragraph];
    s.ouder = h;
    this.Paragraph.ouder = s as unknown as Houder;
    h.inhoud.splice(i, 1, s);
    return type === 1 ? new ApiBlockLvlSdt(s, this.ed) : this;
  }
}

class ApiBlockLvlSdt {
  constructor(
    readonly Sdt: Sdt & { GetParent?: () => unknown; GetIndex?: () => number },
    private readonly ed: NepEditor,
  ) {
    this.Sdt.GetParent = () => (this.Sdt.ouder === ed.lichaam ? ed.logisch : this.Sdt.ouder);
    this.Sdt.GetIndex = () => this.Sdt.ouder!.inhoud.indexOf(this.Sdt);
  }
  GetClassType() {
    return "blockLvlSdt";
  }
  GetContent() {
    return new ApiContent(this.Sdt, this.ed);
  }
  SetTag(t: string) {
    this.Sdt.tag = t;
  }
  GetTag() {
    return this.Sdt.tag;
  }
  SetAlias(t: string) {
    this.Sdt.alias = t;
  }
  SetAppearance() {}
  SetLock(l: string) {
    this.Sdt.lock = l;
  }
  GetLock() {
    return this.Sdt.lock;
  }
  Delete(houd: boolean) {
    if (this.Sdt.lock !== "unlocked") return false;
    const h = this.Sdt.ouder!;
    const i = h.inhoud.indexOf(this.Sdt);
    if (houd) {
      for (const a of this.Sdt.inhoud) a.ouder = h;
      h.inhoud.splice(i, 1, ...this.Sdt.inhoud);
    } else h.inhoud.splice(i, 1);
    return true;
  }
}

class ApiContent {
  constructor(
    protected readonly houder: Houder,
    protected readonly ed: NepEditor,
  ) {}
  GetElementsCount() {
    return this.houder.inhoud.length;
  }
  GetElement(i: number) {
    const x = this.houder.inhoud[i];
    if (x instanceof Alinea) return new ApiParagraph(x, this.ed);
    if (x instanceof Sdt) return new ApiBlockLvlSdt(x, this.ed);
    return null;
  }
}

class ApiDocument extends ApiContent {
  constructor(ed: NepEditor) {
    super(ed.lichaam, ed);
  }
  get Document() {
    return this.ed.logisch;
  }
  GetStyle(naam: string) {
    return this.ed.stijlen.includes(naam) ? new ApiStyle(naam) : null;
  }
  GetAllStyles() {
    return this.ed.stijlen.map((s) => new ApiStyle(s));
  }
  DeleteBookmark(naam: string) {
    this.ed.haalBladwijzerWeg(naam);
    return true;
  }
  AddElement(i: number, p: ApiParagraph) {
    this.houder.inhoud.splice(i, 0, p.Paragraph);
    p.Paragraph.ouder = this.houder;
  }
  Push(p: ApiParagraph) {
    this.AddElement(this.houder.inhoud.length, p);
  }
  private sdts(): Sdt[] {
    return this.houder.inhoud.filter((x): x is Sdt => x instanceof Sdt);
  }
  GetAllContentControls() {
    return this.sdts().map((s) => new ApiBlockLvlSdt(s, this.ed));
  }
  GetContentControlsByTag(tag: string) {
    return this.sdts()
      .filter((s) => s.tag === tag)
      .map((s) => new ApiBlockLvlSdt(s, this.ed));
  }
  GetCurrentParagraph() {
    const c = this.ed.cursor;
    const al = c ? this.ed.alineaMet(c.run) : null;
    return al ? new ApiParagraph(al, this.ed) : null;
  }
  GetCurrentRun() {
    const c = this.ed.cursor;
    if (!c) return null;
    c.run.State.ContentPos = c.pos;
    return new ApiRun(c.run, this.ed);
  }
  GetRangeBySelect() {
    return this.ed.selectie ? { GetText: () => this.ed.selectie!.tekst() } : null;
  }
  GetCustomProperties() {
    const e = this.ed.eigen;
    return {
      Add: (n: string, w: string) => (e.set(n, w), true),
      Get: (n: string) => e.get(n) ?? null,
      CustomProperties: { getAllProperties: () => [...e].map(([n, w]) => ({ asc_getName: () => n, asc_getValue: () => w })) },
    };
  }
  GetCore() {
    const k = this.ed.kern;
    return { GetTitle: () => k.titel ?? "", SetTitle: (t: string) => (k.titel = t), GetSubject: () => k.onderwerp ?? "", SetSubject: (t: string) => (k.onderwerp = t) };
  }
}

/** De editor: hoofdtekst, bladwijzers (als merken in de alinea's), selectie en geschiedenis. */
export class NepEditor {
  lichaam: Houder = { inhoud: [] };
  stijlen = ["Normal", "Title", "Heading 1", "Heading 2", "Heading 3", "List Bullet", "Quote"];
  cursor: { run: Run; pos: number } | null = null;
  selectie: Alinea | null = null;
  eigen = new Map<string, string>();
  kern: Record<string, string> = {};
  geschiedenis = { Index: 0, Points: [] as unknown[] };
  readonly logisch: Record<string, unknown>;

  constructor() {
    const ed = this;
    this.logisch = {
      History: this.geschiedenis,
      SaveDocumentState: () => ({ cursor: ed.cursor, selectie: ed.selectie }),
      LoadDocumentState: (s: { cursor: NepEditor["cursor"]; selectie: Alinea | null }) => {
        ed.cursor = s.cursor;
        ed.selectie = s.selectie;
      },
      UpdateSelection: () => {},
      RemoveSelection: () => {
        ed.selectie = null;
      },
      GetBookmarksManager: () => {
        const paren = ed.bladwijzers();
        return {
          Bookmarks: paren,
          GetCount: () => paren.length,
          GetName: (i: number) => paren[i][0].naam,
          AddBookmark: (naam: string) => ed.selectie && ed.legBladwijzer(ed.selectie, naam),
        };
      },
    };
  }

  alineas(): Alinea[] {
    const uit: Alinea[] = [];
    for (const x of this.lichaam.inhoud) {
      if (x instanceof Alinea) uit.push(x);
      else uit.push(...x.inhoud);
    }
    return uit;
  }
  alineaMet(run: Run): Alinea | null {
    for (const a of this.alineas()) {
      for (const x of a.inhoud) if (x === run || (x instanceof Link && x.runs.includes(run))) return a;
    }
    return null;
  }
  bladwijzers(): [Merk, Merk][] {
    const open = new Map<string, Merk>();
    const uit: [Merk, Merk][] = [];
    for (const a of this.alineas()) {
      for (const x of a.inhoud) {
        if (!(x instanceof Merk)) continue;
        x.Paragraph = a;
        if (x.start) open.set(x.naam, x);
        else if (open.has(x.naam)) uit.push([open.get(x.naam)!, x]);
      }
    }
    return uit;
  }
  legBladwijzer(a: Alinea, naam: string) {
    this.haalBladwijzerWeg(naam);
    a.inhoud.unshift(new Merk(true, naam));
    a.inhoud.push(new Merk(false, naam));
    return true;
  }
  haalBladwijzerWeg(naam: string) {
    for (const a of this.alineas()) a.inhoud = a.inhoud.filter((x) => !(x instanceof Merk && x.naam === naam));
  }

  /** Een alinea uit stukken: [tekst, Pr] of [tekst, Pr, link]. */
  alinea(stukken: [string, Pr?, string?][], stijl = "Normal"): Alinea {
    const a = new Alinea(this);
    a.stijl = stijl;
    for (const [t, pr, link] of stukken) {
      const r = new Run(t);
      r.pr = { ...(pr ?? {}) };
      a.inhoud.push(link ? new Link(link, [r]) : r);
    }
    a.ouder = this.lichaam;
    this.lichaam.inhoud.push(a);
    return a;
  }

  /** Api, zoals de editor die aan de kit geeft. */
  api() {
    const ed = this;
    return {
      GetDocument: () => new ApiDocument(ed),
      CreateRun: () => new ApiRun(new Run(), ed),
      CreateParagraph: () => new ApiParagraph(new Alinea(ed), ed),
    };
  }
}

/** De kit-functies uit het pakket, met deze editor als `Api`; antwoord als via JSON (zoals brug.js). */
export function laadKit(ed: NepEditor) {
  const map = join(import.meta.dirname, "..", "eurooffice-plugin", "pakket");
  const bron = readFileSync(join(map, "kit.js"), "utf8") + "\n" + readFileSync(join(map, "kit-rtc.js"), "utf8");
  const maak = new Function("Api", "AscCommon", `${bron}\nreturn { oaKit, oaRtc };`) as (
    api: unknown,
    asc: unknown,
  ) => { oaKit: (o: string, a?: unknown) => unknown; oaRtc: (o: string, a?: unknown) => unknown };
  const { oaKit, oaRtc } = maak(ed.api(), {});
  const viaJson = (f: (o: string, a?: unknown) => unknown) => (o: string, a?: unknown) => {
    const r = JSON.parse(JSON.stringify(f(o, a === undefined ? null : JSON.parse(JSON.stringify(a))))) as { ok: boolean; waarde?: unknown; melding?: string };
    if (!r.ok) throw new Error(r.melding);
    return r.waarde;
  };
  return { kit: viaJson(oaKit), rtc: viaJson(oaRtc) };
}
