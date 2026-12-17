/**
 * Samen bewerken (RTC 0.1): wat een editor moet kunnen om mee te doen.
 * Zie claude/OA-ontwerp-samen-bewerken.md, "De adapter".
 *
 * Een blok is één alinea met een eigen anker (verborgen bladwijzer
 * `_oa_<id>`). Tabellen en afbeeldingen doen in 0.1 niet mee: ze komen niet
 * in het model en blijven alleen-lezen voor de anderen.
 */
export type Bloksoort = "alinea" | "kop" | "lijst";

export interface RtcBlok {
  /** Het anker; null voor een nieuwe alinea die nog geen anker heeft. */
  id: string | null;
  soort: Bloksoort;
  /** 1–6 bij een kop, 1–9 bij een lijst, anders 0. */
  niveau: number;
  /** Naam van de alineastijl in deze editor (verschilt per editor en taal). */
  stijl: string;
  tekst: string;
}

export type VastBlok = RtcBlok & { id: string };

export interface Cursor {
  id: string | null;
  kolom: number;
}

export interface SamenwerkAdapter {
  /** Voor de aanwezigheid: "libreoffice", "collabora", "word-desktop" … */
  readonly editor: string;
  /** Legt ontbrekende ankers en geeft alle alinea's in documentvolgorde. */
  ankersLeggen(): Promise<RtcBlok[]>;
  /** Alle alinea's in documentvolgorde, zonder ankers te leggen. */
  blokken(): Promise<RtcBlok[]>;
  /**
   * Een teller die verandert als het document verandert, zodat de binding
   * niet bij elke tik het hele document hoeft te lezen. -1: niet bekend
   * (dan leest de binding elke tik).
   */
  stand(): Promise<number>;
  /** Vervangt tekst en stijl binnen het anker; laat de cursor staan als die elders is. */
  schrijfBlok(b: VastBlok): Promise<void>;
  /** Voegt een alinea in na het anker `na` (null: aan het begin), met dit anker. */
  voegIn(na: string | null, b: VastBlok): Promise<void>;
  verwijder(id: string): Promise<void>;
  cursor(): Promise<Cursor | null>;
  vergrendel(id: string, door: string): Promise<void>;
  ontgrendel(id: string): Promise<void>;
  /** De ankers met een grendel van de assistent (ook van een vorige sessie). */
  grendels(): Promise<string[]>;
  /** De cursor naar het begin van dit blok (Ga naar, in de module Samenwerken). */
  gaNaar?(id: string): Promise<void>;
}

/** Vingerafdruk zoals in kit-rtc.js en oa_rtc.py: op soort en niveau, niet op de stijlnaam. */
export function vingerafdruk(b: Pick<RtcBlok, "soort" | "niveau" | "tekst">): string {
  const s = `${b.soort}:${b.niveau}\u0001${b.tekst.replace(/\s+/g, " ").trim()}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}
