// De bestandslaag op bytes (Nextcloud, straks SharePoint): dezelfde regels als
// de verkenner in Python. Met @xmldom/xmldom als DOMParser (zoals de browser).
import { test } from "node:test";
import assert from "node:assert/strict";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

Object.assign(globalThis, { DOMParser, XMLSerializer });
const b = await import("../src/samenwerk/bestanden.ts");

function docx(metCustom = false): Uint8Array {
  const delen: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
    "_rels/.rels": strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    "docProps/core.xml": strToU8('<?xml version="1.0"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Besluit Woo-verzoek</dc:title></cp:coreProperties>'),
    "word/document.xml": strToU8(
      '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Besluit</w:t></w:r></w:p><w:p><w:r><w:t>Het college </w:t></w:r><w:r><w:t>besluit &amp; zo.</w:t></w:r></w:p></w:body></w:document>',
    ),
  };
  if (metCustom)
    delen["docProps/custom.xml"] = strToU8(
      '<?xml version="1.0"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="2" name="zaak"><vt:lpwstr>Z-1</vt:lpwstr></property></Properties>',
    );
  return zipSync(delen);
}

function odt(): Uint8Array {
  return zipSync({
    mimetype: [strToU8("application/vnd.oasis.opendocument.text"), { level: 0 }],
    "content.xml": strToU8(
      '<?xml version="1.0"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><office:body><office:text><text:h text:outline-level="2">Aanvraag</text:h><text:p>Duinweg <text:span>2</text:span></text:p></office:text></office:body></office:document-content>',
    ),
    "meta.xml": strToU8(
      '<?xml version="1.0"?><office:document-meta xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><office:meta><dc:title>Aanvraag</dc:title><meta:keyword>bouw</meta:keyword><meta:keyword>Duinweg</meta:keyword></office:meta></office:document-meta>',
    ),
  });
}

test("soort, formaat en mediatype", () => {
  assert.equal(b.soort("a.DOCX"), "ooxml");
  assert.equal(b.soort("a.ods"), "odf");
  assert.equal(b.soort("a.md"), "tekst");
  assert.equal(b.soort("a.pdf"), "pdf");
  assert.equal(b.soort("a.png"), "overig");
  assert.equal(b.soort("map", true), "map");
  assert.equal(b.formaat("a.docm"), "docx");
  assert.equal(b.formaat("a.txt"), "tekst");
  assert.equal(b.mediatype("a.odt"), "application/vnd.oasis.opendocument.text");
});

test("docx: html, eigenschappen, afdruk erin en eruit", async () => {
  const d = docx();
  const html = await b.inhoudHtml("besluit.docx", d);
  assert.match(html, /<title>Besluit Woo-verzoek<\/title>/);
  assert.match(html, /<h1>Besluit<\/h1><p>Het college besluit &amp; zo.<\/p>/);
  assert.deepEqual(b.eigenschappen("besluit.docx", d), { standaard: { titel: "Besluit Woo-verzoek" }, eigen: {} });
  assert.equal(b.leesAfdruk("besluit.docx", d), null);

  const a = { identificatie: "28b53af9-fd80-4928-8a2f-92108eddc399", versie: 1, objecttype: "document" };
  const met = b.zetEigen("besluit.docx", d, b.AFDRUK, b.afdrukTekst(a));
  assert.deepEqual(b.leesAfdruk("besluit.docx", met), a);
  const delen = unzipSync(met);
  assert.match(strFromU8(delen["[Content_Types].xml"]!), /PartName="\/docProps\/custom.xml"/);
  assert.match(strFromU8(delen["_rels/.rels"]!), /Target="docProps\/custom.xml"/);
  assert.match(strFromU8(delen["docProps/custom.xml"]!), /<property fmtid="\{D5CDD505-2E9C-101B-9397-08002B2CF9AE\}" pid="2" name="oa-afdruk"><vt:lpwstr>/);
  assert.match(strFromU8(delen["word/document.xml"]!), /besluit &amp; zo/, "de rest blijft");

  const weer = b.zetEigen("besluit.docx", met, b.AFDRUK, null);
  assert.equal(b.leesAfdruk("besluit.docx", weer), null);
});

test("docx met eigen eigenschappen: een nieuwe erbij krijgt het volgende pid", () => {
  const d = b.zetEigen("x.docx", docx(true), "dossier", "D-7");
  assert.deepEqual(b.eigenschappen("x.docx", d).eigen, { zaak: "Z-1", dossier: "D-7" });
  assert.match(strFromU8(unzipSync(d)["docProps/custom.xml"]!), /pid="3" name="dossier"/);
});

test("standaardeigenschappen in docx en odt", () => {
  let d = b.zetStandaard("x.docx", docx(), "onderwerp", "Woo");
  d = b.zetStandaard("x.docx", d, "titel", "");
  assert.deepEqual(b.eigenschappen("x.docx", d).standaard, { onderwerp: "Woo" });
  let o = b.zetStandaard("a.odt", odt(), "trefwoorden", "bouw, vergunning");
  assert.deepEqual(b.eigenschappen("a.odt", o).standaard, { titel: "Aanvraag", trefwoorden: "bouw, vergunning" });
  assert.throws(() => b.zetStandaard("a.odt", o, "categorie", "x"), /kent de eigenschap categorie niet/);
  o = b.zetStandaard("a.odt", o, "titel", "Nieuwe titel");
  assert.equal(b.eigenschappen("a.odt", o).standaard.titel, "Nieuwe titel");
});

test("odt: html en afdruk; mimetype blijft eerst en ongecomprimeerd", async () => {
  const o = odt();
  assert.match(await b.inhoudHtml("a.odt", o), /<h2>Aanvraag<\/h2><p>Duinweg 2<\/p>/);
  const a = { identificatie: "a0662494-9b12-4103-bd81-9e0f40327fe7" };
  const met = b.zetEigen("a.odt", o, b.AFDRUK, b.afdrukTekst(a));
  assert.deepEqual(b.leesAfdruk("a.odt", met), a);
  // Het eerste lokale bestand in de zip: "mimetype", methode 0 (opgeslagen).
  const v = new DataView(met.buffer, met.byteOffset);
  assert.equal(v.getUint32(0, true), 0x04034b50);
  assert.equal(v.getUint16(8, true), 0, "methode: opgeslagen");
  assert.equal(strFromU8(met.subarray(30, 30 + v.getUint16(26, true))), "mimetype");
});

test("platte tekst, pdf zonder lezer, en een kapot bestand", async () => {
  assert.match(await b.inhoudHtml("memo.txt", strToU8("Eerste alinea.\n\nTweede <b>.")), /<p>Eerste alinea.<\/p><p>Tweede &lt;b&gt;.<\/p>/);
  assert.match(await b.inhoudHtml("a.pdf", strToU8("%PDF")), /<body><\/body>/);
  assert.match(await b.inhoudHtml("a.pdf", strToU8("%PDF"), async () => "Uit de pdf.\n\nNog wat."), /<p>Uit de pdf.<\/p><p>Nog wat.<\/p>/);
  assert.throws(() => b.eigenschappen("x.docx", strToU8("geen zip")), /beschadigd/);
  assert.equal(b.leesAfdruk("x.docx", strToU8("geen zip")), null);
  assert.equal(b.leesAfdrukTekst('{"identificatie":""}'), null);
});

test("base64 en sha256", async () => {
  assert.equal(b.base64(strToU8("OA")), "T0E=");
  assert.equal(await b.sha256(strToU8("abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

// ---------------------------------------------------------------------------
// De brug op een nagebootste omgeving (zoals de app in Nextcloud)
// ---------------------------------------------------------------------------

const { BrugSamenwerk } = await import("../src/samenwerk/brug.ts");
type Item = import("../src/samenwerk/brug.ts").BronItem;

function nepBron(items: Item[], bestanden: Record<string, Uint8Array>) {
  const log: string[] = [];
  const bron = {
    log,
    bestanden,
    async selectie() {
      return { programma: "Nextcloud 33.0.11 (Bestanden)", os: "Linux", items };
    },
    async lees(id: string) {
      log.push(`lees ${id}`);
      return bestanden[id]!;
    },
    async schrijf(id: string, data: Uint8Array) {
      log.push(`schrijf ${id}`);
      bestanden[id] = data;
    },
    async zetMetadata(id: string, sleutel: string, waarde: string | null) {
      log.push(`metadata ${id} ${sleutel} ${waarde === null ? "weg" : "gezet"}`);
      const i = items.find((x) => x.id === id)!;
      (i.metadata as Record<string, unknown>)[sleutel] = waarde;
    },
    async inhoud(id: string) {
      return items.filter((x) => x.map.endsWith(items.find((y) => y.id === id)!.naam) && x.id !== id);
    },
    async mapVan() {
      return { identificatie: "d0551e00-0000-4000-8000-000000000001", naam: "Bouw Duinweg 2" };
    },
    async verwijder(id: string) {
      log.push(`verwijder ${id}`);
    },
    async tonen() {},
    async openen(id: string) {
      log.push(`openen ${id}`);
    },
  };
  return bron;
}

const item = (id: string, naam: string, isMap = false, metadata: Item["metadata"] = {}): Item => ({ id, naam, map: isMap ? "/" : "/Bouw Duinweg 2", isMap, grootte: 10, gewijzigd: 0, schrijfbaar: true, metadata });

test("brug: status zoals de verkenner, met de afdruk uit de metadata", async () => {
  const a = JSON.stringify({ identificatie: "a0662494-9b12-4103-bd81-9e0f40327fe7", versie: 2, objecttype: "document" });
  const bron = nepBron([item("1", "Bouw Duinweg 2", true), item("2", "aanvraag.odt", false, { afdruk: a, kenmerken: '{"classificatie":"11.1.6 Verleend","legalHold":true}' }), item("3", "advies.txt")], { "2": odt(), "3": strToU8("Advies") });
  const brug = new BrugSamenwerk(bron);
  const s = (await brug.vraag("GET", "/status", null)).lichaam as { programma: string; ingebed: boolean; bestanden: { soort: string; kenmerken: Record<string, unknown> }[] };
  assert.equal(s.programma, "Nextcloud 33.0.11 (Bestanden)");
  assert.equal(s.ingebed, true);
  assert.deepEqual(s.bestanden.map((b) => b.soort), ["map", "odf", "tekst"]);
  assert.deepEqual(s.bestanden[1]!.kenmerken, { classificatie: "11.1.6 Verleend", legalHold: true, identificatie: "a0662494-9b12-4103-bd81-9e0f40327fe7", objecttype: "document", versie: 2 });
  assert.deepEqual(s.bestanden[2]!.kenmerken, {});
  assert.deepEqual(bron.log, [], "voor de lijst wordt geen bestand gelezen");
  const m = (await brug.vraag("GET", "/bestand/1/mapinhoud", null)).lichaam as { inhoud: unknown[] };
  assert.deepEqual(m.inhoud, [{ naam: "aanvraag.odt", identificatie: "a0662494-9b12-4103-bd81-9e0f40327fe7" }, { naam: "advies.txt" }]);
  assert.deepEqual((await brug.vraag("GET", "/bestand/2/map", null)).lichaam, { map: { identificatie: "d0551e00-0000-4000-8000-000000000001", naam: "Bouw Duinweg 2" } });
  assert.equal((await brug.vraag("GET", "/bestand/9", null)).status, 404);
});

test("brug: vastleggen schrijft de afdruk in de metadata en, bij kantoorbestanden, in één keer in het bestand", async () => {
  const bron = nepBron([item("2", "besluit.docx"), item("3", "memo.txt")], { "2": docx(), "3": strToU8("memo") });
  const brug = new BrugSamenwerk(bron);
  await brug.vraag("GET", "/status", null);
  const data = (await brug.vraag("GET", "/bestand/2/data", null)).lichaam as { formaat: string; mediaType: string; sha256: string };
  assert.equal(data.formaat, "docx");
  const afdruk = { identificatie: "b3796e48-a115-49d6-9aad-9f0606581405", versie: 1, objecttype: "document" };
  assert.deepEqual((await brug.vraag("PUT", "/bestand/2/afdruk", { afdruk })).lichaam, { waar: "bestand" });
  await brug.vraag("PUT", "/bestand/2/eigenschap", { naam: "zaak", waarde: "Z-9" });
  await brug.vraag("PUT", "/bestand/2/eigenschap", { naam: "titel", waarde: "Nieuwe titel", standaard: true });
  // Nog in de werkkopie: het paneel ziet de wijziging al, de omgeving nog niet.
  assert.equal(((await brug.vraag("GET", "/bestand/2/eigenschappen", null)).lichaam as { eigen: Record<string, string> }).eigen.zaak, "Z-9");
  assert.ok(!bron.log.includes("schrijf 2"));
  assert.deepEqual(((await brug.vraag("GET", "/bestand/2", null)).lichaam as { opslaan: unknown }).opslaan, { wacht: true });
  await brug.spoel();
  assert.deepEqual(bron.log.filter((r) => r.startsWith("schrijf")), ["schrijf 2"], "drie wijzigingen, één versie");
  assert.deepEqual(b.leesAfdruk("besluit.docx", bron.bestanden["2"]!), afdruk);
  assert.equal(b.eigenschappen("besluit.docx", bron.bestanden["2"]!).standaard.titel, "Nieuwe titel");
  assert.deepEqual(bron.log.filter((r) => r.startsWith("metadata")), ["metadata 2 afdruk gezet"]);
  // Platte tekst: alleen de metadata.
  assert.deepEqual((await brug.vraag("PUT", "/bestand/3/afdruk", { afdruk: { identificatie: "25f7ef89-a188-4922-b8ca-78d41210c418" } })).lichaam, { waar: "attribuut" });
  assert.ok(!bron.log.includes("schrijf 3"));
});

test("brug: een kopie met de afdruk in het bestand maar zonder metadata wordt herkend en aangevuld", async () => {
  const afdruk = { identificatie: "da7b0c0c-bca5-4c7b-97e7-5cacedca6663", versie: 1 };
  const bron = nepBron([item("2", "besluit.docx")], { "2": b.zetEigen("besluit.docx", docx(), b.AFDRUK, JSON.stringify(afdruk)) });
  const brug = new BrugSamenwerk(bron);
  await brug.vraag("GET", "/status", null);
  const i = (await brug.vraag("GET", "/bestand/2", null)).lichaam as { kenmerken: Record<string, unknown> };
  assert.equal(i.kenmerken.identificatie, afdruk.identificatie);
  assert.deepEqual(bron.log, ["lees 2", "metadata 2 afdruk gezet"]);
});

test("brug: kenmerken, een map vastleggen en weer loslaten, alleen lezen", async () => {
  const items = [item("1", "Bouw Duinweg 2", true), { ...item("2", "advies.txt"), schrijfbaar: false }];
  const bron = nepBron(items, { "2": strToU8("x") });
  const brug = new BrugSamenwerk(bron);
  await brug.vraag("GET", "/status", null);
  assert.deepEqual((await brug.vraag("PUT", "/bestand/1/afdruk", { afdruk: { identificatie: "d0551e00-0000-4000-8000-000000000001", objecttype: "dossier" } })).lichaam, { waar: "map" });
  const k = (await brug.vraag("PUT", "/bestand/1/kenmerken", { aggregatie: "dossier", legalHold: true, onzin: 1, status: "" })).lichaam as { kenmerken: Record<string, unknown> };
  assert.deepEqual(k.kenmerken, { aggregatie: "dossier", legalHold: true, identificatie: "d0551e00-0000-4000-8000-000000000001", objecttype: "dossier" });
  assert.equal(items[0]!.metadata.kenmerken, '{"legalHold":true,"aggregatie":"dossier"}');
  await brug.vraag("DELETE", "/bestand/1", null);
  assert.deepEqual(items[0]!.metadata, {});
  assert.equal((await brug.vraag("PUT", "/bestand/2/afdruk", { afdruk: { identificatie: "x" } })).status, 403);
  assert.equal((await brug.vraag("PUT", "/bestand/2/kenmerken", { status: "x" })).status, 200, "kenmerken van een bestand dat je niet mag wijzigen: niets, geen fout");
});
