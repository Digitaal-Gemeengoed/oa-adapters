/// <reference types="office-js" />
/**
 * Spikepagina W1 voor Word: draait S1 t/m S4 (en S6) op het geopende document
 * en toont per stap de uitkomst en de tijd. Daarna kan de gebruiker typen om
 * de gebeurtenissen per alinea te zien (bron Local/Remote).
 *
 * Gebruik een kopie van een echt document: de spike legt ankers en vervangt
 * tijdelijk de tekst van één alinea (en zet die daarna terug).
 */
import * as rtc from "./rtc-word";

const uitvoer = document.getElementById("uitvoer") as HTMLTableSectionElement;
const log = document.getElementById("log") as HTMLPreElement;

type Uitkomst = "goed" | "fout" | "info";

function regel(stap: string, uitkomst: Uitkomst, tekst: string, ms?: number) {
  const tr = document.createElement("tr");
  tr.className = uitkomst;
  for (const t of [stap, uitkomst, tekst, ms === undefined ? "" : `${ms.toFixed(0)} ms`]) {
    const td = document.createElement("td");
    td.textContent = t;
    tr.appendChild(td);
  }
  uitvoer.appendChild(tr);
}

async function meet<T>(f: () => Promise<T>): Promise<[T, number]> {
  const t0 = performance.now();
  const w = await f();
  return [w, performance.now() - t0];
}

const tekstblokken = (b: rtc.Blok[]) => b.filter((x) => x.soort !== "eenheid");

async function proef() {
  uitvoer.replaceChildren();

  // S6: API-ondersteuning
  for (const [naam, ja] of Object.entries(rtc.ondersteuning())) regel("S6", ja ? "goed" : "fout", naam);

  // S1: ankers
  const [eerst, ms1] = await meet(() => rtc.ankersLeggen(true));
  const tb = tekstblokken(eerst);
  const uniek = new Set(tb.map((b) => b.id)).size === tb.length && tb.every((b) => b.id);
  regel("S1", uniek ? "goed" : "fout", `${tb.length} alinea's met een uniek anker`, ms1);
  const tweede = tekstblokken(await rtc.ankersLeggen(true));
  const stabiel = JSON.stringify(tweede.map((b) => b.id)) === JSON.stringify(tb.map((b) => b.id));
  regel("S1", stabiel ? "goed" : "fout", "Opnieuw leggen maakt geen nieuwe ankers");

  const kandidaten = tb.filter((b) => b.soort === "alinea" && b.tekst.trim().length > 5);
  if (kandidaten.length < 2) {
    regel("S2", "info", "Te weinig alinea's met tekst; gebruik een langer document.");
    return;
  }

  // S3 (voorbereiding): waar staat de cursor nu?
  const cursorVoor = await rtc.cursor();
  const eigen = kandidaten.find((b) => b.id === cursorVoor?.id) ?? null;
  const doel = kandidaten.find((b) => b.id !== eigen?.id)!;

  // S2: blok vervangen
  const nieuw = { ...doel, tekst: doel.tekst + " [gewijzigd door een collega]" };
  const [r2, ms2] = await meet(() => rtc.schrijfBlok(nieuw));
  const na2 = tekstblokken(await rtc.ankersLeggen(false));
  const alleenDoel = na2.every((b, i) => (b.id === doel.id ? b.tekst === nieuw.tekst : b.tekst === tb[i]?.tekst));
  const zelfdeAnkers = JSON.stringify(na2.map((b) => b.id)) === JSON.stringify(tb.map((b) => b.id));
  regel("S2", alleenDoel && zelfdeAnkers ? "goed" : "fout", `Alleen het doelblok gewijzigd; anker hersteld: ${r2.hersteld}`, ms2);

  // S3: cursor na vervangen van een ander blok
  if (eigen) {
    const cursorNa = await rtc.cursor();
    regel("S3", cursorNa?.id === eigen.id ? "goed" : "fout", `Cursor bleef in de eigen alinea (${eigen.tekst.slice(0, 30)}…)`);
  } else {
    regel("S3", "info", "Zet de cursor in een alinea met tekst en draai opnieuw om S3 te toetsen.");
  }
  await rtc.schrijfBlok(doel); // terugzetten

  // S4: grendel
  const [, ms4] = await meet(() => rtc.vergrendel(doel.id!, "Spike"));
  regel("S4", (await rtc.grendels()).includes(doel.id!) ? "goed" : "fout", "Grendel gezet", ms4);
  let geweigerd = false;
  try {
    await rtc.schrijfBlok({ ...doel, tekst: "Mag niet lukken." });
  } catch {
    geweigerd = true;
  }
  const tijdens = tekstblokken(await rtc.ankersLeggen(false)).find((b) => b.id === doel.id);
  regel("S4", geweigerd || tijdens?.tekst === doel.tekst ? "goed" : "fout", `Schrijven in vergrendeld blok via de API geweigerd: ${geweigerd}`);
  regel("S4", "info", "Probeer nu zelf in de omkaderde alinea te typen; dat hoort niet te lukken. Klik daarna op Ontgrendel.");
  (document.getElementById("ontgrendel") as HTMLButtonElement).onclick = async () => {
    const was = await rtc.ontgrendel(doel.id!);
    const na4 = tekstblokken(await rtc.ankersLeggen(false));
    const ok = was && (await rtc.grendels()).length === 0 && na4.find((b) => b.id === doel.id)?.tekst === doel.tekst;
    regel("S4", ok ? "goed" : "fout", "Grendel opgeheven, tekst en anker intact");
  };

  // Vingerafdrukken, om te vergelijken met dezelfde file in Collabora
  log.textContent += "Vingerafdrukken:\n" + tekstblokken(await rtc.ankersLeggen(false)).map((b) => `${b.id} ${rtc.vingerafdruk(b)}`).join("\n") + "\n";
}

let stop: (() => Promise<void>) | null = null;
async function volg() {
  const knop = document.getElementById("volg") as HTMLButtonElement;
  if (stop) {
    await stop();
    stop = null;
    knop.textContent = "Volg wijzigingen";
    return;
  }
  if (!Office.context.requirements.isSetSupported("WordApi", "1.6")) {
    log.textContent += "WordApi 1.6 ontbreekt: geen gebeurtenissen per alinea.\n";
    return;
  }
  stop = await rtc.volgWijzigingen((soort, bron, n) => {
    log.textContent += `${new Date().toLocaleTimeString()}  ${soort} (${bron}), ${n} alinea('s)\n`;
  });
  knop.textContent = "Stop met volgen";
}

Office.onReady(() => {
  (document.getElementById("proef") as HTMLButtonElement).onclick = () => proef().catch((e) => regel("—", "fout", String(e)));
  (document.getElementById("volg") as HTMLButtonElement).onclick = () => volg().catch((e) => regel("—", "fout", String(e)));
});
