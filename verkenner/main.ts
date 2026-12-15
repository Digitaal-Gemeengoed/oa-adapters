import { isModule, plaatsPaneel, type ModuleId } from "@digitaalgemeengoed/oa-paneel";
import "@digitaalgemeengoed/oa-paneel/style.css";
import { aggregatieVan, LEES, rollenVan, type Objecttype } from "@digitaalgemeengoed/oa-contract";
import { registreer, Verbinding } from "@digitaalgemeengoed/oa-kern";
import { statusbalk, toonProbleem, zorgVoorInlog } from "../src/host/statusbalk";
import { BestandAdapter, Brug, kenmerkenVan, leesObject, wachtOpKanaal, zetLokaleBrug, type BestandInfo, type BrugStatus, type KeuzeOndertekening, type Ondertekening } from "../src/verkenner/bestandsadapter";
import { BrugSamenwerk } from "../src/samenwerk/brug";
import { BerichtBron, bewaardeSessie, gebruikSessie, inloggenInVenster, vergeetSessie } from "../src/samenwerk/bericht";
import { pdfTekst } from "../src/samenwerk/pdf";
import "./verkenner.css";

/**
 * Het assistentvenster naast de verkenner (oa-verkenner, Nemo op Linux).
 * De verkenner geeft de gekozen bestanden; bovenaan staat het gekozen stuk,
 * de lijst staat in de module Objecten, en voor het gekozen bestand het gewone paneel met de modules die zonder open document
 * zin hebben: Overzicht (vastleggen), Metadateren, Classificeren en Help.
 *
 * #brug=kanaal&sleutel=<sleutel>&module=<module>: de sleutel bewaren we alleen
 * in dit tabblad (sessionStorage), zodat inloggen of herladen hem niet
 * kwijtraakt.
 */
const OPSLAG = "oa-verkenner-brug";
const MODULES: ModuleId[] = ["ovz", "meta", "clas", "flow", "zoek", "help"];
/** Meer dan één bestand of een map: de lijst in een eigen module, Objecten (in de editors staat daar Onderdelen). */
const MET_OBJECTEN: ModuleId[] = ["ovz", "obj", "meta", "clas", "flow", "zoek", "help"];
const meld = statusbalk(document.getElementById("status")!, "");

type Sleutel = { sleutel: string; module?: ModuleId; ouder?: string };

function leesSleutel(): Sleutel | null {
  const h = new URLSearchParams(location.hash.slice(1));
  // In een samenwerkomgeving (Nextcloud): #brug=bericht&ouder=<adres van de omgeving>.
  const ouder = h.get("brug") === "bericht" && window.parent !== window ? h.get("ouder") : null;
  if (ouder && !/^https?:\/\/[^/]+$/.test(ouder)) return null;
  if (h.get("brug") && (h.get("sleutel") || ouder)) {
    const m = h.get("module");
    const s: Sleutel = { sleutel: h.get("sleutel") ?? "bericht", module: isModule(m) ? m : undefined, ...(ouder ? { ouder } : {}) };
    try {
      sessionStorage.setItem(OPSLAG, JSON.stringify(s));
    } catch {
      /* alleen voor nu */
    }
    history.replaceState(null, "", location.pathname);
    return s;
  }
  try {
    const w = sessionStorage.getItem(OPSLAG);
    return w ? JSON.parse(w) : null;
  } catch {
    return null;
  }
}

let brug: Brug;
let stand: BrugStatus;
let gekozen = "";
let module: ModuleId | undefined;
/** De module die nu open is: bij een nieuwe selectie blijft die open (ook Objecten). */
let laatst: ModuleId = "ovz";
let objectenPlek: HTMLElement | null = null;
let metObjecten = false;
let zetTeller: ((n?: number) => void) | null = null;
let weg: (() => void) | null = null;
let ververs: ReturnType<typeof setInterval> | undefined;

async function start() {
  const s = leesSleutel();
  if (!s || (!s.ouder && !(await wachtOpKanaal()))) {
    document.querySelector("#paneel .oa-laden-vast")?.remove();
    document.getElementById("uitleg")!.hidden = false;
    return;
  }
  // Meteen luisteren: een nieuwe selectie tijdens het inloggen of laden mag niet verloren gaan.
  window.addEventListener("oa-verkenner-selectie", (e) => {
    const m = (e as CustomEvent<{ module?: string }>).detail?.module;
    const nieuweModule = isModule(m) ? m : undefined;
    if (nieuweModule) {
      // Een keuze uit het menu (Metadateren, Classificeren): opnieuw beginnen bij die module.
      module = nieuweModule;
      gekozen = "";
    }
    if (brug) void laadVolgend(Boolean(nieuweModule));
  });
  module = s.module;
  if (s.ouder) {
    // In een iframe van Nextcloud (of SharePoint): de bestanden via berichten aan de omgeving.
    const sw = new BrugSamenwerk(
      new BerichtBron(window.parent, s.ouder, (m) => window.dispatchEvent(new CustomEvent("oa-verkenner-selectie", { detail: { module: m } }))),
      pdfTekst,
    );
    zetLokaleBrug((_sleutel, methode, pad, lichaam) => sw.vraag(methode, pad, lichaam) as Promise<{ status: number; lichaam: { melding?: string } }>);
    window.addEventListener("pagehide", () => void sw.spoel());
    ingebedInOmgeving = true;
    if (!(await inloggenInIframe())) return;
  } else if (!(await zorgVoorInlog())) return;
  brug = new Brug(s.sleutel);
  await laadVolgend(true);
}

let ingebedInOmgeving = false;

/**
 * In een iframe: met het cookie als dat kan (zelfde site), anders met een
 * sessiesleutel uit een inlogvenster. Dat venster mag de browser alleen na een
 * klik openen, dus eerst een knop.
 */
async function inloggenInIframe(): Promise<boolean> {
  if (bewaardeSessie()) gebruikSessie(bewaardeSessie()!);
  const plek = document.getElementById("paneel")!;
  for (;;) {
    let r: Response;
    try {
      r = await fetch("/api/lees/wie-ben-ik", { credentials: "same-origin" });
    } catch {
      document.querySelector("#paneel .oa-laden-vast")?.remove();
      toonProbleem(plek, "De server van de assistent is nu niet bereikbaar. Probeer het over een minuut opnieuw.");
      return false;
    }
    if (r.ok) return true;
    if (r.status !== 401) {
      document.querySelector("#paneel .oa-laden-vast")?.remove();
      toonProbleem(plek, `De server van de assistent gaf een fout (${r.status}). Probeer het zo opnieuw.`);
      return false;
    }
    vergeetSessie();
    const sessie = await vraagInloggen(plek);
    if (!sessie) continue;
    gebruikSessie(sessie);
  }
}

function vraagInloggen(plek: HTMLElement): Promise<string | null> {
  document.querySelector("#paneel .oa-laden-vast")?.remove();
  return new Promise((klaar) => {
    const knop = el("button", { type: "button", className: "vol" }, "Inloggen");
    const tekst = el("p", {}, "Log in bij de Office Assistent. Dat gaat in een eigen venster; daarna kom je hier terug.");
    const vak = el("div", { className: "vk-inloggen" }, el("h1", {}, "Office Assistent"), tekst, knop);
    plek.replaceChildren(vak);
    knop.onclick = async () => {
      knop.disabled = true;
      const s = await inloggenInVenster();
      knop.disabled = false;
      if (s) {
        vak.remove();
        klaar(s);
      } else tekst.textContent = "Het inloggen is niet afgemaakt, of de browser hield het venster tegen. Sta pop-upvensters toe voor deze site en probeer het opnieuw.";
    };
  });
}

/** Eén laadbeurt tegelijk; komt er intussen een nieuwe selectie, dan daarna nog één. */
let bezig = false;
let nogmaals: boolean | null = null;
async function laadVolgend(opnieuw: boolean) {
  if (bezig) {
    nogmaals = (nogmaals ?? false) || opnieuw;
    return;
  }
  bezig = true;
  try {
    await laad(opnieuw);
  } finally {
    bezig = false;
    if (nogmaals !== null) {
      const o = nogmaals;
      nogmaals = null;
      void laadVolgend(o);
    }
  }
}

async function laad(opnieuw = true) {
  try {
    stand = await brug.status();
  } catch (e) {
    document.querySelector("#paneel .oa-laden-vast")?.remove();
    toonProbleem(document.getElementById("paneel")!, (e as Error).message);
    return;
  }
  if (!stand.bestanden.length) {
    weg?.();
    weg = null;
    document.getElementById("selectie")!.hidden = true;
    document.getElementById("paneel")!.innerHTML = stand.ingebed
      ? '<p class="vk-uitleg">Geen documenten die de assistent kan lezen. Kies links een document (docx, odt, pdf, txt …), of open een map met documenten.</p>'
      : '<p class="vk-uitleg">Geen bestanden gekozen die de assistent kan lezen. Kies in de verkenner een document (docx, odt, pdf, txt …) en dan <strong>Office Assistent</strong>.</p>';
    return;
  }
  // Blijft het gekozen bestand in de selectie (in Nemo: een bestand erbij, of niets meer geselecteerd),
  // dan blijft het paneel staan zoals het was; alleen de kop en de lijst (Objecten) worden bijgewerkt.
  // Van één naar meer bestanden (of terug): opnieuw, want dan komt of gaat de module Objecten.
  const blijft = !opnieuw && weg !== null && stand.bestanden.some((b) => b.id === gekozen) && meer() === metObjecten;
  if (!stand.bestanden.some((b) => b.id === gekozen)) gekozen = stand.bestanden[0]!.id;
  // Staat het formulier "Naar het platform" open en blijft het gekozen stuk, dan niet opnieuw opbouwen.
  if (blijft && document.querySelector(".vk-batch")) meldOpslaan();
  else toonSelectie();
  if (!blijft) toonPaneel();
  // Op de achtergrond: wat het platform weet, naar de verkenner (emblemen, kolommen).
  void bijwerken(stand.bestanden.filter((b) => b.kenmerken.identificatie));
}

function bestand(id = gekozen): BestandInfo {
  return stand.bestanden.find((b) => b.id === id)!;
}

function standTekst(b: BestandInfo): string {
  const k = b.kenmerken;
  if (b.soort === "map") {
    if (k.vernietigd) return `${k.vernietigd} in het platform`;
    return k.identificatie ? [k.objecttype ?? "map", "in het platform", k.classificatie ? `klasse ${k.classificatie.split(" ")[0]}` : ""].filter(Boolean).join(" · ") : "map, nog niet in het platform";
  }
  if (b.opslaan?.fout) return "niet opgeslagen op de schijf";
  if (b.kenmerken.vernietigd) return `${b.kenmerken.vernietigd} in het platform: deze kopie hoort er niet meer`;
  if (!k.identificatie) return "nog niet in het platform";
  return [k.objecttype, k.versie ? `versie ${k.versie}` : "", k.status, k.vergrendeld ? "vergrendeld" : "", k.persoonlijk ? "persoonlijk" : ""].filter(Boolean).join(" · ");
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, eigenschappen: Partial<HTMLElementTagNameMap[K]> = {}, ...kinderen: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), eigenschappen);
  e.append(...kinderen);
  return e;
}

/** Op een netwerkschijf: lukte het terugzetten niet, dan meteen zeggen waarom. */
function meldOpslaan() {
  const mislukt = stand.bestanden.find((x) => x.opslaan?.fout);
  if (mislukt) meld({ soort: "fout", tekst: `${mislukt.naam}: ${mislukt.opslaan!.fout}` });
}

/** Een blijvende melding (zolang het zo is) voor bestanden die niet op de netwerkschijf staan zoals de assistent ze wijzigde. */
function opslagfouten(): HTMLElement | null {
  const mislukt = stand.bestanden.filter((x) => x.opslaan?.fout);
  if (!mislukt.length) return null;
  const vak = el("div", { className: "vk-opslagfout", role: "alert" });
  for (const x of mislukt) {
    let opnieuw: HTMLButtonElement | null = null;
    if (x.opslaan!.wacht) {
      const knop: HTMLButtonElement = el("button", {
          type: "button",
          onclick: async () => {
            knop.disabled = true;
            try {
              await brug.vraag("POST", `/bestand/${encodeURIComponent(x.id)}/opslaan`);
              meld({ soort: "succes", tekst: `${x.naam} staat nu op de schijf.` });
            } catch (e) {
              meld({ soort: "fout", tekst: (e as Error).message });
            }
            await laadVolgend(false);
          },
        }, "Opnieuw opslaan");
      opnieuw = knop;
    }
    vak.append(el("p", {}, el("strong", {}, x.naam), " ", x.opslaan!.fout!), ...(opnieuw ? [opnieuw] : []));
  }
  return vak;
}

/** Bovenaan: wat er gekozen is, en terug naar de verkenner of openen. De lijst staat in de module Objecten. */
function toonSelectie() {
  const sectie = document.getElementById("selectie")!;
  sectie.hidden = false;
  sectie.replaceChildren();
  const fouten = opslagfouten();
  if (fouten) sectie.append(fouten);
  const b = bestand();
  const kop = el("div", { className: "vk-kop" }, el("h1", { title: `${b.map}/${b.naam}` }, b.naam));
  sectie.append(kop);
  if (meer()) sectie.append(el("p", { className: "vk-context" }, waarTekst(b)));
  const acties = el("div", { className: "vk-acties" });
  const adapter = adapterVoor(b);
  // In Nemo zelf staat het bestand al in beeld; alleen in het eigen venster: terug naar de verkenner.
  if (!stand.ingebed) acties.append(el("button", { type: "button", onclick: () => void adapter.tonenInVerkenner().catch(fout) }, "Toon in de verkenner"));
  if (b.soort !== "map") acties.append(el("button", { type: "button", onclick: () => void adapter.openen().catch(fout) }, "Openen"));
  if (acties.childElementCount) sectie.append(acties);
  toonObjecten();
}

function meer(): boolean {
  return stand.bestanden.length > 1;
}

/** "testdocumenten · 7 bestanden, 1 map" of "3 bestanden". */
function contextTekst(): string {
  const mappen = stand.bestanden.filter((x) => x.soort === "map");
  const aantal = stand.bestanden.length - mappen.length;
  const sub = mappen.length - 1;
  return stand.bestanden[0]!.soort === "map"
    ? `In ${stand.bestanden[0]!.naam} · ${aantal} ${aantal === 1 ? "bestand" : "bestanden"}${sub > 0 ? `, ${sub} ${sub === 1 ? "map" : "mappen"}` : ""}`
    : `${stand.bestanden.length} bestanden gekozen`;
}

/** Onder de naam bovenaan: in welke map het gekozen stuk staat, of (bij de map zelf) wat erin zit. */
function waarTekst(b: BestandInfo): string {
  const eerste = stand.bestanden[0]!;
  if (eerste.soort !== "map") return `${stand.bestanden.length} bestanden gekozen`;
  if (b.id === eerste.id) return contextTekst().replace(/^In [^·]+· /, "Met ");
  return `In ${eerste.naam}`;
}

function nogNietIn(): BestandInfo[] {
  return stand.bestanden.filter((x) => x.soort !== "map" && !x.kenmerken.identificatie && x.kanAfdruk);
}

/** De module Objecten: de gekozen bestanden en mappen, en ze in één keer naar het platform. */
function toonObjecten() {
  const nieuw = nogNietIn();
  zetTeller?.(nieuw.length || undefined);
  const plek = objectenPlek;
  if (!plek) return;
  const batch = plek.querySelector(".vk-batch");
  plek.replaceChildren();
  plek.append(el("p", { className: "vk-context" }, contextTekst()));
  if (nieuw.length) {
    plek.append(el("div", { className: "vk-acties" }, el("button", { type: "button", className: "vol", onclick: () => toonBatch(nieuw) }, `Naar het platform (${nieuw.length})`)));
  }
  if (batch) plek.append(batch);
  const lijst = el("ul", { className: "vk-lijst" });
  for (const x of stand.bestanden) {
    const knop = el(
      "button",
      { type: "button", onclick: () => kies(x.id) },
      el("span", { className: `teken ${x.kenmerken.identificatie ? "in" : "uit"}`, ariaHidden: "true" }, x.soort === "map" ? (x.kenmerken.identificatie ? "▣" : "▢") : x.kenmerken.identificatie ? "●" : "○"),
      el("span", { className: "naam" }, x.naam),
      el("span", { className: "stand" }, standTekst(x)),
    );
    knop.setAttribute("aria-current", String(x.id === gekozen));
    lijst.append(el("li", {}, knop));
  }
  plek.append(lijst);
}

/** Een object uit de lijst kiezen: het paneel gaat naar het Overzicht van dat object. */
function kies(id: string) {
  if (id === gekozen) return;
  gekozen = id;
  module = "ovz";
  toonSelectie();
  toonPaneel();
}

function adapterVoor(b: BestandInfo): BestandAdapter {
  return new BestandAdapter(brug, b, stand, meld, () => void naWijziging(b.id), vraagOndertekening);
}

/**
 * Een ondertekend bestand: wat moet de assistent doen? Een venster met de
 * keuzes; Escape of sluiten = niets in het bestand zetten.
 */
function vraagOndertekening(o: Ondertekening, naam: string): Promise<KeuzeOndertekening> {
  return new Promise((klaar) => {
    const wie = o.namen.length ? ` door ${o.namen.join(", ")}` : "";
    const soort = o.formaat === "pdf" ? "pdf" : o.formaat === "odf" ? "OpenDocument-bestand" : "Office-bestand";
    const uitleg: string[] = [`${naam} is digitaal ondertekend${wie}. De assistent wil de registratiegegevens en de metadata (titel, omschrijving, kenmerk, versie) in het bestand zetten.`];
    if (o.formaat === "pdf" && o.geenWijzigingen) {
      uitleg.push("Deze pdf is gecertificeerd zonder toegestane wijzigingen. De assistent zet de gegevens achter de ondertekende versie, maar een programma als Adobe Acrobat kan dat melden als wijziging na certificering.");
    } else if (o.formaat === "pdf") {
      uitleg.push("Bij een pdf komen de gegevens achter de ondertekende versie: de handtekening blijft geldig voor wat is ondertekend. Sommige programma's melden wel dat het document na ondertekening is gewijzigd.");
    } else {
      uitleg.push(`Bij een ${soort} dekt de handtekening ook de eigenschappen: na het schrijven is de handtekening niet meer geldig.`);
    }
    uitleg.push("Verwijder je de handtekening, onderteken (waarmerk) het document dan daarna opnieuw als dat nodig is.");
    const venster = el("dialog", { className: "vk-dialoog" });
    venster.setAttribute("aria-labelledby", "vk-dialoog-kop");
    const kop = el("h2", { id: "vk-dialoog-kop" }, "Dit document is digitaal ondertekend");
    const knoppen = el("div", { className: "vk-dialoog-knoppen" });
    const kies = (k: KeuzeOndertekening) => {
      venster.close();
      venster.remove();
      klaar(k);
    };
    const knop = (tekst: string, k: KeuzeOndertekening, hoofd = false) => {
      const b = el("button", { type: "button", className: hoofd ? "vk-knop vk-knop-hoofd" : "vk-knop" }, tekst);
      b.addEventListener("click", () => kies(k));
      knoppen.append(b);
      return b;
    };
    let eerste: HTMLButtonElement;
    if (o.blijftGeldig) {
      eerste = knop("Toevoegen, handtekening laten staan", "laten", true);
      if (o.kanVerwijderen) knop("Handtekening verwijderen", "verwijderen");
    } else {
      eerste = o.kanVerwijderen ? knop("Handtekening verwijderen en toevoegen", "verwijderen", true) : knop("Toch toevoegen", "laten", true);
    }
    knop("Niets in het bestand zetten", "niet");
    venster.append(kop, ...uitleg.map((t) => el("p", {}, t)), knoppen);
    venster.addEventListener("cancel", (e) => {
      e.preventDefault();
      kies("niet");
    });
    document.body.append(venster);
    venster.showModal();
    eerste.focus();
  });
}

function toonPaneel() {
  weg?.();
  const plek = document.getElementById("paneel")!;
  plek.replaceChildren();
  const b = bestand();
  const adapter = adapterVoor(b);
  weg = plaatsPaneel(plek, adapter, {
    knoppen: "boven",
    ...(ingebedInOmgeving
      ? {
          opnieuwInloggen: () =>
            void inloggenInVenster().then((s) => {
              if (s) {
                gebruikSessie(s);
                toonPaneel();
              }
            }),
        }
      : {}),
    module: module ?? laatst,
    modules: (metObjecten = meer()) ? MET_OBJECTEN : MODULES,
    bijModule: (m) => {
      laatst = m;
    },
    // Zoeken op de eigen schijven (de verkenner) of in de bestanden van de samenwerkomgeving (Nextcloud).
    schijven: {
      naam: ingebedInOmgeving ? (stand?.programma?.replace(/\s*\(.*\)$/, "").replace(/\s+[\d.]+$/, "") || "Samenwerkomgeving") : "Eigen en gekoppelde schijven",
      zoek: async (woorden, niet, max) => {
        const q = new URLSearchParams({ max: String(max) });
        for (const w of woorden) q.append("woord", w);
        for (const w of niet) q.append("niet", w);
        const r = await brug.vraag<{ bestanden: (BestandInfo & { schijf?: string })[]; compleet: boolean }>("GET", `/zoek?${q}`);
        return {
          compleet: r.compleet,
          bestanden: r.bestanden.map((x) => ({
            id: x.id,
            naam: x.naam,
            map: x.map,
            isMap: x.soort === "map",
            formaat: x.formaat,
            gewijzigd: x.gewijzigd || undefined,
            identificatie: x.kenmerken?.identificatie ?? null,
            schijf: x.schijf,
          })),
        };
      },
      tonen: async (id) => void (await brug.vraag("POST", `/bestand/${encodeURIComponent(id)}/tonen`)),
      openen: async (id) => void (await brug.vraag("POST", `/bestand/${encodeURIComponent(id)}/openen`)),
    },
    objecten: {
      teken: (p) => {
        objectenPlek = p;
        toonObjecten();
        return () => {
          if (objectenPlek === p) objectenPlek = null;
        };
      },
      teller: (zet) => {
        zetTeller = zet;
        zet(nogNietIn().length || undefined);
        return () => {
          if (zetTeller === zet) zetTeller = null;
        };
      },
    },
  });
  module = undefined;
  // Zolang dit bestand open staat: de kenmerken bijhouden (het paneel kan classificeren, de status wijzigen …).
  clearInterval(ververs);
  ververs = setInterval(() => void naWijziging(b.id, false), 20_000);
}

/** Na een schrijfactie (of af en toe): afdruk en platform opnieuw lezen, de verkenner bijwerken. */
async function naWijziging(id: string, lijst = true) {
  try {
    const b = (await brug.vraag<BestandInfo>("GET", `/bestand/${encodeURIComponent(id)}`)) as BestandInfo;
    const i = stand.bestanden.findIndex((x) => x.id === id);
    if (i < 0) return;
    stand.bestanden[i] = b;
    if (b.kenmerken.identificatie) await bijwerken([b]);
    if (lijst) toonSelectie();
  } catch {
    /* het bestand is weg of hernoemd: de volgende selectie lost dat op */
  }
}

/** Per bestand het object in het platform lezen en de kenmerken naar de verkenner schrijven. */
async function bijwerken(lijst: BestandInfo[]) {
  const rij = [...lijst];
  const werker = async () => {
    for (let b = rij.shift(); b; b = rij.shift()) {
      try {
        const o = await leesObject(b.kenmerken.identificatie!);
        if (!o) continue;
        b.kenmerken = await adapterVoor(b).zetKenmerken(kenmerkenVan(o));
      } catch {
        /* geen verbinding: de verkenner houdt wat hij had */
      }
    }
  };
  await Promise.all([werker(), werker(), werker()]);
  if (lijst.length > 1) toonSelectie();
}

/** Meerdere bestanden in één keer naar het platform: één objecttype, de titel uit het bestand; de rest per stuk aanvullen. */
async function toonBatch(nieuw: BestandInfo[]) {
  const sectie = objectenPlek;
  if (!sectie) return;
  sectie.querySelector(".vk-batch")?.remove();
  const vak = el("form", { className: "vk-batch" });
  vak.append(el("p", {}, "De assistent laadt de objecttypen…"));
  sectie.insertBefore(vak, sectie.querySelector(".vk-lijst"));
  let typen: Objecttype[];
  try {
    const r = await fetch(LEES.objecttypen, { credentials: "same-origin", headers: { "x-oa-verzoek": "1" } });
    if (!r.ok) throw new Error(`Het platform gaf fout ${r.status}`);
    // Mappen, dossiers en zaken leg je vast door de map te kiezen, niet hier.
    typen = ((await r.json()) as Objecttype[]).filter((t) => !aggregatieVan(t.schema));
  } catch (e) {
    vak.replaceChildren(el("p", {}, `De objecttypen konden niet worden geladen: ${(e as Error).message}`));
    return;
  }
  const keuze = el("select", { name: "objecttype", required: true });
  for (const t of typen) keuze.append(el("option", { value: t.naam }, t.titel || t.naam));
  const knop = el("button", { type: "submit", className: "vol" }, `Vastleggen (${nieuw.length})`);
  // Staan ze in een map die in het platform staat (map, dossier, zaak), dan meteen erbij voegen.
  const ouder = stand.bestanden.find((x) => x.soort === "map" && x.kenmerken.identificatie && !x.kenmerken.vernietigd && nieuw.every((n) => n.map === `${x.map}/${x.naam}`));
  const erbij = el("input", { type: "checkbox", checked: true });
  vak.replaceChildren(
    el("label", {}, "Objecttype voor alle bestanden", keuze),
    ...(ouder ? [el("label", { className: "vk-vinkje" }, erbij, ` Ook bij ${ouder.kenmerken.objecttype ?? "de map"} ${ouder.naam} voegen (classificatie en bewaartermijn volgen die)`)] : []),
    el("p", {}, "De titel komt uit de documenteigenschappen of de bestandsnaam. Wat verder nog ontbreekt, vul je daarna per stuk aan (Metadateren, Classificeren)."),
    el("div", { className: "knoppen" }, knop, el("button", { type: "button", onclick: () => vak.remove() }, "Annuleren")),
  );
  vak.onsubmit = async (e) => {
    e.preventDefault();
    knop.disabled = true;
    const type = typen.find((t) => t.naam === keuze.value)!;
    const titelVeld = rollenVan(type.schema).titel;
    const verbinding = new Verbinding();
    let gelukt = 0;
    const fouten: string[] = [];
    for (const [i, b] of nieuw.entries()) {
      knop.textContent = `Bezig: ${i + 1} van ${nieuw.length}…`;
      const adapter = adapterVoor(b);
      verbinding.zetOmgeving(adapter.werkomgeving(), navigator.userAgent);
      try {
        const eig = b.soort === "ooxml" || b.soort === "odf" ? await adapter.leesEigenschappen().catch(() => null) : null;
        const titel = eig?.standaard.titel || b.naam.replace(/\.[^.]+$/, "");
        const s = await registreer(adapter, verbinding, type.naam, titelVeld ? { [titelVeld]: titel } : {}, "zakelijk", type);
        if (ouder && erbij.checked && s.object) await verbinding.zetOnderdeelVan(s.object.identificatie, ouder.kenmerken.identificatie!);
        gelukt++;
      } catch (x) {
        fouten.push(`${b.naam}: ${(x as Error).message}`);
      }
    }
    vak.remove();
    meld(
      fouten.length
        ? { soort: "waarschuwing", tekst: `${gelukt} van ${nieuw.length} vastgelegd. Niet gelukt: ${fouten.join("; ")}` }
        : { soort: "succes", tekst: `${gelukt} ${gelukt === 1 ? "bestand" : "bestanden"} vastgelegd als ${type.titel || type.naam}. Vul per stuk aan wat nog ontbreekt.` },
    );
    await laadVolgend(true);
  };
}

function fout(e: unknown) {
  meld({ soort: "fout", tekst: (e as Error).message });
}

start();
