import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import * as Y from "yjs";
import { Samenwerken, Modelbinding, verschil, initialenVan, leesKaartjeLijf, type SamenwerkStand } from "../src/samenwerken/index.js";
import { GeheugenEditor } from "./samenwerken-geheugen.js";
import { bewerkingen, pasToe, type Stuk } from "../src/samenwerken/opmaak.js";

/**
 * De samenwerkmodule tegen de echte samenwerkdienst (oa-samenwerken, naast
 * deze repo; of SW_DIENST=<map met dist>). Zonder de dienst: alleen de
 * toetsen zonder netwerk.
 */
const DIST = process.env.SW_DIENST ?? fileURLToPath(new URL("../../oa-samenwerken/dist/", import.meta.url));
const MET_DIENST = existsSync(`${DIST}/server.js`);
const SLEUTEL = "test-sleutel-van-minstens-tweeendertig-tekens";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let dienst: any;
let poort = 0;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let maakKaartje: (k: any, s: string) => string;

before(async () => {
  if (!MET_DIENST) return;
  const { maakDienst } = await import(pathToFileURL(`${DIST}/server.js`).href);
  const { GeheugenOpslag, Versleuteling } = await import(pathToFileURL(`${DIST}/opslag.js`).href);
  const { standaard } = await import(pathToFileURL(`${DIST}/instellingen.js`).href);
  ({ maakKaartje } = await import(pathToFileURL(`${DIST}/kaartje.js`).href));
  dienst = maakDienst(standaard({ kaartjeSleutel: SLEUTEL, toegangWachtS: 2 }), new GeheugenOpslag(new Versleuteling()));
  await new Promise<void>((r) => dienst.server.listen(0, "127.0.0.1", r));
  poort = dienst.server.address().port;
});
after(async () => {
  await dienst?.stop?.();
  dienst?.server?.close();
});

const wacht = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function totDat(f: () => boolean | Promise<boolean>, ms = 4000, wat = "voorwaarde") {
  const eind = Date.now() + ms;
  while (Date.now() < eind) {
    if (await f()) return;
    await wacht(20);
  }
  throw new Error(`${wat} niet bereikt binnen ${ms} ms`);
}

function deelnemer(editor: GeheugenEditor, object: string, wie: { s: string; n: string; r?: "schrijven" | "lezen" }, haalVersie?: (v: number) => Promise<{ inhoud: string; formaat: string }>, opties: { tik?: number; actiefTik?: number } = { tik: 40, actiefTik: 40 }) {
  const sw = new Samenwerken(editor, { ...opties, basis: `http://127.0.0.1:${poort}/` });
  let stand!: SamenwerkStand;
  sw.abonneer((s) => (stand = s));
  sw.koppel({
    object,
    kaartje: async (modus) => ({
      kaartje: maakKaartje({ o: object, g: "haarlem", s: wie.s, n: wie.n, r: wie.r ?? "schrijven", e: Math.floor(Date.now() / 1000) + 60, ...(modus === "exclusief" ? { m: "exclusief" } : {}) }, SLEUTEL),
      adres: "/",
    }),
    haalVersie,
  });
  return { sw, editor, get stand() {
    return stand;
  } };
}

const gelijk = (a: GeheugenEditor, b: GeheugenEditor) => JSON.stringify(a.teksten()) === JSON.stringify(b.teksten());

// --- zonder netwerk ---------------------------------------------------------------

test("verschil: kleinste aaneengesloten wijziging", () => {
  assert.deepEqual(verschil("hallo wereld", "hallo mooie wereld"), { pos: 6, weg: 0, erbij: "mooie " });
  assert.deepEqual(verschil("abc", "abc"), { pos: 3, weg: 0, erbij: "" });
  assert.deepEqual(verschil("aaa", "aa"), { pos: 2, weg: 1, erbij: "" });
  assert.deepEqual(verschil("", "x"), { pos: 0, weg: 0, erbij: "x" });
});

test("initialen en het kaartje lezen", () => {
  assert.equal(initialenVan("Ans de Vries"), "AV");
  assert.equal(initialenVan("Bram"), "B");
  const lijf = Buffer.from(JSON.stringify({ o: "x", g: "haarlem", s: "ans", n: "Ans é", r: "schrijven" })).toString("base64url");
  assert.equal(leesKaartjeLijf(`${lijf}.sig`)?.n, "Ans é");
});

test("modelbinding: twee documenten via een gedeeld model, ook met invoegen en wissen", async () => {
  const da = new Y.Doc();
  const db = new Y.Doc();
  da.on("update", (u: Uint8Array, h: unknown) => h !== "b" && Y.applyUpdate(db, u, "a"));
  db.on("update", (u: Uint8Array, h: unknown) => h !== "a" && Y.applyUpdate(da, u, "b"));
  const a = new GeheugenEditor("a", ["Titel", "Eerste alinea", "Tweede alinea"]);
  const b = new GeheugenEditor("b", ["iets anders"]);
  const ba = new Modelbinding(da, a);
  const bb = new Modelbinding(db, b);
  await ba.vul();
  await bb.sluitAan();
  assert.deepEqual(b.teksten(), a.teksten());

  a.typ(1, " met meer");
  b.typ(2, " en nog wat");
  await ba.vanDocument();
  await bb.vanDocument();
  await ba.naarDocument(new Set());
  await bb.naarDocument(new Set());
  assert.deepEqual(a.teksten(), ["Titel", "Eerste alinea met meer", "Tweede alinea en nog wat"]);
  assert.deepEqual(b.teksten(), a.teksten());

  a.enter(0, "Nieuw na de titel");
  b.wis(2);
  await ba.vanDocument();
  await bb.vanDocument();
  await ba.naarDocument(new Set());
  await bb.naarDocument(new Set());
  assert.deepEqual(a.teksten(), ["Titel", "Nieuw na de titel", "Eerste alinea met meer"]);
  assert.deepEqual(b.teksten(), a.teksten());
  assert.deepEqual(await ba.afwijkingen(), []);
});

test("modelbinding: een blok met de eigen cursor wacht, en voegt daarna samen", async () => {
  const da = new Y.Doc();
  const db = new Y.Doc();
  da.on("update", (u: Uint8Array, h: unknown) => h !== "b" && Y.applyUpdate(db, u, "a"));
  db.on("update", (u: Uint8Array, h: unknown) => h !== "a" && Y.applyUpdate(da, u, "b"));
  const a = new GeheugenEditor("a", ["een twee"]);
  const b = new GeheugenEditor("b", []);
  const ba = new Modelbinding(da, a);
  const bb = new Modelbinding(db, b);
  await ba.vul();
  await bb.sluitAan();
  const id = a.alineas[0]!.anker!;
  a.typ(0, "nul ", 0);
  b.typ(0, " drie");
  await ba.vanDocument();
  await bb.vanDocument();
  const w = await bb.naarDocument(new Set([id]));
  assert.deepEqual(w.wachtend, [id]);
  assert.equal(b.teksten()[0], "een twee drie");
  await bb.naarDocument(new Set());
  await ba.naarDocument(new Set());
  assert.equal(b.teksten()[0], "nul een twee drie");
  assert.equal(a.teksten()[0], "nul een twee drie");
});

test("opmaak: bewerkingen tussen twee standen, ook met opmaak op wat bleef staan", () => {
  const oud: Stuk[] = [{ t: "De raad " }, { t: "besluit", a: { b: true } }, { t: " vandaag." }];
  const nieuw: Stuk[] = [{ t: "De " }, { t: "gemeente", a: { i: true } }, { t: "raad " }, { t: "besluit", a: { b: true, link: "https://x.nl" } }, { t: " vandaag." }];
  const bw = bewerkingen(oud, nieuw);
  assert.deepEqual(pasToe(oud, bw), nieuw);
  // Alleen opmaak: geen tekstbewerking.
  const vet = bewerkingen([{ t: "abc" }], [{ t: "a" }, { t: "b", a: { b: true } }, { t: "c" }]);
  assert.deepEqual(vet, [{ soort: "opmaak", pos: 1, n: 1, a: { b: true } }]);
  // Opmaak eraf.
  assert.deepEqual(bewerkingen([{ t: "ab", a: { u: true } }], [{ t: "ab" }]), [{ soort: "opmaak", pos: 0, n: 2, a: {} }]);
});

test("modelbinding: opmaak gaat mee, als bewerking; wat het model niet kent blijft staan", async () => {
  const da = new Y.Doc();
  const db = new Y.Doc();
  da.on("update", (u: Uint8Array, h: unknown) => h !== "b" && Y.applyUpdate(db, u, "a"));
  db.on("update", (u: Uint8Array, h: unknown) => h !== "a" && Y.applyUpdate(da, u, "b"));
  const a = new GeheugenEditor("a", [{ tekst: "Het college besluit.", stukken: [{ t: "Het " }, { t: "college", a: { b: true } }, { t: " besluit." }] }, "Tweede"]);
  const b = new GeheugenEditor("b", []);
  const ba = new Modelbinding(da, a);
  const bb = new Modelbinding(db, b);
  await ba.vul();
  await bb.sluitAan();
  assert.deepEqual(b.alineas[0]!.stukken, [{ t: "Het " }, { t: "college", a: { b: true } }, { t: " besluit." }]);
  // B heeft in de eerste alinea een lettertype dat het model niet kent.
  b.alineas[0]!.lettertype = "Arial";
  // A maakt "besluit" cursief en typt erachter, met de opmaak van het teken ervoor.
  a.opmaak(0, 12, 19, { i: true });
  a.typ(0, " Echt", 19);
  await ba.vanDocument();
  await bb.naarDocument(new Set());
  assert.deepEqual(b.alineas[0]!.stukken, [{ t: "Het " }, { t: "college", a: { b: true } }, { t: " " }, { t: "besluit Echt", a: { i: true } }, { t: "." }]);
  assert.equal(b.alineas[0]!.lettertype, "Arial", "via bewerkingen, niet de hele alinea opnieuw");
  assert.ok(b.pasToeAanroepen > 0);
  // Andersom: B haalt het vet weg.
  b.opmaak(0, 4, 11, {});
  await bb.vanDocument();
  await ba.naarDocument(new Set());
  assert.deepEqual(a.alineas[0]!.stukken, [{ t: "Het college " }, { t: "besluit Echt", a: { i: true } }, { t: "." }]);
  assert.deepEqual(await ba.afwijkingen(), []);
  assert.deepEqual(await bb.afwijkingen(), []);
});

test("modelbinding: een andere alineastijl gaat mee (in de gedeelde naam)", async () => {
  const da = new Y.Doc();
  const db = new Y.Doc();
  da.on("update", (u: Uint8Array, h: unknown) => h !== "b" && Y.applyUpdate(db, u, "a"));
  db.on("update", (u: Uint8Array, h: unknown) => h !== "a" && Y.applyUpdate(da, u, "b"));
  const a = new GeheugenEditor("a", [{ tekst: "Een citaat", stijl: "standaard" }]);
  const b = new GeheugenEditor("b", []);
  const ba = new Modelbinding(da, a);
  const bb = new Modelbinding(db, b);
  await ba.vul();
  await bb.sluitAan();
  a.alineas[0]!.stijl = "citaat";
  a.wijzigingen++;
  await ba.vanDocument();
  await bb.naarDocument(new Set());
  assert.equal(b.alineas[0]!.stijl, "citaat");
});

// --- tegen de dienst -------------------------------------------------------------

test("twee deelnemers: aansluiten, schrijven, invoegen en wissen komen bij de ander", { skip: !MET_DIENST && "oa-samenwerken niet gevonden" }, async () => {
  const object = randomUUID();
  const ans = deelnemer(new GeheugenEditor("libreoffice", ["Nota", "Aanleiding", "Voorstel"]), object, { s: "ans", n: "Ans de Vries" });
  await ans.sw.doeMee();
  await totDat(() => ans.stand.fase === "verbonden", 4000, "Ans verbonden");
  assert.equal(ans.stand.ikBenGastheer, true);

  const bram = deelnemer(new GeheugenEditor("collabora", ["oude versie"]), object, { s: "bram", n: "Bram Jansen" });
  await bram.sw.doeMee();
  await totDat(() => bram.stand.fase === "verbonden" && gelijk(ans.editor, bram.editor), 4000, "Bram gelijk aan Ans");

  ans.editor.typ(1, ": de raad vroeg erom");
  bram.editor.typ(2, " — akkoord");
  await totDat(() => gelijk(ans.editor, bram.editor) && ans.editor.teksten()[2]!.endsWith("akkoord") && bram.editor.teksten()[1]!.endsWith("erom"), 4000, "beide wijzigingen bij beide");

  bram.editor.enter(2, "Besluit");
  ans.editor.wis(0);
  await totDat(() => gelijk(ans.editor, bram.editor) && ans.editor.teksten().length === 3, 4000, "invoegen en wissen");
  assert.deepEqual(ans.editor.teksten(), ["Aanleiding: de raad vroeg erom", "Voorstel — akkoord", "Besluit"]);

  // Aanwezigheid: beiden zien elkaar, met initialen en editor.
  await totDat(() => ans.stand.deelnemers.length === 2 && bram.stand.deelnemers.length === 2, 3000, "aanwezigheid");
  const bramBijAns = ans.stand.deelnemers.find((d) => !d.zelf)!;
  assert.equal(bramBijAns.initialen, "BJ");
  assert.equal(bramBijAns.editor, "collabora");

  await bram.sw.verlaat();
  await ans.sw.verlaat();
});

test("grendel: de alinea met de cursor van Ans is bij Bram vergrendeld, en weer vrij als Ans weggaat", { skip: !MET_DIENST && "oa-samenwerken niet gevonden" }, async () => {
  const object = randomUUID();
  const ans = deelnemer(new GeheugenEditor("libreoffice", ["Een", "Twee"]), object, { s: "ans", n: "Ans" });
  await ans.sw.doeMee();
  await totDat(() => ans.stand.fase === "verbonden");
  const bram = deelnemer(new GeheugenEditor("collabora", []), object, { s: "bram", n: "Bram" });
  await bram.sw.doeMee();
  await totDat(() => bram.stand.fase === "verbonden" && gelijk(ans.editor, bram.editor));

  ans.editor.typ(1, " en drie");
  const id = ans.editor.alineas[1]!.anker!;
  await totDat(() => bram.editor.vergrendeld.has(id), 3000, "grendel bij Bram");
  assert.throws(() => bram.editor.typ(1, "x"), /vergrendeld/);
  assert.equal(bram.stand.grendels[0]?.door, "Ans");
  // Wat Ans in die alinea typt, komt bij Bram binnen, ook al is de alinea daar vergrendeld.
  await totDat(() => bram.editor.teksten()[1] === "Twee en drie", 3000, "tekst van Ans bij Bram");

  await ans.sw.verlaat();
  await totDat(() => !bram.editor.vergrendeld.has(id), 3000, "grendel weg");
  await bram.sw.verlaat();
});

test("alleen lezen: wijzigingen van een lezer gaan niet naar de anderen", { skip: !MET_DIENST && "oa-samenwerken niet gevonden" }, async () => {
  const object = randomUUID();
  const ans = deelnemer(new GeheugenEditor("libreoffice", ["Een"]), object, { s: "ans", n: "Ans" });
  await ans.sw.doeMee();
  await totDat(() => ans.stand.fase === "verbonden");
  const lezer = deelnemer(new GeheugenEditor("collabora", []), object, { s: "cor", n: "Cor", r: "lezen" });
  await lezer.sw.doeMee();
  await totDat(() => lezer.stand.fase === "verbonden" && gelijk(ans.editor, lezer.editor));
  assert.equal(lezer.stand.rol, "lezen");
  lezer.editor.typ(0, " (lezer)");
  ans.editor.typ(0, " twee");
  await totDat(() => lezer.editor.teksten()[0] !== "Een (lezer)" || ans.editor.teksten()[0] === "Een twee", 2000);
  await wacht(300);
  assert.equal(ans.editor.teksten()[0], "Een twee");
  await lezer.sw.verlaat();
  await ans.sw.verlaat();
});

test("exclusief: Bram vraagt toegang, Ans laat toe, Bram schrijft mee", { skip: !MET_DIENST && "oa-samenwerken niet gevonden" }, async () => {
  const object = randomUUID();
  const ans = deelnemer(new GeheugenEditor("libreoffice", ["Vertrouwelijk stuk"]), object, { s: "ans", n: "Ans" });
  await ans.sw.doeMee("exclusief");
  await totDat(() => ans.stand.fase === "verbonden" && ans.stand.modus === "exclusief");
  const bram = deelnemer(new GeheugenEditor("collabora", []), object, { s: "bram", n: "Bram" });
  await bram.sw.doeMee();
  await totDat(() => bram.stand.fase === "verbonden" && gelijk(ans.editor, bram.editor));
  assert.equal(bram.stand.rol, "lezen");

  bram.sw.vraagToegang();
  await totDat(() => ans.stand.vragen.length === 1, 3000, "vraag bij Ans");
  assert.equal(ans.stand.vragen[0]!.naam, "Bram");
  ans.sw.beantwoord(ans.stand.vragen[0]!.vraagId, "toelaten");
  await totDat(() => bram.stand.rol === "schrijven" && !bram.stand.wachtOpToegang, 3000, "Bram toegelaten");
  assert.ok(bram.stand.banners.some((b) => b.soort === "toegang"));

  bram.editor.typ(0, ", ook door Bram");
  await totDat(() => ans.editor.teksten()[0] === "Vertrouwelijk stuk, ook door Bram", 3000, "Brams tekst bij Ans");
  await bram.sw.verlaat();
  await ans.sw.verlaat();
});

test("verbinding weg en terug: wat intussen is getypt, gaat niet verloren", { skip: !MET_DIENST && "oa-samenwerken niet gevonden" }, async () => {
  const object = randomUUID();
  const ans = deelnemer(new GeheugenEditor("libreoffice", ["Een", "Twee"]), object, { s: "ans", n: "Ans" });
  await ans.sw.doeMee();
  await totDat(() => ans.stand.fase === "verbonden");
  const bram = deelnemer(new GeheugenEditor("collabora", []), object, { s: "bram", n: "Bram" });
  await bram.sw.doeMee();
  await totDat(() => bram.stand.fase === "verbonden" && gelijk(ans.editor, bram.editor));

  // De verbinding van Bram valt weg (de dienst sluit hem); Bram typt door.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (bram.sw as any).ws.close();
  await totDat(() => bram.stand.fase === "opnieuw", 2000, "Bram opnieuw");
  bram.editor.typ(1, " (offline)");
  ans.editor.typ(0, " (online)");
  await totDat(() => bram.stand.fase === "verbonden", 4000, "Bram terug");
  await totDat(() => gelijk(ans.editor, bram.editor) && ans.editor.teksten()[1] === "Twee (offline)" && bram.editor.teksten()[0] === "Een (online)", 4000, "samengevoegd");
  await bram.sw.verlaat();
  await ans.sw.verlaat();
});

test("cursors: de plek van een ander als relatieve positie, ook als die intussen voor de cursor typt; en de kaart", { skip: !MET_DIENST && "oa-samenwerken niet gevonden" }, async () => {
  const object = randomUUID();
  const ans = deelnemer(new GeheugenEditor("libreoffice", ["Titel", "Een lange alinea met tekst"]), object, { s: "ans", n: "Ans de Vries" });
  await ans.sw.doeMee();
  await totDat(() => ans.stand.fase === "verbonden");
  const bram = deelnemer(new GeheugenEditor("collabora", []), object, { s: "bram", n: "Bram" });
  await bram.sw.doeMee();
  await totDat(() => bram.stand.fase === "verbonden" && gelijk(ans.editor, bram.editor));
  const id = ans.editor.alineas[1]!.anker!;
  // Ans zet haar cursor achter "Een lange".
  await ans.editor.gaNaar(id, 9);
  await totDat(() => bram.stand.deelnemers.some((d) => !d.zelf && d.blok === id && d.kolom === 9), 3000, "plek van Ans bij Bram");
  // Ans typt vóór haar cursor; haar cursor schuift mee (zoals in de editor).
  ans.editor.typ(1, "Nog ", 0);
  ans.editor.kolomOp = 13;
  await totDat(() => bram.stand.deelnemers.some((d) => !d.zelf && d.kolom === 13), 3000, "plek schuift mee");
  // De kaart: twee blokken, met lengte en begin.
  await totDat(() => bram.stand.kaart[1]?.lengte === 30, 3000, "kaart bij Bram");
  assert.deepEqual(bram.stand.kaart.map((b) => [b.lengte, b.begin.slice(0, 8)]), [[5, "Titel"], [30, "Nog Een "]]);
  // Ga naar: naar de plek van Ans.
  await bram.sw.gaNaar(id, 13);
  assert.equal(bram.editor.kolomOp, 13);
  await bram.sw.verlaat();
  await ans.sw.verlaat();
});

test("opmaakprofielen: melding bij de ander, en na een vastgelegde versie overnemen", { skip: !MET_DIENST && "oa-samenwerken niet gevonden" }, async () => {
  const object = randomUUID();
  const ans = deelnemer(new GeheugenEditor("libreoffice", ["Nota"]), object, { s: "ans", n: "Ans" });
  await ans.sw.doeMee();
  await totDat(() => ans.stand.fase === "verbonden");
  const gehaald: number[] = [];
  const bram = deelnemer(new GeheugenEditor("libreoffice", []), object, { s: "bram", n: "Bram" }, async (v) => (gehaald.push(v), { inhoud: "v2", formaat: "odt" }));
  await bram.sw.doeMee();
  await totDat(() => bram.stand.fase === "verbonden" && gelijk(ans.editor, bram.editor));
  await wacht(800); // beide hebben hun eerste afdruk
  // Ans wijzigt een opmaakprofiel.
  ans.editor.profielen = "v2";
  await totDat(() => bram.stand.banners.some((b) => b.soort === "stijlen" && /Ans heeft opmaakprofielen gewijzigd/.test(b.tekst)), 4000, "melding bij Bram");
  // Ans legt versie 5 vast: Bram kan de profielen overnemen.
  ans.sw.versieVastgelegd({ versie: 5 });
  await totDat(() => bram.stand.stijlenOvernemen?.versie === 5, 3000, "overnemen bij Bram");
  assert.equal(bram.stand.stijlenOvernemen!.kan, true);
  await bram.sw.neemStijlenOver();
  assert.deepEqual(gehaald, [5]);
  assert.deepEqual(bram.editor.overgenomen, [{ inhoud: "v2", formaat: "odt" }]);
  assert.equal(bram.stand.stijlenOvernemen, null);
  // Overnemen is geen eigen wijziging: Ans krijgt geen melding terug.
  await wacht(800);
  assert.equal(ans.stand.banners.some((b) => b.soort === "stijlen"), false);
  // Een versie zonder gewijzigde profielen: alleen een melding.
  ans.sw.versieVastgelegd({ versie: 6 });
  await totDat(() => bram.stand.banners.some((b) => b.soort === "versie" && /versie 6/.test(b.tekst)), 3000, "versie 6");
  assert.equal(bram.stand.stijlenOvernemen, null);
  await bram.sw.verlaat();
  await ans.sw.verlaat();
});

test("sneller: alleen het blok van de cursor lezen, en meteen tikken bij een wijziging (eigen of van een ander)", { skip: !MET_DIENST && "oa-samenwerken niet gevonden" }, async () => {
  /** Typen bij Ans tot de tekst bij Bram staat, in ms (mediaan van een paar keer). */
  async function meet(meldt: boolean, opties: { tik?: number; actiefTik?: number }) {
    const object = randomUUID();
    const alineas = Array.from({ length: 40 }, (_, i) => `Alinea ${i} met wat tekst`);
    const ea = new GeheugenEditor("libreoffice", alineas);
    const eb = new GeheugenEditor("libreoffice", []);
    for (const e of [ea, eb]) {
      e.meldt = meldt;
      if (!meldt) Object.assign(e, { snelleStand: undefined, leesBlok: undefined, opWijziging: undefined });
    }
    const ans = deelnemer(ea, object, { s: "ans", n: "Ans" }, undefined, opties);
    await ans.sw.doeMee();
    await totDat(() => ans.stand.fase === "verbonden");
    const bram = deelnemer(eb, object, { s: "bram", n: "Bram" }, undefined, opties);
    await bram.sw.doeMee();
    await totDat(() => bram.stand.fase === "verbonden" && gelijk(ea, eb), 5000);
    await wacht(3500); // rustig: buiten het snelle venster
    const tijden: number[] = [];
    for (let k = 0; k < 3; k++) {
      const t0 = performance.now();
      ea.typ(20, `!${k}`);
      await totDat(() => eb.teksten()[20]!.endsWith(`!${k}`), 5000);
      tijden.push(performance.now() - t0);
      await wacht(3500);
    }
    const lb = ea.leesBlokAanroepen;
    const bl = ea.blokkenAanroepen;
    await bram.sw.verlaat();
    await ans.sw.verlaat();
    tijden.sort((x, y) => x - y);
    return { mediaan: Math.round(tijden[1]!), leesBlok: lb, blokken: bl };
  }
  const oud = await meet(false, { tik: 700, actiefTik: 700 });
  const nieuw = await meet(true, {});
  console.log(`  van Ans naar Bram: vroeger ${oud.mediaan} ms (elke 700 ms kijken, hele document); nu ${nieuw.mediaan} ms; Ans las nu ${nieuw.leesBlok}× één blok en ${nieuw.blokken}× het hele document`);
  assert.ok(nieuw.mediaan < 150, `nu ${nieuw.mediaan} ms`);
  assert.ok(nieuw.mediaan < oud.mediaan / 3);
  assert.ok(nieuw.leesBlok >= 3, "het snelle pad werd gebruikt");
});
