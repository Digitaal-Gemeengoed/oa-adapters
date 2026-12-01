# -*- coding: utf-8 -*-
"""De afdruk in een pdf (Info-woordenboek, incrementele update).

Zonder LibreOffice: een kleine pdf wordt hier met de hand gemaakt (klassieke
kruisverwijzingstabel). Met qpdf (als dat er is) ook de varianten met
kruisverwijzingsstromen en objectstromen, en een controle van de structuur.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from oa_verkenner import pdf  # noqa: E402


def maak_pdf(pad, titel="Besluit subsidie"):
    objecten = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        None,
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Title (" + titel.encode("latin-1") + b") /Producer (proef) >>",
    ]
    inhoud = b"BT /F1 12 Tf 20 100 Td (Besluit) Tj ET"
    objecten[3] = b"<< /Length %d >>\nstream\n" % len(inhoud) + inhoud + b"\nendstream"
    data = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = []
    for i, o in enumerate(objecten, 1):
        offsets.append(len(data))
        data += b"%d 0 obj\n" % i + o + b"\nendobj\n"
    xref = len(data)
    data += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objecten) + 1)
    for off in offsets:
        data += b"%010d 00000 n \n" % off
    data += b"trailer\n<< /Size %d /Root 1 0 R /Info 6 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objecten) + 1, xref)
    with open(pad, "wb") as f:
        f.write(data)


class PdfTest(unittest.TestCase):
    def setUp(self):
        self.map = tempfile.mkdtemp()
        self.pad = os.path.join(self.map, "besluit.pdf")
        maak_pdf(self.pad)

    def tearDown(self):
        shutil.rmtree(self.map, ignore_errors=True)

    def varianten(self):
        yield "klassiek", self.pad
        if shutil.which("qpdf"):
            for naam, opties in (("stroom", ["--object-streams=generate"]), ("lineair", ["--linearize"])):
                q = os.path.join(self.map, naam + ".pdf")
                subprocess.run(["qpdf"] + opties + [self.pad, q], check=True)
                yield naam, q

    def test_schrijven_en_lezen(self):
        for naam, p in self.varianten():
            for herschrijf in (False, True):
                with self.subTest(variant=naam, herschrijf=herschrijf):
                    q = os.path.join(self.map, "w-%s-%s.pdf" % (naam, herschrijf))
                    shutil.copy(p, q)
                    with open(q, "rb") as f:
                        voor = f.read()
                    self.assertIsNone(pdf.lees(q))
                    a = {"identificatie": "0b9d2c1e-2222", "versie": 1, "titel": "Één besluit"}
                    pdf.schrijf(q, json.dumps(a, ensure_ascii=False), herschrijf=herschrijf)
                    self.assertEqual(json.loads(pdf.lees(q)), a)
                    with open(q, "rb") as f:
                        self.assertTrue(f.read().startswith(voor), "de bestaande bytes blijven gelijk")
                    pdf.schrijf(q, json.dumps(dict(a, versie=2)), herschrijf=herschrijf)
                    self.assertEqual(json.loads(pdf.lees(q))["versie"], 2)
                    # De titel blijft in het nieuwe Info-woordenboek.
                    s = pdf.Structuur(open(q, "rb").read())
                    info = s.object_tekst(pdf._ref(s.trailer, rb"/Info")[0])
                    self.assertIn(b"/Title", info)
                    self.assertEqual(info.count(pdf.SLEUTEL), 1)
                    if shutil.which("qpdf"):
                        r = subprocess.run(["qpdf", "--check", q], capture_output=True, text=True)
                        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_alleen_staart_bij_grote_pdf(self):
        p = os.path.join(self.map, "groot.pdf")
        shutil.copy(self.pad, p)
        pdf.schrijf(p, json.dumps({"identificatie": "x"}))
        self.assertEqual(json.loads(pdf.lees(p, alleen_staart=True))["identificatie"], "x")

    def test_versleuteld_weigert(self):
        if not shutil.which("qpdf"):
            self.skipTest("qpdf ontbreekt")
        q = os.path.join(self.map, "slot.pdf")
        subprocess.run(["qpdf", "--encrypt", "a", "b", "256", "--", self.pad, q], check=True)
        with self.assertRaises(pdf.PdfFout):
            pdf.schrijf(q, json.dumps({"identificatie": "x"}))


if __name__ == "__main__":
    unittest.main()
