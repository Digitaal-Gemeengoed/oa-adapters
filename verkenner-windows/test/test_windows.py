# -*- coding: utf-8 -*-
"""Het naastvenster voor Windows, voor zover het zonder Windows te toetsen is:
één venster (paden bundelen), het actieve tabblad kiezen, de selectie, de
toegang tot de brug, en desktop.ini voor het pictogram van een map."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import types
import unittest
from unittest import mock

HIER = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HIER, ".."))
sys.path.insert(0, os.path.join(HIER, "..", "..", "verkenner-linux"))
from oa_verkenner import bestanden as b  # noqa: E402
from oa_windows import enkel  # noqa: E402
from oa_windows.app import Api, _lees_argumenten  # noqa: E402
from oa_windows.verkenner import kies_tabblad, selectie_uit  # noqa: E402


class Enkel(unittest.TestCase):
    def setUp(self):
        self.map = tempfile.mkdtemp()
        self.patch = mock.patch.object(enkel, "_bestand", lambda: os.path.join(self.map, "venster.json"))
        self.patch.start()

    def tearDown(self):
        self.patch.stop()
        shutil.rmtree(self.map, ignore_errors=True)

    def test_zonder_venster_word_je_het_venster(self):
        self.assertFalse(enkel.stuur(["a"]))
        self.assertTrue(enkel.eerste(["a"]))
        self.assertTrue(os.path.exists(os.path.join(self.map, "venster.lock")))

    def test_paden_gaan_gebundeld_naar_het_venster(self):
        ontvangen = []
        l = enkel.Luisteraar(lambda p, m: ontvangen.append((p, m)))
        try:
            self.assertFalse(os.path.exists(os.path.join(self.map, "venster.lock")), "het slot is weg zodra het venster luistert")
            self.assertFalse(enkel.eerste(["/x/a.docx"], "meta"))
            self.assertTrue(enkel.stuur(["/x/b.docx"]))
            self.assertTrue(enkel.stuur(["/x/a.docx"]))
            time.sleep(enkel.BUNDEL + 0.4)
            self.assertEqual(ontvangen, [(["/x/a.docx", "/x/b.docx"], "meta")])
        finally:
            l.stop()

    def test_een_verkeerd_geheim_wordt_genegeerd(self):
        ontvangen = []
        l = enkel.Luisteraar(lambda p, m: ontvangen.append(p))
        try:
            with open(os.path.join(self.map, "venster.json")) as f:
                v = json.load(f)
            v["geheim"] = "fout"
            with open(os.path.join(self.map, "venster.json"), "w") as f:
                json.dump(v, f)
            self.assertFalse(enkel.stuur(["/x/a"]))
            time.sleep(enkel.BUNDEL + 0.3)
            self.assertEqual(ontvangen, [])
        finally:
            l.stop()

    def test_drie_starts_tegelijk_een_venster(self):
        """Zoals de Verkenner bij drie gekozen bestanden: drie processen, één wordt het venster, twee sturen hun pad."""
        code = (
            "import sys, time; sys.path[:0] = %r\n"
            "from unittest import mock\n"
            "from oa_windows import enkel\n"
            "mock.patch.object(enkel, '_bestand', lambda: %r).start()\n"
            "if enkel.eerste([sys.argv[1]]):\n"
            "    got = []\n"
            "    l = enkel.Luisteraar(lambda p, m: got.extend(p))\n"
            "    time.sleep(3)\n"
            "    print('VENSTER', sorted(got + [sys.argv[1]]))\n"
            "    l.stop()\n"
            "else:\n"
            "    print('GESTUURD')\n"
        ) % ([os.path.join(HIER, ".."), os.path.join(HIER, "..", "..", "verkenner-linux")], os.path.join(self.map, "venster.json"))
        p = [subprocess.Popen([sys.executable, "-c", code, "/x/%s.docx" % n], stdout=subprocess.PIPE, text=True) for n in "abc"]
        uit = [x.communicate(timeout=20)[0].strip() for x in p]
        vensters = [u for u in uit if u.startswith("VENSTER")]
        self.assertEqual(len(vensters), 1, uit)
        self.assertIn("['/x/a.docx', '/x/b.docx', '/x/c.docx']", vensters[0])


class Verkenner(unittest.TestCase):
    def test_actief_tabblad(self):
        self.assertIsNone(kies_tabblad([], "x"))
        self.assertEqual(kies_tabblad([("Documenten", 1)], "Iets anders")[1], 1)
        k = [("Documenten", 1), ("Bouw Duinweg 1", 2)]
        self.assertEqual(kies_tabblad(k, "Bouw Duinweg 1 - Verkenner")[1], 2)
        self.assertEqual(kies_tabblad([("Doc", 1), ("Documenten", 2)], "Documenten - Verkenner")[1], 2, "de langste naam die past")

    def test_selectie(self):
        m = tempfile.mkdtemp()
        try:
            p = os.path.join(m, "a.docx")
            open(p, "w").close()
            self.assertEqual(selectie_uit([p, "::{20D04FE0-3AEA-1069-A2D8-08002B30309D}", os.path.join(m, "weg.docx")], m), (p,))
            self.assertEqual(selectie_uit([], m), (m,), "niets geselecteerd: de open map")
            self.assertEqual(selectie_uit([], "::{bibliotheek}"), ())
        finally:
            shutil.rmtree(m)

    def test_argumenten(self):
        module, paden = _lees_argumenten(["--module", "clas", "a.docx"])
        self.assertEqual(module, "clas")
        self.assertEqual(paden, [os.path.abspath("a.docx")])
        self.assertEqual(_lees_argumenten(["--module", "iets", "b"])[0], None)


class Toegang(unittest.TestCase):
    def test_alleen_de_eigen_pagina_met_de_sleutel(self):
        brug = types.SimpleNamespace(sleutel="geheim-123", antwoord=lambda m, p, l: (200, {"ok": True, "pad": p}))
        api = Api(brug, "https://oa.voorbeeld.nl")
        api._venster = types.SimpleNamespace(get_current_url=lambda: "https://oa.voorbeeld.nl/verkenner#x")
        self.assertEqual(api.vraag("geheim-123", "GET", "/status"), {"status": 200, "lichaam": {"ok": True, "pad": "/status"}})
        self.assertEqual(api.vraag("fout", "GET", "/status")["status"], 403)
        api._venster = types.SimpleNamespace(get_current_url=lambda: "https://kwaad.example/verkenner")
        self.assertEqual(api.vraag("geheim-123", "GET", "/status")["status"], 403)
        api._venster = types.SimpleNamespace(get_current_url=lambda: "https://oa.voorbeeld.nl.kwaad.example/")
        self.assertEqual(api.vraag("geheim-123", "GET", "/status")["status"], 403)


class DesktopIni(unittest.TestCase):
    """Het pictogram van een map in Windows: desktop.ini, met de Windows-aanroepen nagebootst."""

    def setUp(self):
        self.map = tempfile.mkdtemp()
        self.attrs = {}
        nep = types.SimpleNamespace(kernel32=types.SimpleNamespace(SetFileAttributesW=lambda pad, a: self.attrs.__setitem__(getattr(pad, "value", pad), a) or 1))
        self.patch = mock.patch("ctypes.windll", nep, create=True)
        self.patch.start()
        self.windows = mock.patch.object(b, "WINDOWS", True)
        self.windows.start()

    def tearDown(self):
        self.windows.stop()
        self.patch.stop()
        shutil.rmtree(self.map, ignore_errors=True)

    def lees(self):
        with open(os.path.join(self.map, "desktop.ini"), encoding="utf-16") as f:
            return f.read()

    def test_dossier_en_weer_terug(self):
        b._windows_mappictogram(self.map, "projectdossier")
        tekst = self.lees()
        self.assertIn("[.ShellClassInfo]", tekst)
        self.assertIn(r"IconResource=%LOCALAPPDATA%\OfficeAssistent\data\iconen\oa-map-projectdossier.ico,0", tekst)
        self.assertEqual(self.attrs[os.path.join(self.map, "desktop.ini")], 0x6, "verborgen en systeem")
        self.assertEqual(self.attrs[self.map], 0x1, "de map alleen-lezen: dan leest de Verkenner desktop.ini")
        b._windows_mappictogram(self.map, None)
        self.assertNotIn("IconResource", self.lees())
        self.assertEqual(self.attrs[self.map], 0x10)

    def test_een_eigen_pictogram_van_iemand_anders_blijft(self):
        with open(os.path.join(self.map, "desktop.ini"), "w", encoding="utf-16") as f:
            f.write("[.ShellClassInfo]\nIconResource=C:\\Windows\\system32\\imageres.dll,3\n")
        b._windows_mappictogram(self.map, "zaak")
        self.assertIn("imageres.dll", self.lees())
        self.assertNotIn("oa-map-zaak", self.lees())


if __name__ == "__main__":
    unittest.main()


class Stromen(unittest.TestCase):
    """De afdruk bij platte tekst: op Windows in een alternatieve gegevensstroom (pad:naam). Op Linux heet zo'n bestand gewoon zo."""

    def test_schrijven_lezen_weghalen(self):
        m = tempfile.mkdtemp()
        try:
            p = os.path.join(m, "notitie.txt")
            open(p, "w").close()
            with mock.patch.object(b, "WINDOWS", True):
                self.assertTrue(b._xattr_zet(p, "user.oa.afdruk", '{"identificatie":"x"}'))
                self.assertEqual(b._xattr_lees(p, "user.oa.afdruk"), '{"identificatie":"x"}')
                self.assertTrue(b._xattr_zet(p, "user.oa.afdruk", None))
                self.assertIsNone(b._xattr_lees(p, "user.oa.afdruk"))
                self.assertTrue(b._xattr_zet(p, "user.oa.afdruk", None), "weghalen wat er niet is, is goed")
        finally:
            shutil.rmtree(m)


class Placeholders(unittest.TestCase):
    """Bestanden op aanvraag (Nextcloud-client, OneDrive): de lijst opent ze niet."""

    def test_herkennen_en_niet_lezen_in_een_lijst(self):
        from oa_verkenner import brug as brug_
        m = tempfile.mkdtemp()
        try:
            for n in ("a.docx", "b.docx"):
                open(os.path.join(m, n), "wb").close()
            attrs = {os.path.join(m, "a.docx"): 0x00400000 | 0x20, os.path.join(m, "b.docx"): 0x20}
            nep = types.SimpleNamespace(kernel32=types.SimpleNamespace(GetFileAttributesW=lambda p: attrs.get(getattr(p, "value", p), 0xFFFFFFFF)))
            with mock.patch("ctypes.windll", nep, create=True), mock.patch.object(b, "WINDOWS", True):
                self.assertTrue(b.niet_lokaal(os.path.join(m, "a.docx")))
                self.assertFalse(b.niet_lokaal(os.path.join(m, "b.docx")))
                br = brug_.Brug()
                br.zet_selectie([os.path.join(m, "a.docx"), os.path.join(m, "b.docx")])
                self.assertFalse(br._met_afdruk(os.path.join(m, "a.docx")), "in een lijst niet ophalen")
                self.assertTrue(br._met_afdruk(os.path.join(m, "b.docx")))
                br.zet_selectie([os.path.join(m, "a.docx")])
                self.assertTrue(br._met_afdruk(os.path.join(m, "a.docx")), "alleen gekozen: wel")
            self.assertFalse(b.niet_lokaal(os.path.join(m, "a.docx")), "buiten Windows nooit")
        finally:
            shutil.rmtree(m)
