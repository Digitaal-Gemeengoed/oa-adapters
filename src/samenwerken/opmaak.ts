/**
 * Opmaak in de tekst (RTC, stap 1): een alinea als stukken tekst met
 * kenmerken, en de bewerkingen die de ene stand in de andere omzetten.
 *
 * Een kenmerk staat alleen voor *directe* opmaak: wat de alineastijl al
 * geeft (een kop is vet), telt niet mee. Zo kan een editor die stijl anders
 * definieert, de tekst toch correct tonen.
 */
export interface Kenmerken {
  /** vet */
  b?: true;
  /** cursief */
  i?: true;
  /** onderstreept */
  u?: true;
  /** doorgehaald */
  s?: true;
  /** superscript of subscript */
  sup?: true;
  sub?: true;
  /** link */
  link?: string;
}

export const KENMERKEN = ["b", "i", "u", "s", "sup", "sub", "link"] as const;
export type Kenmerk = (typeof KENMERKEN)[number];

export interface Stuk {
  t: string;
  a?: Kenmerken;
}

/**
 * Een bewerking op één alinea, in volgorde toe te passen; plekken tellen in de
 * tekst zoals die op dat moment is.
 * - weg: n tekens weg vanaf pos
 * - erbij: tekst invoegen op pos, met deze kenmerken
 * - opmaak: n tekens vanaf pos krijgen precies deze kenmerken (andere eraf)
 */
export type Bewerking =
  | { soort: "weg"; pos: number; n: number }
  | { soort: "erbij"; pos: number; tekst: string; a: Kenmerken }
  | { soort: "opmaak"; pos: number; n: number; a: Kenmerken };

export function schoon(a: Kenmerken | undefined | null): Kenmerken {
  const uit: Kenmerken = {};
  if (!a) return uit;
  for (const k of KENMERKEN) {
    const w = (a as Record<string, unknown>)[k];
    if (k === "link") {
      if (typeof w === "string" && w) uit.link = w;
    } else if (w) (uit as Record<string, true>)[k] = true;
  }
  return uit;
}

export function gelijkeKenmerken(a?: Kenmerken, b?: Kenmerken): boolean {
  const x = schoon(a);
  const y = schoon(b);
  return KENMERKEN.every((k) => x[k] === y[k]);
}

/** Aaneengesloten stukken met dezelfde kenmerken samenvoegen; lege weg. */
export function normaliseer(stukken: Stuk[]): Stuk[] {
  const uit: Stuk[] = [];
  for (const s of stukken) {
    if (!s.t) continue;
    const a = schoon(s.a);
    const vorige = uit[uit.length - 1];
    if (vorige && gelijkeKenmerken(vorige.a, a)) vorige.t += s.t;
    else uit.push(Object.keys(a).length ? { t: s.t, a } : { t: s.t });
  }
  return uit;
}

export const tekstVan = (stukken: Stuk[]) => stukken.map((s) => s.t).join("");

/** De kenmerken per teken (UTF-16-eenheden, zoals de plekken in de editors). */
function perTeken(stukken: Stuk[]): Kenmerken[] {
  const uit: Kenmerken[] = [];
  for (const s of stukken) {
    const a = schoon(s.a);
    for (let i = 0; i < s.t.length; i++) uit.push(a);
  }
  return uit;
}

/**
 * Van de oude naar de nieuwe stand: eerst het kleinste aaneengesloten
 * tekstverschil (weg, erbij), daarna de opmaak van wat bleef staan.
 */
export function bewerkingen(oud: Stuk[], nieuw: Stuk[]): Bewerking[] {
  const a = tekstVan(oud);
  const b = tekstVan(nieuw);
  let begin = 0;
  const max = Math.min(a.length, b.length);
  while (begin < max && a.charCodeAt(begin) === b.charCodeAt(begin)) begin++;
  let eind = 0;
  while (eind < max - begin && a.charCodeAt(a.length - 1 - eind) === b.charCodeAt(b.length - 1 - eind)) eind++;
  const weg = a.length - begin - eind;
  const erbij = b.length - begin - eind;

  const uit: Bewerking[] = [];
  if (weg) uit.push({ soort: "weg", pos: begin, n: weg });
  // Invoegen per stuk met eigen kenmerken.
  const kb = perTeken(nieuw);
  let i = begin;
  while (i < begin + erbij) {
    let j = i + 1;
    while (j < begin + erbij && gelijkeKenmerken(kb[j], kb[i])) j++;
    uit.push({ soort: "erbij", pos: i, tekst: b.slice(i, j), a: kb[i]! });
    i = j;
  }
  // Opmaak van wat bleef: het begin en het einde, in de nieuwe telling.
  const ka = perTeken(oud);
  const blijft: [number, number][] = [
    [0, begin],
    [begin + erbij, b.length],
  ];
  for (const [van, tot] of blijft) {
    let p = van;
    while (p < tot) {
      const oudIndex = p < begin ? p : p - erbij + weg;
      if (gelijkeKenmerken(ka[oudIndex], kb[p])) {
        p++;
        continue;
      }
      let q = p + 1;
      while (q < tot && !gelijkeKenmerken(ka[q < begin ? q : q - erbij + weg], kb[q]) && gelijkeKenmerken(kb[q], kb[p])) q++;
      uit.push({ soort: "opmaak", pos: p, n: q - p, a: kb[p]! });
      p = q;
    }
  }
  return uit;
}

/** De bewerkingen toepassen op stukken (voor de editor in het geheugen en de toetsen). */
export function pasToe(stukken: Stuk[], bw: Bewerking[]): Stuk[] {
  let tekens = perTeken(stukken).map((a, i) => ({ c: tekstVan(stukken)[i]!, a }));
  for (const x of bw) {
    if (x.soort === "weg") tekens.splice(x.pos, x.n);
    else if (x.soort === "erbij") tekens.splice(x.pos, 0, ...[...x.tekst].flatMap((c) => c.split("")).map((c) => ({ c, a: schoon(x.a) })));
    else for (let k = x.pos; k < x.pos + x.n && k < tekens.length; k++) tekens[k] = { c: tekens[k]!.c, a: schoon(x.a) };
  }
  tekens = tekens.filter(Boolean);
  return normaliseer(tekens.map((x) => ({ t: x.c, a: x.a })));
}

/** Een Y.Text-delta naar stukken (attributen met null tellen niet). */
export function uitDelta(delta: { insert?: unknown; attributes?: Record<string, unknown> }[]): Stuk[] {
  return normaliseer(delta.filter((d) => typeof d.insert === "string").map((d) => ({ t: d.insert as string, a: schoon(d.attributes as Kenmerken) })));
}

/** Kenmerken voor Y.Text.format: wat er niet is, expliciet weg (null). */
export function voorYjs(a: Kenmerken): Record<string, unknown> {
  const s = schoon(a);
  const uit: Record<string, unknown> = {};
  for (const k of KENMERKEN) uit[k] = s[k] ?? null;
  return uit;
}

/** Alleen de aanwezige kenmerken (voor Y.Text.insert). */
export function aanwezig(a: Kenmerken): Record<string, unknown> {
  return { ...schoon(a) };
}
