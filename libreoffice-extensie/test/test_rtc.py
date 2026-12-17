# -*- coding: utf-8 -*-
"""Test oa_rtc (samen bewerken) tegen een echte LibreOffice (headless).

    soffice --headless --invisible --accept="socket,host=127.0.0.1,port=2002;urp;" &
    python3 test/test_rtc.py
"""
import os, sys, time, tempfile, unittest
import uno
from com.sun.star.beans import PropertyValue
from com.sun.star.text.ControlCharacter import PARAGRAPH_BREAK

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "pythonpath"))
import oa_rtc as rtc
from test_document import verbind, p


def nieuw(ctx, alineas):
    desktop = ctx.ServiceManager.createInstanceWithContext("com.sun.star.frame.Desktop", ctx)
    doc = desktop.loadComponentFromURL("private:factory/swriter", "_blank", 0, (p("Hidden", True),))
    t = doc.getText()
    c = t.createTextCursor()
    for i, (tekst, stijl) in enumerate(alineas):
        if i:
            t.insertControlCharacter(c, PARAGRAPH_BREAK, False)
        c.ParaStyleName = stijl
        t.insertString(c, tekst, False)
    return doc


class TestRtc(unittest.TestCase):
    """Ook gebruikt voor kit-rtc.js (Collabora): zie collabora-extensie/test/test_kit_rtc.py."""

    R = rtc

    def teksten(self, doc):
        return [b["tekst"] for b in self.R.blokken(doc)]

    @classmethod
    def setUpClass(cls):
        cls.ctx = verbind()

    def setUp(self):
        self.doc = nieuw(self.ctx, [("Nota", "Heading 1"), ("Aanleiding", "Standard"), ("Voorstel", "Standard")])

    def tearDown(self):
        self.doc.close(True)

    def test_ankers_en_soort(self):
        b = self.R.ankers_leggen(self.doc)
        self.assertEqual([x["tekst"] for x in b], ["Nota", "Aanleiding", "Voorstel"])
        self.assertTrue(all(x["id"] for x in b))
        self.assertEqual((b[0]["soort"], b[0]["niveau"]), ("kop", 1))
        self.assertEqual(b[1]["soort"], "alinea")
        # Opnieuw: dezelfde ankers.
        self.assertEqual([x["id"] for x in self.R.ankers_leggen(self.doc)], [x["id"] for x in b])

    def test_schrijven_in_een_vergrendelde_alinea(self):
        b = self.R.ankers_leggen(self.doc)
        self.R.vergrendel(self.doc, b[1]["id"], "Ans")
        self.R.schrijf_blok(self.doc, dict(b[1], tekst="Aanleiding: de raad vroeg erom"))
        self.assertEqual(self.teksten(self.doc)[1], "Aanleiding: de raad vroeg erom")
        self.assertEqual(self.R.grendels(self.doc), [b[1]["id"]])
        self.assertTrue(self.doc.getTextSections().getByName(self.R.GRENDEL + b[1]["id"]).IsProtected)
        self.R.ontgrendel(self.doc, b[1]["id"])
        self.assertEqual(self.R.grendels(self.doc), [])
        self.assertEqual(self.teksten(self.doc), ["Nota", "Aanleiding: de raad vroeg erom", "Voorstel"])

    def test_leeg_schrijven_en_terug(self):
        b = self.R.ankers_leggen(self.doc)
        self.R.schrijf_blok(self.doc, dict(b[1], tekst=""))
        self.R.schrijf_blok(self.doc, dict(b[1], tekst="weer tekst"))
        n = self.R.blokken(self.doc)
        self.assertEqual([x["id"] for x in n], [x["id"] for x in b])
        self.assertEqual(n[1]["tekst"], "weer tekst")

    def test_stijl_uit_een_andere_editor(self):
        b = self.R.ankers_leggen(self.doc)
        # Word noemt het "Kop 2"; die stijl is er hier niet: dan Heading 2.
        self.R.schrijf_blok(self.doc, dict(b[2], soort="kop", niveau=2, stijl="Kop 2"))
        n = self.R.blokken(self.doc)[2]
        self.assertEqual((n["soort"], n["niveau"], n["stijl"]), ("kop", 2, "kop2"))
        self.R.schrijf_blok(self.doc, dict(n, soort="alinea", niveau=0, stijl="Normal"))
        self.assertEqual(self.R.blokken(self.doc)[2]["soort"], "alinea")

    def test_invoegen_na_en_aan_het_begin(self):
        b = self.R.ankers_leggen(self.doc)
        self.R.voeg_in(self.doc, b[1]["id"], {"id": "nieuw001", "soort": "alinea", "niveau": 0, "stijl": "Standard", "tekst": "Tussenin"})
        self.R.voeg_in(self.doc, None, {"id": "nieuw002", "soort": "kop", "niveau": 1, "stijl": "Heading 1", "tekst": "Bovenaan"})
        n = self.R.blokken(self.doc)
        self.assertEqual([x["tekst"] for x in n], ["Bovenaan", "Nota", "Aanleiding", "Tussenin", "Voorstel"])
        self.assertEqual([x["id"] for x in n], ["nieuw002", b[0]["id"], b[1]["id"], "nieuw001", b[2]["id"]])
        self.assertEqual(n[0]["soort"], "kop")
        self.assertEqual(n[3]["soort"], "alinea")
        # Elk anker omspant precies zijn eigen alinea.
        for x in n:
            self.assertEqual(self.R._bladwijzer(self.doc, x["id"]).getAnchor().getString(), x["tekst"])

    def test_verwijderen(self):
        b = self.R.ankers_leggen(self.doc)
        self.R.verwijder(self.doc, b[1]["id"])
        n = self.R.blokken(self.doc)
        self.assertEqual([x["tekst"] for x in n], ["Nota", "Voorstel"])
        self.assertEqual(n[0]["soort"], "kop")
        self.R.verwijder(self.doc, b[0]["id"])
        n = self.R.blokken(self.doc)
        self.assertEqual([(x["id"], x["tekst"], x["soort"]) for x in n], [(b[2]["id"], "Voorstel", "alinea")])

    def test_teller_telt_elke_wijziging(self):
        if not hasattr(self.R, "Teller"):
            self.skipTest("de teller zit in Collabora in de brug (onModified)")
        t = self.R.Teller(self.doc)
        b = self.R.ankers_leggen(self.doc)
        n0 = t.n
        self.R.schrijf_blok(self.doc, dict(b[1], tekst="een"))
        n1 = t.n
        self.doc.setModified(False)
        self.R.schrijf_blok(self.doc, dict(b[1], tekst="twee"))
        n2 = t.n
        tekst = self.doc.getText()
        tekst.insertString(tekst.getEnd(), "!", False)
        n3 = t.n
        t.los()
        self.assertTrue(n0 < n1 < n2 < n3, (n0, n1, n2, n3))

    def test_cursor_en_ga_naar(self):
        b = self.R.ankers_leggen(self.doc)
        self.R.ga_naar(self.doc, b[2]["id"], 3)
        self.assertEqual(self.R.cursor(self.doc), {"id": b[2]["id"], "kolom": 3})

    def test_ankers_overleven_opslaan_en_openen(self):
        b = self.R.ankers_leggen(self.doc)
        self.R.vergrendel(self.doc, b[1]["id"])
        self.R.ruim_op(self.doc)
        for ext, filter_ in (("odt", "writer8"), ("docx", "MS Word 2007 XML")):
            pad = os.path.join(tempfile.mkdtemp(), "x." + ext)
            url = uno.systemPathToFileUrl(pad)
            self.doc.storeToURL(url, (p("FilterName", filter_),))
            desktop = self.ctx.ServiceManager.createInstanceWithContext("com.sun.star.frame.Desktop", self.ctx)
            d2 = desktop.loadComponentFromURL(url, "_blank", 0, (p("Hidden", True),))
            try:
                self.assertEqual([x["id"] for x in self.R.blokken(d2)], [x["id"] for x in b], ext)
                self.assertEqual(self.R.grendels(d2), [], ext)
            finally:
                d2.close(True)

    # --- opmaak in de tekst en gedeelde stijlnamen (RTC 1 en 2) ---------------------

    def _maak_opmaak(self):
        """'Het college besluit vandaag.' met 'college' vet (direct) en een lettertype op 'vandaag'."""
        doc = nieuw(self.ctx, [("Het college besluit vandaag.", "Standard"), ("Kop", "Heading 1")])
        t = doc.getText()
        c = t.createTextCursor()
        c.gotoStart(False)
        c.goRight(4, False)
        c.goRight(7, True)
        c.CharWeight = 150.0
        c.gotoStart(False)
        c.goRight(20, False)
        c.goRight(7, True)
        c.CharFontName = "DejaVu Serif"
        return doc

    def test_stukken_alleen_directe_opmaak(self):
        doc = self._maak_opmaak()
        try:
            b = self.R.ankers_leggen(doc)
            self.assertEqual(b[0]["stukken"], [{"t": "Het "}, {"t": "college", "a": {"b": True}}, {"t": " besluit vandaag."}])
            # Een kop is vet door de stijl, niet direct: geen kenmerk.
            self.assertEqual(b[1].get("stukken"), [{"t": "Kop"}])
            self.assertEqual((b[0]["stijl"], b[1]["stijl"]), ("standaard", "kop1"))
        finally:
            doc.close(True)

    def test_bewerkingen_tekst_en_opmaak_lettertype_blijft(self):
        doc = self._maak_opmaak()
        try:
            b = self.R.ankers_leggen(doc)[0]
            bw = [
                {"soort": "weg", "pos": 0, "n": 4},
                {"soort": "erbij", "pos": 0, "tekst": "Nu ", "a": {"i": True}},
                {"soort": "opmaak", "pos": 3, "n": 7, "a": {}},
                {"soort": "opmaak", "pos": 11, "n": 7, "a": {"u": True, "link": "https://haarlem.nl"}},
            ]
            self.R.pas_toe(doc, b["id"], bw, dict(b, stijl="citaat"))
            n = self.R.blokken(doc)[0]
            self.assertEqual(n["tekst"], "Nu college besluit vandaag.")
            self.assertEqual(n["stukken"], [{"t": "Nu ", "a": {"i": True}}, {"t": "college "}, {"t": "besluit", "a": {"u": True, "link": "https://haarlem.nl"}}, {"t": " vandaag."}])
            self.assertEqual(n["stijl"], "citaat")
            self.assertEqual(n["id"], b["id"])
            self.assertEqual(self.R._bladwijzer(doc, b["id"]).getAnchor().getString(), n["tekst"])
            # Het lettertype op "vandaag" (geen kenmerk van het model) staat er nog.
            c = doc.getText().createTextCursor()
            c.gotoStart(False)
            c.goRight(19, False)
            c.goRight(7, True)
            self.assertEqual(c.getString(), "vandaag")
            self.assertEqual(c.CharFontName, "DejaVu Serif")
        finally:
            doc.close(True)

    def test_schrijven_en_invoegen_met_opmaak(self):
        b = self.R.ankers_leggen(self.doc)
        stukken = [{"t": "Zie "}, {"t": "bijlage", "a": {"b": True, "i": True}}, {"t": "."}]
        self.R.schrijf_blok(self.doc, dict(b[1], tekst="Zie bijlage.", stukken=stukken))
        self.R.voeg_in(self.doc, b[1]["id"], {"id": "nieuw003", "soort": "alinea", "niveau": 0, "stijl": "standaard", "tekst": "x2", "stukken": [{"t": "x"}, {"t": "2", "a": {"sup": True}}]})
        n = self.R.blokken(self.doc)
        self.assertEqual(n[1]["stukken"], stukken)
        self.assertEqual(n[2]["stukken"], [{"t": "x"}, {"t": "2", "a": {"sup": True}}])

    def test_gedeelde_stijlnamen(self):
        if self.R is not rtc:
            self.assertEqual(self.R.blokken(self.doc)[0]["stijl"], "kop1")
            return
        self.assertEqual(rtc.naar_gedeeld("Heading 3"), "kop3")
        self.assertEqual(rtc.naar_gedeeld("Text Body"), "platte-tekst")
        self.assertEqual(rtc.naar_gedeeld("Haarlem Tussenkop"), "eigen:Haarlem Tussenkop")
        self.assertEqual(rtc.kandidaten("eigen:Haarlem Tussenkop"), ["Haarlem Tussenkop"])
        self.assertEqual(rtc.kandidaten("kop2"), ["Heading 2"])
        # Een eigen stijl uit het sjabloon gaat één op één mee.
        stijlen = self.doc.getStyleFamilies().getByName("ParagraphStyles")
        s = self.doc.createInstance("com.sun.star.style.ParagraphStyle")
        stijlen.insertByName("Haarlem Tussenkop", s)
        b = self.R.ankers_leggen(self.doc)
        self.R.schrijf_blok(self.doc, dict(b[2], stijl="eigen:Haarlem Tussenkop"))
        self.assertEqual(self.R.blokken(self.doc)[2]["stijl"], "eigen:Haarlem Tussenkop")

    def test_opmaakprofielen_afdruk_en_overnemen(self):
        if self.R is not rtc:
            self.skipTest("overnemen alleen in LibreOffice op de eigen computer")
        import base64
        a0 = rtc.stijl_afdruk(self.doc)
        self.assertEqual(rtc.stijl_afdruk(self.doc), a0, "gelijk zolang niets verandert")
        # Gewone tekstwijziging: afdruk gelijk.
        b = rtc.ankers_leggen(self.doc)
        rtc.schrijf_blok(self.doc, dict(b[1], tekst="Andere tekst"))
        self.assertEqual(rtc.stijl_afdruk(self.doc), a0)
        # Een ander document met een grotere Heading 1: dat is de "vastgelegde versie".
        ander = nieuw(self.ctx, [("Nota", "Heading 1"), ("Iets anders", "Standard")])
        try:
            ander.getStyleFamilies().getByName("ParagraphStyles").getByName("Heading 1").CharHeight = 26.0
            pad = os.path.join(tempfile.mkdtemp(), "versie.odt")
            ander.storeToURL(uno.systemPathToFileUrl(pad), (p("FilterName", "writer8"),))
        finally:
            ander.close(True)
        with open(pad, "rb") as f:
            inhoud = base64.b64encode(f.read()).decode()
        rtc.neem_stijlen_over(self.doc, inhoud, "odt")
        self.assertEqual(self.doc.getStyleFamilies().getByName("ParagraphStyles").getByName("Heading 1").CharHeight, 26.0)
        self.assertNotEqual(rtc.stijl_afdruk(self.doc), a0)
        # De tekst en de ankers blijven.
        self.assertEqual([x["tekst"] for x in rtc.blokken(self.doc)], ["Nota", "Andere tekst", "Voorstel"])
        self.assertEqual([x["id"] for x in rtc.blokken(self.doc)], [x["id"] for x in b])

    def test_snel_lezen_en_wachten(self):
        if self.R is not rtc:
            self.assertEqual(self.R._roep(self.doc, "snelle-stand")["aantal"], 3)
            b = self.R.ankers_leggen(self.doc)
            self.assertEqual(self.R._roep(self.doc, "blok", {"id": b[1]["id"]})["tekst"], "Aanleiding")
            self.assertIsNone(self.R._roep(self.doc, "blok", {"id": "bestaatniet"}))
            return
        import threading
        b = rtc.ankers_leggen(self.doc)
        self.assertEqual(rtc.aantal_alineas(self.doc), 3)
        self.assertEqual(rtc.lees_blok(self.doc, b[1]["id"])["tekst"], "Aanleiding")
        self.assertIsNone(rtc.lees_blok(self.doc, "bestaatniet"))
        t = rtc.Teller(self.doc)
        try:
            # Zonder gebeurtenis: wachten tot de tijd om is.
            t0 = time.time()
            self.assertEqual(t.wacht(t.n, t.c, 0.3), {"n": t.n, "c": t.c})
            self.assertGreaterEqual(time.time() - t0, 0.25)
            # Een wijziging maakt de wachtende meteen wakker.
            n0, c0 = t.n, t.c
            uit = {}
            th = threading.Thread(target=lambda: uit.update(t.wacht(n0, c0, 10)))
            th.start()
            time.sleep(0.1)
            t0 = time.time()
            rtc.schrijf_blok(self.doc, dict(b[1], tekst="Snel"))
            th.join(5)
            self.assertLess(time.time() - t0, 1.0)
            self.assertNotEqual(uit["n"], n0)
            # Na Enter: één alinea meer.
            rtc.voeg_in(self.doc, b[1]["id"], {"id": "snel0001", "soort": "alinea", "niveau": 0, "stijl": "standaard", "tekst": "x"})
            self.assertEqual(rtc.aantal_alineas(self.doc), 4)
        finally:
            t.los()

    def test_snelheid_groot_document(self):
        doc = nieuw(self.ctx, [("Alinea %d met wat tekst om te lezen" % i, "Standard") for i in range(300)])
        try:
            t0 = time.time()
            self.R.ankers_leggen(doc)
            t1 = time.time()
            self.R.blokken(doc)
            t2 = time.time()
            print("\n  300 alinea's: ankers %.2f s, lezen %.2f s (via de socket; in de extensie sneller)" % (t1 - t0, t2 - t1))
        finally:
            doc.close(True)


if __name__ == "__main__":
    unittest.main(verbosity=2)
