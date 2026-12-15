# -*- coding: utf-8 -*-
"""Pdf-eigenschappen (Info, XMP, taal) en digitale handtekeningen in pdf, Word en OpenDocument.

De bestanden staan in test/data van oa-adapters; de Nextcloud-kant (TypeScript)
gebruikt dezelfde. Met pyHanko (als dat er is) ook de controle dat een
pdf-handtekening geldig blijft na het schrijven van eigenschappen.
"""
import json
import os
import shutil
import sys
import tempfile
import unittest
import zipfile

HIER = os.path.dirname(__file__)
sys.path.insert(0, os.path.join(HIER, ".."))
from oa_verkenner import bestanden as b  # noqa: E402
from oa_verkenner import pdf  # noqa: E402

DATA = os.path.join(HIER, "..", "..", "test", "data")

try:
    import logging

    from pyhanko.pdf_utils.reader import PdfFileReader
    from pyhanko.sign.general import load_cert_from_pemder
    from pyhanko.sign.validation import validate_pdf_signature
    from pyhanko_certvalidator import ValidationContext

    logging.disable(logging.CRITICAL)
except ImportError:
    PdfFileReader = None


def handtekening(pad):
    """(intact, geldig, soort wijziging) van de eerste handtekening, volgens pyHanko."""
    vc = ValidationContext(trust_roots=[load_cert_from_pemder(os.path.join(DATA, "cert.pem"))])
    with open(pad, "rb") as f:
        s = PdfFileReader(f).embedded_signatures
        if not s:
            return None
        st = validate_pdf_signature(s[0], vc)
        return st.intact, st.valid, st.modification_level.name


class Basis(unittest.TestCase):
    def setUp(self):
        self.map = tempfile.mkdtemp()

    def tearDown(self):
        shutil.rmtree(self.map, ignore_errors=True)

    def kopie(self, naam):
        p = os.path.join(self.map, naam)
        shutil.copy(os.path.join(DATA, naam), p)
        return p


class PdfEigenschappen(Basis):
    def test_lezen_schrijven_en_xmp(self):
        p = self.kopie("xmp.pdf")
        self.assertTrue(b.heeft_eigenschappen(p))
        self.assertEqual(b.lees_standaard(p), {"titel": "Oude titel", "auteur": "Jan Jansen"})
        self.assertEqual(b.lees_eigen(p), {"Zaak": "Z-2026-1"})
        voor = open(p, "rb").read()
        b.zet_standaard(p, "titel", "Besluit ‘Molenwerf’")
        b.zet_standaard(p, "omschrijving", "Over de verkoop")
        b.zet_standaard(p, "taal", "nl-NL")
        b.zet_standaard(p, "status", "definitief")
        b.zet_eigen(p, "Informatiecategorie (Woo)", "adviezen")
        b.zet_afdruk(p, {"identificatie": "abc", "versie": 2})
        na = open(p, "rb").read()
        self.assertTrue(na.startswith(voor), "incrementeel: de bestaande bytes blijven gelijk")
        st = b.lees_standaard(p)
        self.assertEqual((st["titel"], st["omschrijving"], st["onderwerp"], st["taal"]), ("Besluit ‘Molenwerf’", "Over de verkoop", "Over de verkoop", "nl-NL"))
        eigen = b.lees_eigen(p)
        self.assertEqual(eigen["Informatiecategorie (Woo)"], "adviezen")
        self.assertEqual(eigen["Status"], "definitief")
        self.assertEqual(json.loads(eigen["oa-afdruk"])["identificatie"], "abc")
        self.assertEqual(b.lees_afdruk(p)["versie"], 2)
        # De XMP-metadata (die Acrobat en PDF/A-controles lezen) zegt hetzelfde.
        self.assertIn("Besluit ‘Molenwerf’".encode("utf-8"), na)
        self.assertIn(b"<rdf:li xml:lang=\"x-default\">Over de verkoop</rdf:li>", na)
        # Weghalen.
        b.zet_eigen(p, "Informatiecategorie (Woo)", None)
        self.assertNotIn("Informatiecategorie (Woo)", b.lees_eigen(p))


class PdfHandtekening(Basis):
    def test_herkennen(self):
        o = b.ondertekening(self.kopie("ondertekend-xmp.pdf"))
        self.assertEqual((o["ondertekend"], o["aantal"], o["namen"], o["blijftGeldig"], o["geenWijzigingen"]), (True, 1, ["Femke de Wit"], True, False))
        g = b.ondertekening(self.kopie("gecertificeerd.pdf"))
        self.assertTrue(g["geenWijzigingen"])
        self.assertFalse(b.ondertekening(self.kopie("xmp.pdf"))["ondertekend"])

    def test_eigenschappen_houden_de_handtekening_geldig_maar_niet_de_taal(self):
        p = self.kopie("ondertekend-xmp.pdf")
        b.zet_standaard(p, "titel", "Nieuwe titel")
        b.zet_eigen(p, "Identificatie", "abc")
        b.zet_afdruk(p, {"identificatie": "abc", "versie": 1})
        b.zet_standaard(p, "taal", "nl-NL")  # niet in de catalogus: de handtekening gaat voor
        self.assertNotIn("taal", b.lees_standaard(p))
        if PdfFileReader:
            intact, geldig, soort = handtekening(p)
            self.assertTrue(intact and geldig)
            self.assertEqual(soort, "LTA_UPDATES")  # de lichtste soort wijziging: toegestaan

    def test_verwijderen(self):
        p = self.kopie("ondertekend-xmp.pdf")
        b.verwijder_ondertekening(p)
        self.assertFalse(b.ondertekening(p)["ondertekend"])
        if PdfFileReader:
            self.assertIsNone(handtekening(p))
        # Daarna mag ook de taal.
        b.zet_standaard(p, "taal", "nl-NL")
        self.assertEqual(b.lees_standaard(p)["taal"], "nl-NL")


class KantoorHandtekening(Basis):
    def test_word(self):
        p = self.kopie("ondertekend.docx")
        o = b.ondertekening(p)
        self.assertEqual((o["formaat"], o["ondertekend"], o["aantal"], o["namen"], o["blijftGeldig"]), ("ooxml", True, 1, ["Femke de Wit"], False))
        b.verwijder_ondertekening(p)
        self.assertFalse(b.ondertekening(p)["ondertekend"])
        with zipfile.ZipFile(p) as z:
            self.assertFalse([n for n in z.namelist() if n.startswith("_xmlsignatures/")])
            self.assertNotIn(b"digital-signature", z.read("_rels/.rels"))
            ct = z.read("[Content_Types].xml")
            self.assertNotIn(b"_xmlsignatures", ct)
            self.assertNotIn(b'Extension="sigs"', ct)
            self.assertIn(b"Besluit, ondertekend.", z.read("word/document.xml"))
        self.assertEqual(b.lees_standaard(p)["titel"], "Ondertekend besluit")

    def test_opendocument(self):
        p = self.kopie("ondertekend.odt")
        o = b.ondertekening(p)
        self.assertEqual((o["formaat"], o["ondertekend"], o["namen"]), ("odf", True, ["Femke de Wit"]))
        b.verwijder_ondertekening(p)
        self.assertFalse(b.ondertekening(p)["ondertekend"])
        with zipfile.ZipFile(p) as z:
            self.assertNotIn("META-INF/documentsignatures.xml", z.namelist())
            self.assertNotIn(b"documentsignatures", z.read("META-INF/manifest.xml"))
            self.assertEqual(z.namelist()[0], "mimetype")

    def test_niet_ondertekend(self):
        self.assertIsNone(b.ondertekening(os.path.join(self.map, "notitie.txt")))


class Brug(Basis):
    def test_afdruk_alleen_ernaast(self):
        p = self.kopie("ondertekend.docx")
        voor = open(p, "rb").read()
        try:
            waar = b.zet_afdruk(p, {"identificatie": "abc"}, alleen_ernaast=True)
        except b.Fout:
            self.skipTest("geen uitgebreide attributen op dit bestandssysteem")
        self.assertEqual(waar, "attribuut")
        self.assertEqual(open(p, "rb").read(), voor)
        self.assertEqual(b.lees_afdruk(p)["identificatie"], "abc")


if __name__ == "__main__":
    unittest.main()
