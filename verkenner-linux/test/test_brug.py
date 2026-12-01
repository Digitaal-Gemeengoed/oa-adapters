# -*- coding: utf-8 -*-
"""De brug tussen het paneel en de bestanden: selectie, routes en fouten.

Zonder LibreOffice: de bestanden zijn platte tekst en een pdf-loze map, zodat
de tests overal draaien. De afdruk op tekst gaat naar het uitgebreide
attribuut (of de cache), net als in de praktijk.
"""
import os
import shutil
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from oa_verkenner import brug as brugmodule  # noqa: E402
from oa_verkenner.brug import Brug  # noqa: E402


class BrugTest(unittest.TestCase):
    def setUp(self):
        self.map = tempfile.mkdtemp()
        self.oud_home = os.environ.get("HOME")
        os.environ["HOME"] = self.map  # cache van kenmerken in de testmap
        for naam, tekst in (("notitie.txt", "Eerste regel\nTweede regel\n"), ("b.txt", "b"), (".verborgen.txt", "x")):
            with open(os.path.join(self.map, naam), "w", encoding="utf-8") as f:
                f.write(tekst)
        os.mkdir(os.path.join(self.map, "dieper"))
        with open(os.path.join(self.map, "dieper", "niet.txt"), "w") as f:
            f.write("niet")
        self.wijzigingen = []
        self.brug = Brug(bij_wijziging=self.wijzigingen.append)

    def tearDown(self):
        if self.oud_home is not None:
            os.environ["HOME"] = self.oud_home
        shutil.rmtree(self.map, ignore_errors=True)

    def status(self):
        s, l = self.brug.antwoord("get", "/status", None)
        self.assertEqual(s, 200)
        return l

    def test_map_wordt_een_niveau_uitgevouwen(self):
        self.brug.zet_selectie([self.map], "meta")
        l = self.status()
        self.assertEqual([x["naam"] for x in l["bestanden"]], ["b.txt", "notitie.txt"])
        self.assertEqual(l["module"], "meta")

    def test_kenmerk_blijft_gelijk_bij_nieuwe_selectie(self):
        p = os.path.join(self.map, "notitie.txt")
        self.brug.zet_selectie([p])
        eerst = self.status()["bestanden"][0]["id"]
        self.brug.zet_selectie([p, os.path.join(self.map, "b.txt")])
        daarna = [x["id"] for x in self.status()["bestanden"]]
        self.assertEqual(daarna[0], eerst)

    def test_onbekend_bestand_en_route(self):
        self.brug.zet_selectie([os.path.join(self.map, "b.txt")])
        s, l = self.brug.antwoord("GET", "/bestand/onbekend", None)
        self.assertEqual(s, 404)
        self.assertIn("selectie", l["melding"])
        s, _ = self.brug.antwoord("DELETE", "/status", None)
        self.assertEqual(s, 404)

    def test_inhoud_en_data(self):
        self.brug.zet_selectie([os.path.join(self.map, "notitie.txt")])
        k = self.status()["bestanden"][0]["id"]
        s, l = self.brug.antwoord("GET", "/bestand/%s/inhoud" % k, None)
        self.assertEqual(s, 200)
        self.assertIn("Eerste regel", l["html"])
        s, l = self.brug.antwoord("GET", "/bestand/%s/data" % k, None)
        self.assertEqual(s, 200)
        self.assertEqual(len(l["sha256"]), 64)
        self.assertEqual(l["formaat"], "tekst")  # zoals het platform het kent, niet "txt"
        self.assertTrue(l["data"])

    def test_afdruk_en_kenmerken(self):
        p = os.path.join(self.map, "notitie.txt")
        self.brug.zet_selectie([p])
        k = self.status()["bestanden"][0]["id"]
        s, l = self.brug.antwoord("PUT", "/bestand/%s/afdruk" % k, {"afdruk": {"geen": "id"}})
        self.assertEqual(s, 400)
        afdruk = {"identificatie": "abc-123", "objecttype": "document", "versie": 1}
        s, l = self.brug.antwoord("PUT", "/bestand/%s/afdruk" % k, {"afdruk": afdruk})
        self.assertEqual(s, 200)
        s, l = self.brug.antwoord("GET", "/bestand/%s/afdruk" % k, None)
        self.assertEqual(l["afdruk"]["identificatie"], "abc-123")
        s, l = self.brug.antwoord("PUT", "/bestand/%s/kenmerken" % k, {"identificatie": "abc-123", "objecttype": "document", "status": "concept"})
        self.assertEqual(s, 200)
        self.assertEqual(l["kenmerken"]["status"], "concept")
        self.assertEqual(self.wijzigingen, [p, p])
        self.assertEqual(self.status()["bestanden"][0]["kenmerken"]["identificatie"], "abc-123")

    def test_tonen_start_de_verkenner(self):
        p = os.path.join(self.map, "b.txt")
        self.brug.zet_selectie([p])
        k = self.status()["bestanden"][0]["id"]
        with mock.patch.object(brugmodule.subprocess, "Popen") as popen:
            s, _ = self.brug.antwoord("POST", "/bestand/%s/tonen" % k, None)
        self.assertEqual(s, 200)
        self.assertEqual(popen.call_args[0][0], ["nemo", p])

    def test_verdwenen_bestand(self):
        p = os.path.join(self.map, "b.txt")
        self.brug.zet_selectie([p])
        k = self.status()["bestanden"][0]["id"]
        os.remove(p)
        s, l = self.brug.antwoord("GET", "/bestand/%s" % k, None)
        self.assertIn(s, (404, 410))
        self.assertTrue(l["melding"])


if __name__ == "__main__":
    unittest.main()
