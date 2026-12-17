import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { alineaXml, blokVan, leesPakket, naarGedeeld, nieuweAlinea, pakketMet, pasToeOpItems, stukkenVan, zetKenmerken, type Dom, type WAlinea } from "../src/word/ooxml-rtc.js";
import { bewerkingen, type Stuk } from "../src/samenwerken/opmaak.js";

/**
 * De Word-kant van samen bewerken zonder Word: de OOXML van alinea's lezen en
 * bewerken. Het testpakket is een docx uit LibreOffice (test/data), in de vorm
 * die getOoxml() van Word geeft (flat OPC).
 */
const dom = { parser: new DOMParser(), serializer: new XMLSerializer() } as unknown as Dom;
const PAKKET = readFileSync(new URL("./data/rtc-word-pakket.xml", import.meta.url), "utf8");
const alineas = () => leesPakket(PAKKET, dom).alineas as WAlinea[];

test("word: blokken lezen met ankers, stijl, lijst en directe opmaak (niet het lettertype)", () => {
  const a = alineas();
  assert.equal(a.length, 4);
  const b = a.map((x) => blokVan(x, x.ankers[0] ?? null, dom));
  assert.deepEqual(b.map((x) => [x.soort, x.niveau, x.stijl]), [["kop", 1, "kop1"], ["alinea", 0, "standaard"], ["alinea", 0, "standaard"], ["lijst", 1, "standaard"]]);
  assert.ok(b.every((x) => /^[a-z0-9]{8}$/.test(x.id!)));
  assert.deepEqual(b[1]!.stukken, [{ t: "Het " }, { t: "college", a: { b: true } }, { t: " besluit " }, { t: "vandaag", a: { i: true } }, { t: " over de stalling." }]);
  assert.deepEqual(b[2]!.stukken, [{ t: "Kosten in " }, { t: "m", a: { sup: true } }, { t: "2 volgens de " }, { t: "begroting", a: { link: "https://haarlem.nl/begroting" } }, { t: "." }]);
});

test("word: bewerkingen op de runs; lettertype, bladwijzer en pPr blijven", () => {
  const a = alineas()[1]!;
  const oud = stukkenVan(a, dom);
  const nieuw: Stuk[] = [
    { t: "Nu: ", a: { i: true } },
    { t: "het " },
    { t: "college", a: { b: true, link: "https://haarlem.nl/college" } },
    { t: " besluit " },
    { t: "vandaag", a: { u: true } },
    { t: " over de stalling." },
  ];
  const na = pasToeOpItems(a, bewerkingen(oud, nieuw), dom);
  const uit = alineaXml(na);
  assert.deepEqual(uit.links, [{ id: "oaLink1", doel: "https://haarlem.nl/college" }]);
  // Opnieuw lezen (zoals Word het teruggeeft): dezelfde stukken.
  const terug = leesPakket(pakketMet(uit), dom).alineas[0] as WAlinea;
  assert.deepEqual(stukkenVan(terug, dom), nieuw);
  assert.deepEqual(terug.ankers, a.ankers);
  assert.match(uit.xml, /DejaVu Serif[^]*talling/, "het lettertype op 'stalling' staat er nog");
  assert.match(uit.xml, /<w:pStyle w:val="Normal"\/>/);
  assert.match(uit.xml, /<w:bookmarkStart[^>]*w:name="_oa_[a-z0-9]{8}"[^]*<w:bookmarkEnd/);
  assert.match(uit.xml, /<w:hyperlink r:id="oaLink1"><w:r><w:rPr[^>]*><w:rStyle w:val="Hyperlink"\/><w:b\/><\/w:rPr><w:t xml:space="preserve">college<\/w:t><\/w:r><\/w:hyperlink>/);
});

test("word: w:rPr in de volgorde die Word eist, en wat het model niet kent blijft", () => {
  const rPr = `<w:rPr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:rFonts w:ascii="Arial"/><w:color w:val="FF0000"/><w:sz w:val="28"/><w:b/></w:rPr>`;
  const uit = zetKenmerken(rPr, { i: true, u: true, sup: true }, dom);
  const volgorde = [...uit.matchAll(/<w:(\w+)/g)].map((m) => m[1]).filter((n) => n !== "rPr");
  assert.deepEqual(volgorde, ["rFonts", "i", "color", "sz", "u", "vertAlign"]);
  assert.equal(zetKenmerken("", {}, dom), "");
});

test("word: invoegen aan het begin, aan het einde en in een lege alinea; een nieuwe alinea", () => {
  const a = alineas()[0]!;
  const na = pasToeOpItems(a, [{ soort: "erbij", pos: 0, tekst: "Concept: ", a: {} }, { soort: "erbij", pos: 22, tekst: " (2027)", a: { b: true } }], dom);
  const terug = leesPakket(pakketMet(alineaXml(na)), dom).alineas[0] as WAlinea;
  assert.deepEqual(stukkenVan(terug, dom), [{ t: "Concept: Raadsvoorstel" }, { t: " (2027)", a: { b: true } }]);
  // De tekst staat binnen de bladwijzer.
  const xml = alineaXml(na).xml;
  assert.ok(xml.indexOf("bookmarkStart") < xml.indexOf("Concept") && xml.indexOf("(2027)") < xml.indexOf("bookmarkEnd"));
  const leeg = pasToeOpItems(nieuweAlinea("leeg0001", [], dom), [{ soort: "erbij", pos: 0, tekst: "Iets", a: { i: true } }], dom);
  const lx = alineaXml(leeg).xml;
  assert.ok(lx.indexOf("bookmarkStart") < lx.indexOf("Iets") && lx.indexOf("Iets") < lx.indexOf("bookmarkEnd"));
  const nieuw = leesPakket(pakketMet(alineaXml(nieuweAlinea("nieuw001", [{ t: "x" }, { t: "2", a: { sub: true } }], dom))), dom).alineas[0] as WAlinea;
  assert.deepEqual(nieuw.ankers, ["nieuw001"]);
  assert.deepEqual(stukkenVan(nieuw, dom), [{ t: "x" }, { t: "2", a: { sub: true } }]);
});

test("word: gedeelde stijlnamen", () => {
  assert.equal(naarGedeeld("heading 2"), "kop2");
  assert.equal(naarGedeeld("Heading 3"), "kop3");
  assert.equal(naarGedeeld("Normal"), "standaard");
  assert.equal(naarGedeeld("Quote"), "citaat");
  assert.equal(naarGedeeld("Haarlem Tussenkop"), "eigen:Haarlem Tussenkop");
});
