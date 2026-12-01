/**
 * De tekentjes achter de naam, zoals in Nemo (verkenner-linux/oa_verkenner/
 * tekentjes.py), met dezelfde pictogrammen. Uit de metadata oa-kenmerken van
 * het bestand; niets bij een vernietigd stuk.
 */
import type { INode } from "@nextcloud/files";
import vertrouwelijk from "../../verkenner-linux/iconen/oa-teken-vertrouwelijk.svg?raw";
import voorstellen from "../../verkenner-linux/iconen/oa-teken-voorstellen.svg?raw";
import legalHold from "../../verkenner-linux/iconen/oa-teken-legalhold.svg?raw";
import bewaartermijn from "../../verkenner-linux/iconen/oa-teken-bewaartermijn.svg?raw";
import vergrendeld from "../../verkenner-linux/iconen/oa-teken-vergrendeld.svg?raw";
import persoonlijk from "../../verkenner-linux/iconen/oa-teken-persoonlijk.svg?raw";
import onvolledig from "../../verkenner-linux/iconen/oa-teken-onvolledig.svg?raw";

/** In Nemo zegt de kolom Status dit; Bestanden kent geen extra kolommen, dus hier een tekentje (in de stijl van de andere). */
const inPlatform =
  '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><rect x="0.5" y="0.5" width="15" height="15" rx="3.5" fill="#dff6dd"/><path d="M4.3 8.2l2.4 2.4 5-5" fill="none" stroke="#107c10" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export const TEKENS: Record<string, string> = { inPlatform, vertrouwelijk, voorstellen, legalHold, bewaartermijn, vergrendeld, persoonlijk, onvolledig };

const UITLEG: [string, string][] = [
  ["vertrouwelijk", "Vertrouwelijk"],
  ["voorstellen", "Een wijzigingsvoorstel wacht op beoordeling"],
  ["legalHold", "Legal hold: niet vernietigen, ook niet na de bewaartermijn"],
  ["bewaartermijn", "Onder bewaartermijn: de opslag houdt het vast"],
  ["vergrendeld", "Vergrendeld door de status"],
  ["persoonlijk", "Persoonlijk"],
  ["onvolledig", "Nog metadateren"],
];

export function kenmerkenVan(node: INode | undefined): Record<string, unknown> {
  const w = node?.attributes?.["metadata-oa-kenmerken"];
  if (typeof w !== "string" || !w) return {};
  try {
    return JSON.parse(w) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export function tekensVan(node: INode | undefined): { kenmerk: string; uitleg: string }[] {
  const k = kenmerkenVan(node);
  if (!k.identificatie || k.vernietigd) return [];
  const stand = ["In het platform", k.aggregatie ? String(k.aggregatie) : k.objecttype ? String(k.objecttype) : "", k.versie ? `versie ${k.versie}` : "", k.status ? String(k.status) : "", k.classificatie ? `klasse ${String(k.classificatie).split(" ")[0]}` : ""]
    .filter(Boolean)
    .join(" · ");
  return [{ kenmerk: "inPlatform", uitleg: stand }, ...UITLEG.filter(([n]) => k[n]).map(([n, u]) => ({ kenmerk: n, uitleg: n === "vergrendeld" && k.status ? `${u} (${k.status})` : u }))];
}
