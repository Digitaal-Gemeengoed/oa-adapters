/**
 * Samen bewerken (RTC 0.1): wat een editor moet kunnen om mee te doen.
 * Zie claude/OA-ontwerp-samen-bewerken.md, "De adapter".
 *
 * Een blok is één alinea met een eigen anker (verborgen bladwijzer
 * `_oa_<id>`). Tabellen en afbeeldingen doen in 0.1 niet mee: ze komen niet
 * in het model en blijven alleen-lezen voor de anderen.
 */
import type { Bewerking, Stuk } from "./opmaak.js";

export type Bloksoort = "alinea" | "kop" | "lijst";

export interface RtcBlok {
  /** Het anker; null voor een nieuwe alinea die nog geen anker heeft. */
  id: string | null;
  soort: Bloksoort;
  /** 1–6 bij een kop, 1–9 bij een lijst, anders 0. */
  niveau: number;
  /**
   * De alineastijl, in de gedeelde naam: "kop2", "standaard", "citaat" …, of
   * "eigen:<naam>" voor een stijl uit het sjabloon. De adapter vertaalt van en
   * naar de namen van zijn editor (zie stijlen.ts).
   */
  stijl: string;
  tekst: string;
  /** De tekst met directe opmaak; zonder: de hele tekst zonder opmaak. */
  stukken?: Stuk[];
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
  /**
   * Snel, voor elke tik: de teller, het aantal alinea's en de cursor in één
   * vraag. Met leesBlok leest de binding dan alleen het blok van de cursor
   * zolang de structuur gelijk blijft.
   */
  snelleStand?(): Promise<{ n: number; aantal: number; cursor: Cursor | null }>;
  /** Eén blok; null als het anker weg is of niet meer een eigen alinea begint. */
  leesBlok?(id: string): Promise<RtcBlok | null>;
  /**
   * De editor meldt zelf dat er iets gebeurde (typen, cursor): dan tikt de
   * sessie meteen in plaats van te wachten. Geeft een functie die het stopt.
   */
  opWijziging?(cb: () => void): () => void;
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
  /**
   * Bewerkingen binnen het anker toepassen (tekst en opmaak), in plaats van de
   * hele alinea te vervangen: wat het model niet kent, blijft zo staan. `blok`
   * is de nieuwe stand, voor de stijl en als terugval.
   */
  pasToe?(id: string, bewerkingen: Bewerking[], blok: VastBlok): Promise<void>;
  /** De cursor naar dit blok, op deze plek in de tekst (Ga naar, in de module Samenwerken). */
  gaNaar?(id: string, kolom?: number): Promise<void>;
  /**
   * Een afdruk van de opmaakprofielen (de definities van de stijlen): verandert
   * als iemand een profiel wijzigt. Alleen binnen dezelfde editor vergelijkbaar.
   */
  stijlAfdruk?(): Promise<string>;
  /** De opmaakprofielen uit dit bestand (een vastgelegde versie) overnemen; de tekst blijft. */
  neemStijlenOver?(bestand: { inhoud: string; formaat: string }): Promise<void>;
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
