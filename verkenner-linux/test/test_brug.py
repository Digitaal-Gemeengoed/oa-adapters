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
        # Eerst de map zelf (map, dossier of zaak in het platform), dan de bestanden erin.
        self.assertEqual([x["naam"] for x in l["bestanden"]], [os.path.basename(self.map), "b.txt", "notitie.txt"])
        self.assertEqual(l["bestanden"][0]["soort"], "map")
        self.assertEqual(l["module"], "meta")

    def test_map_als_dossier(self):
        """De afdruk van een map in .oa-map; de inhoud met identificaties; de map boven een bestand; verwijderen haalt alleen de markering weg."""
        self.brug.zet_selectie([self.map])
        l = self.status()["bestanden"]
        m, notitie = l[0], next(x for x in l if x["naam"] == "notitie.txt")
        self.assertTrue(m["kanAfdruk"])
        self.assertEqual(self.brug.antwoord("GET", "/bestand/%s/afdruk" % m["id"], None)[1], {"afdruk": None})
        afdruk = {"identificatie": "11111111-2222-3333-4444-555555555555", "versie": 0, "objecttype": "dossier", "objecttypeVersie": 1}
        s, a = self.brug.antwoord("PUT", "/bestand/%s/afdruk" % m["id"], {"afdruk": afdruk})
        self.assertEqual((s, a), (200, {"waar": "map"}))
        self.assertTrue(os.path.isfile(os.path.join(self.map, ".oa-map")))
        self.assertEqual(self.brug.antwoord("GET", "/bestand/%s/afdruk" % m["id"], None)[1]["afdruk"]["identificatie"], afdruk["identificatie"])
        # Een bestand in de map: de map erboven is gevonden; de map zelf zoekt niet boven zichzelf (in het platform: geen kring).
        s, v = self.brug.antwoord("GET", "/bestand/%s/map" % notitie["id"], None)
        self.assertEqual(v["map"], {"identificatie": afdruk["identificatie"], "naam": os.path.basename(self.map)})
        # De inhoud: bestanden en submappen, geen verborgen bestanden.
        s, i = self.brug.antwoord("GET", "/bestand/%s/mapinhoud" % m["id"], None)
        self.assertEqual(s, 200)
        self.assertEqual([x["naam"] for x in i["inhoud"]], ["b.txt", "dieper", "notitie.txt"])
        self.assertTrue(i["inhoud"][1]["map"])
        self.assertIn("notitie", self.brug.antwoord("GET", "/bestand/%s/inhoud" % m["id"], None)[1]["html"])
        self.assertEqual(self.status()["bestanden"][0]["kenmerken"]["identificatie"], afdruk["identificatie"])
        # Vernietigd in het platform: alleen de markering weg, de map en de bestanden blijven.
        self.assertEqual(self.brug.antwoord("DELETE", "/bestand/%s" % m["id"], None)[0], 200)
        self.assertFalse(os.path.exists(os.path.join(self.map, ".oa-map")))
        self.assertTrue(os.path.isfile(os.path.join(self.map, "notitie.txt")))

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

    def test_kopie_verwijderen(self):
        p = os.path.join(self.map, "b.txt")
        self.brug.zet_selectie([p, os.path.join(self.map, "notitie.txt")])
        k = self.status()["bestanden"][0]["id"]
        s, _ = self.brug.antwoord("DELETE", "/bestand/%s" % k, None)
        self.assertEqual(s, 200)
        self.assertFalse(os.path.exists(p), "echt weg, niet in een prullenbak")
        self.assertEqual([x["naam"] for x in self.status()["bestanden"]], ["notitie.txt"])
        self.assertEqual(self.wijzigingen, [p])

    def test_verdwenen_bestand(self):
        p = os.path.join(self.map, "b.txt")
        self.brug.zet_selectie([p])
        k = self.status()["bestanden"][0]["id"]
        os.remove(p)
        s, l = self.brug.antwoord("GET", "/bestand/%s" % k, None)
        self.assertIn(s, (404, 410))
        self.assertTrue(l["melding"])


class HulpTest(unittest.TestCase):
    """Het hulpproces voor Nemo: selectie en vragen via stdin/stdout."""

    def test_protocol(self):
        import json
        import subprocess

        map_ = tempfile.mkdtemp()
        try:
            with open(os.path.join(map_, "a.txt"), "w") as f:
                f.write("tekst")
            hier = os.path.join(os.path.dirname(__file__), "..")
            invoer = "\n".join(json.dumps(x) for x in (
                {"id": 1, "soort": "selectie", "paden": [map_], "module": "meta"},
                {"id": 2, "soort": "vraag", "methode": "GET", "pad": "/status"},
            )) + "\n"
            p = subprocess.Popen([sys.executable, "-c", "import sys; sys.path.insert(0, sys.argv[1]); from oa_verkenner.hulp import main; main()", hier],
                                 stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, env=dict(os.environ, HOME=map_))
            p.stdin.write(invoer)
            p.stdin.flush()
            antwoorden = {}
            while len(antwoorden) < 2:
                b = json.loads(p.stdout.readline())
                antwoorden[b["id"]] = b
            p.stdin.close()
            p.wait(timeout=10)
            self.assertEqual(antwoorden[1]["status"], 200)
            st = antwoorden[2]["lichaam"]
            self.assertTrue(st["ingebed"])
            self.assertEqual(st["module"], "meta")
            self.assertEqual([x["naam"] for x in st["bestanden"]], [os.path.basename(map_), "a.txt"])
        finally:
            shutil.rmtree(map_, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()


class ZoekTest(unittest.TestCase):
    """Zoeken op naam (OA-ontwerp woo, fase 3): in de eigen map en de gekoppelde schijven."""

    def setUp(self):
        self.map = tempfile.mkdtemp()
        self.oud_home = os.environ.get("HOME")
        os.environ["HOME"] = self.map
        for pad in ("Houtplein/Projectplan Houtplein.txt", "Houtplein/concept Houtplein.txt", "Houtplein/foto.jpg", "diep/a/b/Advies Houtplein bomen.txt", ".verborgen/Houtplein.txt", "Overig.txt"):
            vol = os.path.join(self.map, pad)
            os.makedirs(os.path.dirname(vol), exist_ok=True)
            with open(vol, "w") as f:
                f.write("x")
        self.brug = Brug()

    def tearDown(self):
        if self.oud_home is not None:
            os.environ["HOME"] = self.oud_home
        shutil.rmtree(self.map, ignore_errors=True)

    def zoek(self, query):
        with mock.patch.object(brugmodule.b, "zoekwortels", return_value=[("Mijn bestanden", self.map)]):
            s, l = self.brug.antwoord("get", "/zoek?" + query, None)
        self.assertEqual(s, 200, l)
        return l

    def test_op_naam_met_uitsluiten_ook_dieper(self):
        l = self.zoek("woord=houtplein&niet=concept")
        namen = sorted(x["naam"] for x in l["bestanden"])
        # De map Houtplein zelf, het plan en het advies (dieper); niet het concept, de foto of wat verborgen is.
        self.assertEqual(namen, ["Advies Houtplein bomen.txt", "Houtplein", "Projectplan Houtplein.txt"])
        self.assertTrue(l["compleet"])
        self.assertTrue(all(x["schijf"] == "Mijn bestanden" for x in l["bestanden"]))

    def test_gevonden_bestand_is_aan_te_wijzen(self):
        l = self.zoek("woord=projectplan")
        k = l["bestanden"][0]["id"]
        s, d = self.brug.antwoord("get", "/bestand/%s" % k, None)
        self.assertEqual(s, 200, d)
        self.assertEqual(d["naam"], "Projectplan Houtplein.txt")
        s, d = self.brug.antwoord("get", "/bestand/%s/inhoud" % k, None)
        self.assertEqual(s, 200, d)

    def test_zonder_woorden_niets_en_begrensd(self):
        self.assertEqual(self.zoek("woord=")["bestanden"], [])
        l = self.zoek("woord=houtplein&max=1")
        self.assertEqual(len(l["bestanden"]), 1)
        self.assertFalse(l["compleet"])
