# -*- coding: utf-8 -*-
"""Afdruk, eigenschappen, inhoud en kenmerken op echte bestanden.

De bestanden maakt LibreOffice (docx, odt, xlsx, ods, pdf); na het schrijven
met oa_verkenner leest LibreOffice ze opnieuw, zodat vaststaat dat een
editor de afdruk en de eigenschappen herkent. Nodig: LibreOffice met een
luisterende instantie op poort 2002 (zoals de tests van de extensie), en
Python met uno.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from oa_verkenner import bestanden as b  # noqa: E402

import uno  # noqa: E402
from com.sun.star.beans import PropertyValue  # noqa: E402

BRON = """<html><head><meta charset="utf-8"><title>Besluit subsidie</title></head><body>
<h1>Besluit subsidie Wijkfonds</h1><p>Geachte heer De Vries,</p><h2>Overwegingen</h2><p>Het college besluit de subsidie toe te kennen.</p>
</body></html>"""


def p(naam, waarde):
    x = PropertyValue()
    x.Name = naam
    x.Value = waarde
    return x


def verbind():
    lokaal = uno.getComponentContext()
    resolver = lokaal.ServiceManager.createInstanceWithContext("com.sun.star.bridge.UnoUrlResolver", lokaal)
    for _ in range(60):
        try:
            return resolver.resolve("uno:socket,host=127.0.0.1,port=2002;urp;StarOffice.ComponentContext")
        except Exception:
            time.sleep(0.5)
    raise RuntimeError("LibreOffice niet bereikbaar op poort 2002")


class Bestanden(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.ctx = verbind()
        cls.desktop = cls.ctx.ServiceManager.createInstanceWithContext("com.sun.star.frame.Desktop", cls.ctx)
        cls.map = tempfile.mkdtemp(prefix="oa-verkenner-")
        html_pad = os.path.join(cls.map, "bron.html")
        with open(html_pad, "w", encoding="utf-8") as f:
            f.write(BRON)
        cls.bron = {}
        for ext, filter_ in (("docx", "MS Word 2007 XML"), ("odt", "writer8"), ("pdf", "writer_pdf_Export")):
            doc = cls.desktop.loadComponentFromURL(uno.systemPathToFileUrl(html_pad), "_blank", 0, (p("Hidden", True),))
            doel = os.path.join(cls.map, "besluit.%s" % ext)
            doc.storeToURL(uno.systemPathToFileUrl(doel), (p("FilterName", filter_),))
            doc.close(True)
            cls.bron[ext] = doel
        for ext, filter_ in (("xlsx", "Calc MS Excel 2007 XML"), ("ods", "calc8")):
            doc = cls.desktop.loadComponentFromURL("private:factory/scalc", "_blank", 0, (p("Hidden", True),))
            doc.Sheets.getByIndex(0).getCellByPosition(0, 0).setString("Begroting 2027")
            doel = os.path.join(cls.map, "begroting.%s" % ext)
            doc.storeToURL(uno.systemPathToFileUrl(doel), (p("FilterName", filter_),))
            doc.close(True)
            cls.bron[ext] = doel

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.map, ignore_errors=True)

    def kopie(self, ext):
        d = os.path.join(self.map, "kopie-%s-%s.%s" % (self._testMethodName, time.time_ns(), ext))
        shutil.copy2(self.bron[ext], d)
        return d

    def in_libreoffice(self, pad):
        """Wat LibreOffice zelf in het bestand ziet: titel, trefwoorden, de eigen eigenschap oa-afdruk."""
        doc = self.desktop.loadComponentFromURL(uno.systemPathToFileUrl(pad), "_blank", 0, (p("Hidden", True),))
        try:
            dp = doc.getDocumentProperties()
            eigen = dp.getUserDefinedProperties()
            afdruk = eigen.getPropertyValue(b.AFDRUK) if eigen.getPropertySetInfo().hasPropertyByName(b.AFDRUK) else None
            return {"titel": dp.Title, "trefwoorden": list(dp.Keywords), "onderwerp": dp.Subject, "afdruk": afdruk}
        finally:
            doc.close(True)

    def test_afdruk_in_kantoorbestanden_en_libreoffice_leest_hem(self):
        afdruk = {"identificatie": "0b9d2c1e-1111-4222-8333-444455556666", "versie": 1, "objecttype": "besluit", "objecttypeVersie": 3}
        for ext in ("docx", "odt", "xlsx", "ods"):
            with self.subTest(ext=ext):
                pad = self.kopie(ext)
                self.assertIsNone(b.lees_afdruk(pad))
                self.assertEqual(b.zet_afdruk(pad, afdruk), "bestand")
                self.assertEqual(b.lees_afdruk(pad), afdruk)
                # Nog een keer (bijwerken, geen tweede eigenschap) en LibreOffice leest het.
                afdruk2 = dict(afdruk, versie=2)
                b.zet_afdruk(pad, afdruk2)
                self.assertEqual(b.lees_eigen(pad), {b.AFDRUK: json.dumps(afdruk2, separators=(",", ":"))})
                self.assertEqual(json.loads(self.in_libreoffice(pad)["afdruk"]), afdruk2)
                with __import__("zipfile").ZipFile(pad) as z:
                    self.assertIsNone(z.testzip())

    def test_afdruk_in_pdf(self):
        pad = self.kopie("pdf")
        afdruk = {"identificatie": "0b9d2c1e-2222-4222-8333-444455556666", "versie": 1, "objecttype": "besluit"}
        with open(pad, "rb") as f:
            voor = f.read()
        tekst_voor = b.inhoud_html(pad)
        self.assertEqual(b.zet_afdruk(pad, afdruk), "bestand")
        self.assertEqual(b.lees_afdruk(pad), afdruk)
        with open(pad, "rb") as f:
            self.assertTrue(f.read().startswith(voor), "alleen toegevoegd: de bestaande bytes blijven gelijk")
        self.assertEqual(b.inhoud_html(pad), tekst_voor, "de tekst verandert niet")
        # Een kopie zonder attributen (zoals op een WebDAV-schijf) wordt herkend aan de afdruk in het bestand.
        kopie = os.path.join(self.map, "kopie-zonder-attributen.pdf")
        with open(pad, "rb") as van, open(kopie, "wb") as naar:
            naar.write(van.read())
        self.assertEqual(b.lees_afdruk(kopie), afdruk)
        # Nogmaals schrijven (nieuwe versie): de nieuwste afdruk telt.
        afdruk2 = dict(afdruk, versie=2)
        b.zet_afdruk(kopie, afdruk2)
        self.assertEqual(b.lees_afdruk(kopie), afdruk2)
        # LibreOffice opent de pdf nog (Draw).
        doc = self.desktop.loadComponentFromURL(uno.systemPathToFileUrl(kopie), "_blank", 0, (p("Hidden", True),))
        self.assertIsNotNone(doc)
        doc.close(True)

    def test_standaardeigenschappen_schrijven_en_libreoffice_leest_ze(self):
        for ext in ("docx", "odt"):
            with self.subTest(ext=ext):
                pad = self.kopie(ext)
                b.zet_standaard(pad, "titel", "Besluit subsidie Wijkfonds 2027")
                b.zet_standaard(pad, "trefwoorden", "subsidie, wijkfonds")
                b.zet_standaard(pad, "onderwerp", "Subsidie")
                st = b.lees_standaard(pad)
                self.assertEqual(st["titel"], "Besluit subsidie Wijkfonds 2027")
                self.assertIn("wijkfonds", st["trefwoorden"])
                lo = self.in_libreoffice(pad)
                self.assertEqual(lo["titel"], "Besluit subsidie Wijkfonds 2027")
                self.assertEqual(lo["onderwerp"], "Subsidie")
                self.assertIn("wijkfonds", " ".join(lo["trefwoorden"]))
                # Leeg maken haalt de eigenschap weg.
                b.zet_standaard(pad, "onderwerp", "")
                self.assertNotIn("onderwerp", b.lees_standaard(pad))

    def test_een_eerdere_afdruk_en_attributen_blijven_bij_herschrijven(self):
        pad = self.kopie("docx")
        b.zet_kenmerken(pad, {"identificatie": "x", "status": "concept"})
        b.zet_standaard(pad, "titel", "Nieuwe titel")
        # Het bestand is vervangen, de attributen zijn meegekomen.
        self.assertIn(b.XATTR_KENMERKEN, os.listxattr(pad))

    def test_inhoud_als_html(self):
        for ext in ("docx", "odt", "pdf"):
            with self.subTest(ext=ext):
                h = b.inhoud_html(self.bron[ext])
                self.assertIn("Besluit subsidie Wijkfonds", h)
                self.assertIn("subsidie toe te kennen", h)
        self.assertIn("<h1>Besluit subsidie Wijkfonds</h1>", b.inhoud_html(self.bron["docx"]))
        self.assertIn("<h2>Overwegingen</h2>", b.inhoud_html(self.bron["odt"]))

    def test_kenmerken_volgen_de_afdruk(self):
        pad = self.kopie("odt")
        self.assertEqual(b.lees_kenmerken(pad), {})
        b.zet_afdruk(pad, {"identificatie": "id-1", "versie": 2, "objecttype": "besluit"})
        self.assertEqual(b.lees_kenmerken(pad), {"identificatie": "id-1", "objecttype": "besluit", "versie": 2})
        b.zet_kenmerken(pad, {"identificatie": "id-1", "status": "definitief", "classificatie": "1.1", "bewarenTot": "2037-12-31", "vergrendeld": True})
        k = b.lees_kenmerken(pad)
        self.assertEqual((k["status"], k["classificatie"], k["vergrendeld"]), ("definitief", "1.1", True))
        # Een kopie met een andere afdruk neemt de oude kenmerken niet over.
        b.zet_afdruk(pad, {"identificatie": "id-2", "versie": 1, "objecttype": "brief"})
        self.assertEqual(b.lees_kenmerken(pad), {"identificatie": "id-2", "objecttype": "brief", "versie": 1})

    def test_geen_kantoorbestand(self):
        pad = os.path.join(self.map, "notitie.txt")
        with open(pad, "w", encoding="utf-8") as f:
            f.write("Notitie\n\nTweede alinea")
        self.assertEqual(b.eigenschappen(pad), {"standaard": {}, "eigen": {}})
        with self.assertRaises(b.Fout):
            b.zet_standaard(pad, "titel", "x")
        self.assertIn("<p>Tweede alinea</p>", b.inhoud_html(pad))

    def test_beschadigd_bestand(self):
        pad = os.path.join(self.map, "kapot.docx")
        with open(pad, "wb") as f:
            f.write(b"geen zip")
        with self.assertRaises(b.Fout) as e:
            b.zet_standaard(pad, "titel", "x")
        self.assertEqual(e.exception.status, 422)
        self.assertIsNone(b.lees_afdruk(pad))


if __name__ == "__main__":
    unittest.main()
