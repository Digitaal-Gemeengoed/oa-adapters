// Pdf-eigenschappen en digitale handtekeningen in de samenwerkomgeving (Nextcloud):
// dezelfde testbestanden en dezelfde uitkomsten als de verkenner in Python.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { unzipSync, strFromU8 } from "fflate";

Object.assign(globalThis, { DOMParser, XMLSerializer });
const b = await import("../src/samenwerk/bestanden.ts");
const DATA = join(import.meta.dirname, "data");
const lees = (n: string) => new Uint8Array(readFileSync(join(DATA, n)));
const map = mkdtempSync(join(tmpdir(), "oa-pdf-"));

/** pyHanko (als dat er is): [intact, geldig, soort wijziging] van de eerste handtekening, of null zonder handtekening. */
function pyhanko(data: Uint8Array): [boolean, boolean, string] | null | undefined {
  const p = join(map, `t${Math.random().toString(36).slice(2)}.pdf`);
  writeFileSync(p, data);
  const code = `
import sys, json, logging
logging.disable(logging.CRITICAL)
from pyhanko.pdf_utils.reader import PdfFileReader
from pyhanko.sign.validation import validate_pdf_signature
from pyhanko_certvalidator import ValidationContext
from pyhanko.sign.general import load_cert_from_pemder
vc = ValidationContext(trust_roots=[load_cert_from_pemder(sys.argv[2])])
s = PdfFileReader(open(sys.argv[1], "rb")).embedded_signatures
if not s: print("null")
else:
    st = validate_pdf_signature(s[0], vc)
    print(json.dumps([st.intact, st.valid, st.modification_level.name]))`;
  try {
    return JSON.parse(execFileSync("python3", ["-c", code, p, join(DATA, "cert.pem")], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
  } catch {
    return undefined; // geen pyHanko
  }
}

test("pdf: eigenschappen lezen, schrijven (incrementeel), met XMP en taal", () => {
  let d = lees("xmp.pdf");
  assert.deepEqual(b.eigenschappen("x.pdf", d), { standaard: { titel: "Oude titel", auteur: "Jan Jansen" }, eigen: { Zaak: "Z-2026-1" } });
  const voor = d;
  d = b.zetStandaard("x.pdf", d, "titel", "Besluit ‘Molenwerf’");
  d = b.zetStandaard("x.pdf", d, "omschrijving", "Over de verkoop");
  d = b.zetStandaard("x.pdf", d, "taal", "nl-NL");
  d = b.zetStandaard("x.pdf", d, "status", "definitief");
  d = b.zetEigen("x.pdf", d, "Informatiecategorie (Woo)", "adviezen");
  d = b.zetEigen("x.pdf", d, b.AFDRUK, JSON.stringify({ identificatie: "abc", versie: 2 }));
  assert.deepEqual(d.subarray(0, voor.length), voor, "de bestaande bytes blijven gelijk");
  const e = b.eigenschappen("x.pdf", d);
  assert.equal(e.standaard.titel, "Besluit ‘Molenwerf’");
  assert.equal(e.standaard.omschrijving, "Over de verkoop");
  assert.equal(e.standaard.taal, "nl-NL");
  assert.equal(e.eigen["Informatiecategorie (Woo)"], "adviezen");
  assert.equal(e.eigen.Status, "definitief");
  assert.equal(b.leesAfdruk("x.pdf", d)?.identificatie, "abc");
  assert.ok(Buffer.from(d).includes(Buffer.from('<rdf:li xml:lang="x-default">Over de verkoop</rdf:li>')), "XMP bijgewerkt");
  d = b.zetEigen("x.pdf", d, "Informatiecategorie (Woo)", null);
  assert.equal(b.eigenschappen("x.pdf", d).eigen["Informatiecategorie (Woo)"], undefined);
  // pypdf leest het ook (als het er is).
  writeFileSync(join(map, "geschreven.pdf"), d);
  try {
    const titel = execFileSync("python3", ["-c", "import sys,pypdf; r=pypdf.PdfReader(sys.argv[1]); print(r.metadata.title, r.xmp_metadata.dc_title['x-default'], r.trailer['/Root']['/Lang'])", join(map, "geschreven.pdf")], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    assert.equal(titel, "Besluit ‘Molenwerf’ Besluit ‘Molenwerf’ nl-NL");
  } catch (err) {
    if ((err as { status?: number }).status === 1 && !String(err).includes("No module")) throw err;
  }
});

test("pdf: ondertekend; eigenschappen houden de handtekening geldig, de taal niet (die blijft weg)", () => {
  let d = lees("ondertekend-xmp.pdf");
  const o = b.ondertekening("x.pdf", d)!;
  assert.deepEqual([o.ondertekend, o.aantal, o.namen, o.blijftGeldig, o.geenWijzigingen], [true, 1, ["Femke de Wit"], true, false]);
  assert.equal(b.ondertekening("x.pdf", lees("gecertificeerd.pdf"))!.geenWijzigingen, true);
  assert.equal(b.ondertekening("x.pdf", lees("xmp.pdf"))!.ondertekend, false);
  d = b.zetStandaard("x.pdf", d, "titel", "Nieuwe titel");
  d = b.zetEigen("x.pdf", d, "Identificatie", "abc");
  d = b.zetStandaard("x.pdf", d, "taal", "nl-NL");
  assert.equal(b.eigenschappen("x.pdf", d).standaard.taal, undefined);
  const h = pyhanko(d);
  if (h !== undefined) assert.deepEqual(h, [true, true, "LTA_UPDATES"]);
  // Verwijderen.
  d = b.zonderOndertekening("x.pdf", d);
  assert.equal(b.ondertekening("x.pdf", d)!.ondertekend, false);
  if (h !== undefined) assert.equal(pyhanko(d), null);
  assert.equal(b.eigenschappen("x.pdf", d).standaard.titel, "Nieuwe titel");
  d = b.zetStandaard("x.pdf", d, "taal", "nl-NL");
  assert.equal(b.eigenschappen("x.pdf", d).standaard.taal, "nl-NL");
});

test("Word en OpenDocument: handtekening herkennen en verwijderen", () => {
  const w = lees("ondertekend.docx");
  const o = b.ondertekening("x.docx", w)!;
  assert.deepEqual([o.formaat, o.ondertekend, o.aantal, o.namen, o.blijftGeldig], ["ooxml", true, 1, ["Femke de Wit"], false]);
  const w2 = b.zonderOndertekening("x.docx", w);
  assert.equal(b.ondertekening("x.docx", w2)!.ondertekend, false);
  const z = unzipSync(w2);
  assert.deepEqual(Object.keys(z).filter((n) => n.startsWith("_xmlsignatures/")), []);
  assert.ok(!strFromU8(z["_rels/.rels"]!).includes("digital-signature"));
  assert.ok(!strFromU8(z["[Content_Types].xml"]!).includes("_xmlsignatures"));
  assert.ok(!strFromU8(z["[Content_Types].xml"]!).includes('Extension="sigs"'));
  assert.equal(b.eigenschappen("x.docx", w2).standaard.titel, "Ondertekend besluit");

  const t = lees("ondertekend.odt");
  assert.deepEqual(b.ondertekening("x.odt", t)!.namen, ["Femke de Wit"]);
  const t2 = b.zonderOndertekening("x.odt", t);
  const zt = unzipSync(t2);
  assert.equal(zt["META-INF/documentsignatures.xml"], undefined);
  assert.ok(!strFromU8(zt["META-INF/manifest.xml"]!).includes("documentsignatures"));
  assert.equal(Object.keys(zt)[0], "mimetype");
  assert.equal(b.ondertekening("x.txt", new Uint8Array()), null);
  assert.equal(b.heeftEigenschappen("x.pdf"), true);
  assert.equal(b.heeftEigenschappen("x.txt"), false);
});

test("pdf uit Python en TypeScript zijn uitwisselbaar", () => {
  // De afdruk die de verkenner (Python) schreef, leest de samenwerkkant ook.
  const p = join(map, "py.pdf");
  writeFileSync(p, lees("xmp.pdf"));
  try {
    execFileSync("python3", ["-c", "import sys; sys.path.insert(0, sys.argv[2]); from oa_verkenner import pdf; pdf.schrijf(sys.argv[1], '{\"identificatie\":\"py-1\"}'); pdf.zet_info(sys.argv[1], {'Title': 'Uit Python'})", p, join(import.meta.dirname, "..", "verkenner-linux")], { stdio: "ignore" });
  } catch {
    return;
  }
  const d = new Uint8Array(readFileSync(p));
  assert.equal(b.leesAfdruk("x.pdf", d)?.identificatie, "py-1");
  assert.equal(b.eigenschappen("x.pdf", d).standaard.titel, "Uit Python");
});
