# -*- coding: utf-8 -*-
"""Wat de plugins voor Nemo, Nautilus en Dolphin tonen, en welke verkenner er is."""
import configparser
import os
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

HIER = os.path.join(os.path.dirname(__file__), "..")
sys.path.insert(0, HIER)
from oa_verkenner import app  # noqa: E402
from oa_verkenner import weergave as w  # noqa: E402


class Teksten(unittest.TestCase):
    def test_status_en_lock(self):
        self.assertEqual(w.status({}), "")
        self.assertEqual(w.status({"identificatie": "x"}), "zakelijk")
        self.assertEqual(w.status({"identificatie": "x", "onvolledig": True}), "nog metadateren")
        self.assertEqual(w.status({"identificatie": "x", "status": "definitief"}), "definitief")
        self.assertEqual(w.lock({"vergrendeld": True, "status": "definitief", "legalHold": True}, "Femke"), "in gebruik door Femke · vergrendeld (definitief) · legal hold")
        self.assertEqual(w.datum("2031-01-01"), "01-01-2031")
        self.assertEqual(w.datum("blijvend"), "blijvend bewaren")

    def test_emblemen(self):
        k = {"identificatie": "x", "legalHold": True, "onvolledig": True}
        self.assertEqual(w.emblemen(k, None), ["emblem-oa-legalhold", "emblem-oa-metadateren", "emblem-oa-platform"])
        self.assertEqual(w.emblemen(k, None, alles=False), ["emblem-oa-legalhold", "emblem-oa-platform"])
        self.assertEqual(w.emblemen({"vernietigd": "vernietigd", "identificatie": "x"}, "Bas"), ["emblem-oa-ingebruik", "emblem-oa-vernietigd"])
        self.assertEqual(w.emblemen({}, None), [])

    def test_attributen_en_eigenschappen(self):
        k = {"identificatie": "id-1", "objecttype": "besluit", "bewarenTot": "2040-05-01", "kenmerk": "Z-1", "versie": 3}
        a = w.attributen(k, None)
        self.assertEqual(set(a), {attr for _n, attr, _l, _u in w.KOLOMMEN})
        self.assertEqual(a["oa_bewaren"], "01-05-2040")
        rijen = dict(w.eigenschappen(k, {"titel": "Besluit"}, None))
        self.assertEqual(rijen["Titel"], "Besluit")
        self.assertEqual(rijen["Versie"], "3")
        self.assertNotIn("Lock", rijen)

    def test_menu_modules_bestaan_in_het_venster(self):
        for _naam, _label, module, _tip in w.MENU:
            self.assertTrue(module is None or module in app.MODULES, module)


class Verkenner(unittest.TestCase):
    def setUp(self):
        self.bin = tempfile.mkdtemp()

    def tearDown(self):
        shutil.rmtree(self.bin, ignore_errors=True)

    def maak(self, *namen):
        for naam in namen:
            p = os.path.join(self.bin, naam)
            with open(p, "w") as f:
                f.write("#!/bin/sh\necho '%s 1.2.3'\n" % naam)
            os.chmod(p, 0o755)

    def omgeving(self, desktop="", gekozen=""):
        return mock.patch.dict(os.environ, {"PATH": self.bin, "XDG_CURRENT_DESKTOP": desktop, "OA_VERKENNER": gekozen})

    def test_desktop_bepaalt_de_verkenner(self):
        self.maak("nemo", "nautilus", "dolphin")
        with self.omgeving("KDE"):
            self.assertEqual(w.verkenner(), "dolphin")
            self.assertEqual(w.toon_opdracht("/a/b.docx"), ["dolphin", "--select", "/a/b.docx"])
        with self.omgeving("ubuntu:GNOME"):
            self.assertEqual(w.verkenner(), "nautilus")
            self.assertEqual(w.toon_opdracht("/a/b.docx"), ["nautilus", "--select", "/a/b.docx"])
        with self.omgeving("X-Cinnamon"):
            self.assertEqual(w.verkenner(), "nemo")
            self.assertEqual(w.toon_opdracht("/a/b.docx"), ["nemo", "/a/b.docx"])
        with self.omgeving("KDE", gekozen="nemo"):
            self.assertEqual(w.verkenner(), "nemo")

    def test_anders_de_eerste_die_er_is(self):
        self.maak("dolphin")
        with self.omgeving("XFCE"):
            self.assertEqual(w.verkenner(), "dolphin")
            self.assertEqual(w.verkenner_versie(), "dolphin 1.2.3")
        shutil.rmtree(self.bin)
        os.mkdir(self.bin)
        with self.omgeving("XFCE"):
            self.assertIsNone(w.verkenner())
            self.assertEqual(w.toon_opdracht("/a/b.docx"), ["xdg-open", "/a"])


class Dolphin(unittest.TestCase):
    """Het servicemenu: een geldig desktop-bestand, met de modules van het venster."""

    def test_servicemenu(self):
        c = configparser.ConfigParser(interpolation=None, strict=True)
        c.optionxform = str
        c.read(os.path.join(HIER, "dolphin", "oa-assistent.desktop"), encoding="utf-8")
        e = c["Desktop Entry"]
        self.assertEqual(e["Type"], "Service")
        self.assertIn("KonqPopupMenu/Plugin", e["X-KDE-ServiceTypes"])
        acties = [a for a in e["Actions"].split(";") if a]
        self.assertEqual(len(acties), len(w.MENU))
        mimes = e["MimeType"].split(";")
        self.assertIn("inode/directory", mimes)
        self.assertIn("application/vnd.oasis.opendocument.text", mimes)
        for actie, (_n, label, module, _t) in zip(acties, w.MENU):
            a = c["Desktop Action %s" % actie]
            self.assertEqual(a["Name"], label)
            self.assertTrue(a["Exec"].startswith("@BIN@/oa-verkenner "), a["Exec"])
            self.assertTrue(a["Exec"].endswith(" %F"))
            if module:
                self.assertIn("--module %s " % module, a["Exec"])


class Installeren(unittest.TestCase):
    """installeer.sh in een lege thuismap: alleen de onderdelen voor de verkenners die er zijn."""

    def test_alleen_dolphin(self):
        thuis = tempfile.mkdtemp()
        bin_ = os.path.join(thuis, "nep-bin")
        os.mkdir(bin_)
        try:
            for naam in ("dolphin", "pdftotext"):
                p = os.path.join(bin_, naam)
                with open(p, "w") as f:
                    f.write("#!/bin/sh\nexit 0\n")
                os.chmod(p, 0o755)
            py = sys.executable
            omg = {"HOME": thuis, "PATH": bin_ + ":/usr/bin:/bin", "OA_PYTHON": py, "OA_VERKENNERS": "dolphin", "XDG_DATA_HOME": os.path.join(thuis, "data")}
            # Alleen als deze Python GTK en WebKitGTK heeft (anders vraagt het script om pakketten).
            heeft = subprocess.run([py, "-c", 'import gi; gi.require_version("Gtk","3.0"); gi.require_version("WebKit2","4.1"); from gi.repository import Gtk, WebKit2'], capture_output=True).returncode == 0
            if not heeft:
                self.skipTest("geen schone omgeving voor installeer.sh")
            uit = subprocess.run(["bash", os.path.join(HIER, "installeer.sh")], env=omg, capture_output=True, text=True, timeout=60)
            self.assertEqual(uit.returncode, 0, uit.stdout + uit.stderr)
            menu = os.path.join(thuis, "data", "kio", "servicemenus", "oa-assistent.desktop")
            self.assertTrue(os.stat(menu).st_mode & stat.S_IXUSR)
            with open(menu, encoding="utf-8") as f:
                tekst = f.read()
            self.assertNotIn("@BIN@", tekst)
            self.assertIn(os.path.join(thuis, ".local", "bin", "oa-verkenner") + " --module meta %F", tekst)
            self.assertFalse(os.path.exists(os.path.join(thuis, "data", "nemo-python")))
            self.assertFalse(os.path.exists(os.path.join(thuis, "data", "nautilus-python")))
            self.assertIn("Dolphin", uit.stdout)
        finally:
            shutil.rmtree(thuis, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
