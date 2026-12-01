# -*- coding: utf-8 -*-
"""De werkkopie voor bestanden op een netwerkschijf.

De "netwerkschijf" is hier een gewone map waarvoor op_afstand waar geeft;
schrijven naar die map wordt geteld (en kan worden geweigerd, zoals een
WebDAV-server met 405 doet: gvfs maakt daar "Operation not supported" van).
"""
import builtins
import errno
import json
import os
import shutil
import sys
import tempfile
import time
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from oa_verkenner import bestanden as b  # noqa: E402
from test_pdf import maak_pdf  # noqa: E402


def lees(pad):
    with builtins.open(pad, "rb") as f:
        return f.read()


class WerkkopieTest(unittest.TestCase):
    def setUp(self):
        self.thuis = tempfile.mkdtemp()
        self.schijf = tempfile.mkdtemp()
        self.oud = (b.WERKKOPIE, b.op_afstand, b.WACHT, b.bij_opslaan, getattr(b, "open", None))
        b.WERKKOPIE = os.path.join(self.thuis, "werkkopie")
        b.WACHT = 0.3
        b.op_afstand = lambda p: os.path.abspath(p).startswith(self.schijf)
        b._kopieen.clear()
        b._conflicten.clear()
        b._index_geladen = False
        self.schrijven = []
        self.weigeren = False
        self.gemeld = []
        b.bij_opslaan = lambda p, fout: self.gemeld.append((p, fout))
        test = self

        def tel_open(pad, modus="r", *a, **k):
            if "w" in modus and str(pad).startswith(test.schijf):
                test.schrijven.append(pad)
                if test.weigeren:
                    raise OSError(errno.EOPNOTSUPP, "Operation not supported", pad)
            return builtins.open(pad, modus, *a, **k)

        b.open = tel_open
        self.pad = os.path.join(self.schijf, "besluit.pdf")
        maak_pdf(self.pad)

    def tearDown(self):
        for t in list(b._timers.values()):
            t.cancel()
        b._timers.clear()
        b._kopieen.clear()
        b.WERKKOPIE, b.op_afstand, b.WACHT, b.bij_opslaan, oud_open = self.oud
        if oud_open is None:
            del b.open
        shutil.rmtree(self.thuis, ignore_errors=True)
        shutil.rmtree(self.schijf, ignore_errors=True)

    def test_een_keer_terug_na_meerdere_wijzigingen(self):
        voor = lees(self.pad)
        for v in range(1, 6):
            b.zet_afdruk(self.pad, {"identificatie": "abc", "versie": v})
        self.assertEqual(self.schrijven, [], "nog niets naar de schijf")
        self.assertEqual(lees(self.pad), voor)
        self.assertEqual(b.lees_afdruk(self.pad)["versie"], 5, "lezen ziet de werkkopie")
        self.assertEqual(b.opslaan_stand(self.pad), {"wacht": True})
        time.sleep(0.8)
        self.assertEqual(len(self.schrijven), 1, "één keer terug")
        self.assertIsNone(b.opslaan_stand(self.pad))
        self.assertEqual(json.loads(json.dumps(b.lees_afdruk(self.pad)))["versie"], 5)
        self.assertTrue(lees(self.pad).startswith(voor))
        self.assertEqual(self.gemeld, [(self.pad, None)])
        self.assertEqual([n for n in os.listdir(b.WERKKOPIE) if n != "index.json"], [], "na terugzetten is de werkkopie weg")

    def test_leeskopie_wordt_opgeruimd(self):
        k = b.lokaal(self.pad)
        self.assertTrue(os.path.exists(k))
        b.ruim_kopieen_op(3600)
        self.assertTrue(os.path.exists(k), "net gebruikt: blijft")
        b.ruim_kopieen_op(0)
        self.assertFalse(os.path.exists(k))
        # Met wachtende wijzigingen blijft een werkkopie altijd staan.
        b.WACHT = 30
        b.zet_afdruk(self.pad, {"identificatie": "abc", "versie": 1})
        b.ruim_kopieen_op(0)
        self.assertEqual(b.wachtend(), [self.pad])
        self.assertTrue(os.path.exists(b._kopieen[self.pad]["lokaal"]))

    def test_weigering_wordt_gemeld_en_later_opnieuw(self):
        self.weigeren = True
        b.zet_afdruk(self.pad, {"identificatie": "abc", "versie": 1})
        with self.assertRaises(b.Fout) as f:
            b.spoel(self.pad)
        self.assertIn("weigerde", f.exception.melding)
        st = b.opslaan_stand(self.pad)
        self.assertTrue(st["wacht"])
        self.assertIn("documentendienst", st["fout"])
        self.assertEqual(b.lees_afdruk(self.pad)["versie"], 1, "de wijziging staat nog in de werkkopie")
        self.weigeren = False
        b.zet_afdruk(self.pad, {"identificatie": "abc", "versie": 2})
        b.spoel(self.pad)
        self.assertIsNone(b.opslaan_stand(self.pad))
        b._kopieen.clear()  # zonder werkkopie: rechtstreeks van de schijf
        self.assertEqual(b.lees_afdruk(self.pad)["versie"], 2)

    def test_stille_weigering_wordt_opgemerkt(self):
        # Zoals gvfs: schrijven en sluiten lukken, maar de server houdt het oude bestand.
        test = self

        class Stil:
            def __init__(self, pad):
                self.pad = pad

            def write(self, data):
                return len(data)

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

        oud_open = b.open

        def stil_open(pad, modus="r", *a, **k):
            if "w" in modus and str(pad).startswith(test.schijf):
                return Stil(pad)
            return oud_open(pad, modus, *a, **k)

        b.open = stil_open
        b.zet_afdruk(self.pad, {"identificatie": "abc", "versie": 1})
        with self.assertRaises(b.Fout) as f:
            b.spoel(self.pad)
        self.assertIn("niet opgeslagen", f.exception.melding)
        self.assertTrue(b.opslaan_stand(self.pad)["wacht"])
        b.open = oud_open

    def test_niet_overschrijven_als_elders_gewijzigd(self):
        b.WACHT = 30  # niet vanzelf terugzetten tijdens deze test
        b.zet_afdruk(self.pad, {"identificatie": "abc", "versie": 1})
        time.sleep(1.1)
        maak_pdf(self.pad, titel="Collega was sneller")
        with self.assertRaises(b.Fout) as f:
            b.spoel(self.pad)
        self.assertIn("gewijzigd sinds", f.exception.melding)
        self.assertIn(b"Collega", lees(self.pad), "de wijziging van de collega blijft staan")
        self.assertIn("gewijzigd sinds", b.opslaan_stand(self.pad)["fout"])
        b.lokaal(self.pad)  # opnieuw ophalen: de melding vervalt
        self.assertIsNone(b.opslaan_stand(self.pad))

    def test_wijzigingen_overleven_een_herstart(self):
        self.weigeren = True
        b.zet_afdruk(self.pad, {"identificatie": "abc", "versie": 3})
        with self.assertRaises(b.Fout):
            b.spoel(self.pad)
        # Herstart: het geheugen is leeg, de index op schijf niet.
        b._kopieen.clear()
        b._index_geladen = False
        self.assertEqual(b.wachtend(), [self.pad])
        self.weigeren = False
        b.spoel()
        self.assertEqual(b.wachtend(), [])
        b._kopieen.clear()
        self.assertEqual(b.lees_afdruk(self.pad)["versie"], 3)

    def test_gewijzigd_op_de_schijf_dan_opnieuw_ophalen(self):
        self.assertEqual(b.lokaal(self.pad), b.lokaal(self.pad))
        k = b.lokaal(self.pad)
        time.sleep(1.1)
        maak_pdf(self.pad, titel="Door een collega gewijzigd")
        os.utime(self.pad, None)
        self.assertEqual(b.lokaal(self.pad), k)
        self.assertIn(b"collega", lees(k), "opnieuw opgehaald")


if __name__ == "__main__":
    unittest.main()
