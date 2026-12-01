# -*- coding: utf-8 -*-
"""Kenmerken voor Nemo zoals in de demo: in gebruik (vergrendelbestanden) en het pictogram van een map."""
import os
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from oa_verkenner import bestanden as b  # noqa: E402


class Kenmerken(unittest.TestCase):
    def setUp(self):
        self.map = tempfile.mkdtemp()
        self.cache = b.CACHE
        b.CACHE = os.path.join(tempfile.mkdtemp(), "kenmerken.json")

    def tearDown(self):
        shutil.rmtree(os.path.dirname(b.CACHE), ignore_errors=True)
        b.CACHE = self.cache
        shutil.rmtree(self.map, ignore_errors=True)

    def maak(self, naam, data=b""):
        p = os.path.join(self.map, naam)
        with open(p, "wb") as f:
            f.write(data)
        return p

    def test_in_gebruik_libreoffice(self):
        p = self.maak("Besluit.odt")
        self.assertIsNone(b.in_gebruik(p))
        self.maak(".~lock.Besluit.odt#", "Femke de Vries,werkplek,femke,01.12.2026 14:20,file:///home/femke;\n".encode())
        self.assertEqual(b.in_gebruik(p), "Femke de Vries")

    def test_in_gebruik_word(self):
        p = self.maak("Conceptbesluit.docx")
        naam = b"Jan Jansen"
        self.maak("~$nceptbesluit.docx", bytes([len(naam)]) + naam + b"\x00" * 40)
        self.assertEqual(b.in_gebruik(p), "Jan Jansen")

    def test_geen_kantoorbestand(self):
        p = self.maak("notitie.txt", b"x")
        self.maak(".~lock.notitie.txt#", b"iemand,")
        self.assertIsNone(b.in_gebruik(p))

    def test_mappictogram(self):
        self.assertIsNone(b.mappictogram({}))
        self.assertIsNone(b.mappictogram({"identificatie": "x", "aggregatie": "map"}))
        self.assertEqual(b.mappictogram({"identificatie": "x", "aggregatie": "zaak"}), "zaak")
        self.assertEqual(b.mappictogram({"identificatie": "x", "aggregatie": "dossier", "soort": "Woo-dossier"}), "woo-dossier")
        self.assertEqual(b.mappictogram({"identificatie": "x", "aggregatie": "dossier", "soort": "overig dossier"}), "dossier")
        self.assertIsNone(b.mappictogram({"identificatie": "x", "aggregatie": "zaak", "vernietigd": "vernietigd"}))

    def test_kenmerken_van_een_map_bewaren_de_nieuwe_velden(self):
        k = {"identificatie": "11111111-2222-3333-4444-555555555555", "aggregatie": "dossier", "soort": "projectdossier", "kenmerk": "D-12", "legalHold": True, "onbekend": 1}
        b.zet_kenmerken(self.map, k)
        a = {"identificatie": k["identificatie"], "objecttype": "dossier"}
        with open(os.path.join(self.map, b.MAPAFDRUK), "w") as f:
            import json
            json.dump(a, f)
        uit = b.lees_kenmerken(self.map)
        self.assertEqual((uit["soort"], uit["kenmerk"], uit["legalHold"]), ("projectdossier", "D-12", True))
        self.assertNotIn("onbekend", uit)


if __name__ == "__main__":
    unittest.main()
