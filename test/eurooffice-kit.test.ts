/**
 * De kit van de Euro-Office-plugin (eurooffice-plugin/pakket/kit.js en
 * kit-rtc.js) tegen een nagebootste editor (eurooffice-nep.ts). Toetst de
 * logica; de echte editor is in deze toetsen niet beschikbaar.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { bewerkingen, type Stuk } from "../src/samenwerken/opmaak.js";
import type { RtcBlok } from "../src/samenwerken/adapter.js";
import { laadKit, Link, NepEditor, Run, Sdt } from "./eurooffice-nep.js";

function voorbeeld() {
  const ed = new NepEditor();
  ed.alinea([["Inleiding"]], "Heading 1");
  ed.alinea([["Dit is "], ["vet", { Bold: true }], [" en een "], ["link", {}, "https://voorbeeld.nl"], ["."]]);
  ed.alinea([["Rood", { Color: "FF0000" }], [" blijft rood."]]);
  return ed;
}

test("ankers leggen: verborgen bladwijzers, blokken met stijl en stukken", () => {
  const ed = voorbeeld();
  const { rtc } = laadKit(ed);
  const b = rtc("ankers-leggen") as RtcBlok[];
  assert.equal(b.length, 3);
  assert.ok(b.every((x) => /^[a-z0-9]{8}$/.test(String(x.id))));
  assert.deepEqual(
    b.map((x) => [x.soort, x.niveau, x.stijl]),
    [
      ["kop", 1, "kop1"],
      ["alinea", 0, "standaard"],
      ["alinea", 0, "standaard"],
    ],
  );
  assert.equal(b[1].tekst, "Dit is vet en een link.");
  assert.deepEqual(b[1].stukken, [{ t: "Dit is " }, { t: "vet", a: { b: true } }, { t: " en een " }, { t: "link", a: { link: "https://voorbeeld.nl" } }, { t: "." }]);
  // Opnieuw lezen: dezelfde ankers, geen nieuwe.
  const weer = rtc("blokken") as RtcBlok[];
  assert.deepEqual(
    weer.map((x) => x.id),
    b.map((x) => x.id),
  );
  assert.equal(ed.bladwijzers().length, 3);
  assert.ok(ed.bladwijzers().every(([m]) => m.naam.startsWith("_oa_")));
});

test("pas toe: weg, erbij en opmaak; andere opmaak (kleur) blijft, anker blijft", () => {
  const ed = voorbeeld();
  const { rtc } = laadKit(ed);
  const [, , c] = rtc("ankers-leggen") as RtcBlok[];
  // "Rood blijft rood." → "Rood blijft echt rood." met "echt" vet
  rtc("pas-toe", { id: c.id, bewerkingen: [{ soort: "erbij", pos: 12, tekst: "echt ", a: { b: true } }], blok: c });
  const na = rtc("blok", { id: c.id }) as RtcBlok;
  assert.equal(na.tekst, "Rood blijft echt rood.");
  assert.deepEqual(na.stukken, [{ t: "Rood blijft " }, { t: "echt ", a: { b: true } }, { t: "rood." }]);
  const al = ed.alineas()[2];
  const rood = al.inhoud.find((x): x is Run => x instanceof Run && x.tekst.startsWith("Rood"));
  assert.equal(rood?.pr.Color, "FF0000", "kleur van het eerste stuk blijft");
  // weg en opmaak
  rtc("pas-toe", {
    id: c.id,
    bewerkingen: [
      { soort: "weg", pos: 0, n: 5 },
      { soort: "opmaak", pos: 0, n: 6, a: { i: true } },
    ],
    blok: c,
  });
  const na2 = rtc("blok", { id: c.id }) as RtcBlok;
  assert.equal(na2.tekst, "blijft echt rood.");
  assert.deepEqual(na2.stukken?.[0], { t: "blijft", a: { i: true } });
  assert.equal(ed.bladwijzers().filter(([m]) => m.naam === `_oa_${c.id}`).length, 1);
});

test("pas toe volgt de bewerkingen van opmaak.ts (willekeurige gevallen)", () => {
  const varianten: Stuk[][] = [
    [{ t: "Een korte zin." }],
    [{ t: "Een " }, { t: "korte", a: { b: true } }, { t: " zin." }],
    [{ t: "Een korte " }, { t: "zin", a: { link: "https://x.nl" } }, { t: "." }],
    [{ t: "Andere tekst", a: { u: true } }, { t: " met H" }, { t: "2", a: { sub: true } }, { t: "O." }],
    [{ t: "" }],
    [{ t: "x", a: { sup: true } }],
  ];
  for (const oud of varianten) {
    for (const nieuw of varianten) {
      const ed = new NepEditor();
      ed.alinea(oud.filter((s) => s.t).map((s) => [s.t, { Bold: s.a?.b, Underline: s.a?.u, VertAlign: s.a?.sup ? 1 : s.a?.sub ? 2 : undefined }, s.a?.link]));
      const { rtc } = laadKit(ed);
      const [b] = rtc("ankers-leggen") as RtcBlok[];
      const blok = { ...b, id: String(b.id), tekst: nieuw.map((s) => s.t).join(""), stukken: nieuw };
      rtc("pas-toe", { id: b.id, bewerkingen: bewerkingen(b.stukken ?? [{ t: b.tekst }], nieuw), blok });
      const na = rtc("blok", { id: b.id }) as RtcBlok;
      assert.equal(na.tekst, blok.tekst, JSON.stringify({ oud, nieuw }));
      const norm = (s: Stuk[]) => s.filter((x) => x.t).map((x) => ({ t: x.t, a: x.a ?? {} }));
      const samen = (s: Stuk[]) => {
        const u: { t: string; a: object }[] = [];
        for (const x of norm(s)) {
          const v = u.at(-1);
          if (v && JSON.stringify(v.a) === JSON.stringify(x.a)) v.t += x.t;
          else u.push({ ...x });
        }
        return u;
      };
      assert.deepEqual(samen(na.stukken ?? []), samen(nieuw), JSON.stringify({ oud, nieuw }));
    }
  }
});

test("schrijf blok, voeg in (na en vooraan) en verwijder", () => {
  const ed = voorbeeld();
  const { rtc } = laadKit(ed);
  const [kop, b] = rtc("ankers-leggen") as RtcBlok[];
  const r = rtc("schrijf-blok", { id: b.id, soort: "kop", niveau: 2, stijl: "kop2", tekst: "Nieuwe kop", stukken: [{ t: "Nieuwe " }, { t: "kop", a: { i: true } }] }) as { hersteld: boolean };
  assert.equal(r.hersteld, true, "anker opnieuw gelegd na het herschrijven");
  let lijst = rtc("blokken") as RtcBlok[];
  assert.deepEqual([lijst[1].id, lijst[1].stijl, lijst[1].soort, lijst[1].niveau, lijst[1].tekst], [b.id, "kop2", "kop", 2, "Nieuwe kop"]);

  rtc("voeg-in", { na: kop.id, blok: { id: "nieuwtje", soort: "alinea", niveau: 0, stijl: "citaat", tekst: "Een citaat" } });
  rtc("voeg-in", { na: null, blok: { id: "vooraan1", soort: "alinea", niveau: 0, stijl: "standaard", tekst: "" } });
  lijst = rtc("blokken") as RtcBlok[];
  assert.deepEqual(
    lijst.map((x) => [x.id, x.stijl, x.tekst]),
    [
      ["vooraan1", "standaard", ""],
      [kop.id, "kop1", "Inleiding"],
      ["nieuwtje", "citaat", "Een citaat"],
      [b.id, "kop2", "Nieuwe kop"],
      [lijst[4].id, "standaard", "Rood blijft rood."],
    ],
  );
  rtc("verwijder", { id: "nieuwtje" });
  rtc("verwijder", { id: "vooraan1" });
  lijst = rtc("blokken") as RtcBlok[];
  assert.deepEqual(
    lijst.map((x) => x.id),
    [kop.id, b.id, lijst[2].id],
  );
});

test("grendels: besturingselement om de alinea; schrijven met grendel; cursor blijft staan", () => {
  const ed = voorbeeld();
  const { rtc } = laadKit(ed);
  const [, b] = rtc("ankers-leggen") as RtcBlok[];
  const run = ed.alineas()[2].inhoud[0] as Run;
  ed.cursor = { run, pos: 3 };
  assert.deepEqual(rtc("vergrendel", { id: b.id, wie: "Anna" }), { al: false, door: "Anna" });
  assert.deepEqual(ed.cursor, { run, pos: 3 }, "de cursor van de gebruiker verspringt niet");
  assert.deepEqual(rtc("vergrendel", { id: b.id, wie: "Anna" }), { al: true });
  assert.deepEqual(rtc("grendels"), [b.id]);
  const sdt = ed.lichaam.inhoud[1] as Sdt;
  assert.ok(sdt instanceof Sdt);
  assert.deepEqual([sdt.tag, sdt.alias, sdt.lock], [`oa-grendel:${b.id}`, "Anna typt hier", "sdtContentLocked"]);
  // Nog steeds te lezen en te schrijven
  assert.equal((rtc("blokken") as RtcBlok[]).length, 3);
  rtc("pas-toe", { id: b.id, bewerkingen: [{ soort: "erbij", pos: 0, tekst: "Zie: " }], blok: b });
  assert.equal((rtc("blok", { id: b.id }) as RtcBlok).tekst, "Zie: Dit is vet en een link.");
  assert.equal(sdt.lock, "sdtContentLocked", "weer dicht na het schrijven");
  // Invoegen na een vergrendelde alinea komt buiten de grendel
  rtc("voeg-in", { na: b.id, blok: { id: "erna", soort: "alinea", niveau: 0, stijl: "standaard", tekst: "Erna" } });
  assert.equal(sdt.inhoud.length, 1);
  assert.deepEqual(
    (rtc("blokken") as RtcBlok[]).map((x) => x.tekst),
    ["Inleiding", "Zie: Dit is vet en een link.", "Erna", "Rood blijft rood."],
  );
  rtc("ruim-op");
  assert.deepEqual(rtc("grendels"), []);
  assert.ok(ed.lichaam.inhoud.every((x) => !(x instanceof Sdt)));
});

test("cursor, ga naar en snelle stand", () => {
  const ed = voorbeeld();
  const { rtc } = laadKit(ed);
  const [, b] = rtc("ankers-leggen") as RtcBlok[];
  rtc("ga-naar", { id: b.id, kolom: 9 }); // "Dit is ve|t"
  assert.deepEqual(rtc("cursor"), { id: b.id, kolom: 9 });
  rtc("ga-naar", { id: b.id, kolom: 19 }); // in de link
  assert.deepEqual(rtc("cursor"), { id: b.id, kolom: 19 });
  ed.geschiedenis.Index = 4;
  const s = rtc("snelle-stand") as { aantal: number; cursor: unknown; teller: number };
  assert.deepEqual([s.aantal, s.teller], [3, 400000]);
  assert.match(String(rtc("stijl-afdruk")), /^[0-9a-f]{8}:7$/);
});

test("kit: blokken, kopniveau zetten en eigenschappen", () => {
  const ed = voorbeeld();
  const { kit } = laadKit(ed);
  const blokken = kit("blokken") as { niveau: number; tekst: string; inline?: { soort: string; href?: string }[] }[];
  assert.deepEqual(
    blokken.map((x) => [x.niveau, x.tekst]),
    [
      [1, "Inleiding"],
      [0, "Dit is vet en een link."],
      [0, "Rood blijft rood."],
    ],
  );
  assert.deepEqual(blokken[1].inline, [{ soort: "link", tekst: "link", href: "https://voorbeeld.nl", index: 0 }]);
  kit("opdracht", { soort: "niveau", alinea: 2, niveau: 2, tekst: "Rood blijft rood." });
  assert.equal(ed.alineas()[2].stijl, "Heading 2");
  assert.throws(() => kit("opdracht", { soort: "niveau", alinea: 2, niveau: 2, tekst: "iets anders" }), /gewijzigd/);
  kit("schrijf-eigenschap", { naam: "oa-object", waarde: "123" });
  kit("schrijf-eigenschap", { naam: "Afdeling", waarde: "Burgerzaken" });
  assert.equal(kit("eigenschap", { naam: "oa-object" }), "123");
  kit("standaardeigenschap", { naam: "titel", waarde: "Notitie" });
  assert.deepEqual(kit("eigenschappen"), { standaard: { titel: "Notitie" }, eigen: { Afdeling: "Burgerzaken" } });
  kit("opdracht", { soort: "linktekst", alinea: 1, link: 0, tekst: "deze site", href: "https://voorbeeld.nl", alineatekst: "Dit is vet en een link." });
  assert.equal((ed.alineas()[1].inhoud.find((x) => x instanceof Link) as Link).runs[0].tekst, "deze site");
});
