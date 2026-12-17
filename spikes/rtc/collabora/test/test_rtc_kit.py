# -*- coding: utf-8 -*-
"""Spike W1 (RTC 0.1): S1 ankers, S2 blok vervangen, S3 cursor, S4 grendel.

Draait kit-rtc.js in QuickJS tegen een echte LibreOffice, met dezelfde brug
naar PyUNO als collabora-extensie/test/test_kit.py. LibreOffice is de motor
van Collabora; wat hier werkt, werkt in Collabora tenzij JS-UNO daar anders
is (zie de README van de collabora-extensie).

Start eerst: soffice --headless --accept="socket,host=127.0.0.1,port=2002;urp;"
Draai:       python3 -m pytest -s spikes/rtc/collabora/test
De meetwaarden (tijden) staan in de uitvoer met -s.
"""
import json, os, re, sys, tempfile, time, unittest, zipfile

import quickjs
import uno
from com.sun.star.beans import PropertyValue

hier = os.path.dirname(__file__)
wortel = os.path.join(hier, "..", "..", "..", "..")
sys.path[:0] = [
    os.path.join(wortel, "collabora-extensie", "test"),
    os.path.join(wortel, "libreoffice-extensie", "pythonpath"),
    os.path.join(wortel, "libreoffice-extensie", "test"),
]
from test_kit import SHIM, Brug  # noqa: E402
from test_document import verbind, maak_document  # noqa: E402

KIT = open(os.path.join(hier, "..", "kit-rtc.js"), encoding="utf-8").read()


def p(naam, waarde):
    x = PropertyValue(); x.Name = naam; x.Value = waarde; return x


FILTERS = {"docx": "MS Word 2007 XML", "odt": "writer8"}


class Rtc:
    """kit-rtc.js in QuickJS, gekoppeld aan één document."""

    def __init__(self, ctx, doc):
        self.js = quickjs.Context()
        self.js.add_callable("__uno", Brug(ctx, doc))
        self.js.eval(SHIM)
        self.js.eval(KIT)

    def __call__(self, opdracht, a=None):
        r = json.loads(self.js.eval("JSON.stringify(oaRtc(%s, %s))" % (json.dumps(opdracht), json.dumps(a))))
        if not r["ok"]:
            raise AssertionError(r)
        return r["waarde"]


def tekstblokken(blokken):
    return [b for b in blokken if b["soort"] != "eenheid"]


class Test(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.ctx = verbind()
        cls.desktop = cls.ctx.ServiceManager.createInstanceWithContext("com.sun.star.frame.Desktop", cls.ctx)
        cls.map = tempfile.mkdtemp(prefix="rtc-spike-")

    def setUp(self):
        self.docs = []
        self.doc = self.houd(maak_document(self.ctx))
        self.rtc = Rtc(self.ctx, self.doc)

    def tearDown(self):
        for d in self.docs:
            try:
                d.close(True)
            except Exception:
                pass

    def houd(self, doc):
        self.docs.append(doc)
        return doc

    def bewaar(self, doc, soort):
        pad = os.path.join(self.map, "%s-%d.%s" % (self._testMethodName, len(self.docs), soort))
        doc.storeToURL(uno.systemPathToFileUrl(pad), (p("FilterName", FILTERS[soort]),))
        return pad

    def open(self, pad):
        doc = self.houd(self.desktop.loadComponentFromURL(uno.systemPathToFileUrl(pad), "_blank", 0, (p("Hidden", True),)))
        return doc, Rtc(self.ctx, doc)

    # --- S1: ankers --------------------------------------------------------
    def test_s1_ankers_per_alinea_uniek_en_stabiel(self):
        t0 = time.perf_counter()
        eerst = self.rtc("ankers-leggen")
        duur = time.perf_counter() - t0
        tb = tekstblokken(eerst)
        self.assertTrue(all(b["id"] for b in tb))
        self.assertEqual(len({b["id"] for b in tb}), len(tb))
        # Opnieuw leggen maakt geen nieuwe ankers.
        self.assertEqual(self.rtc("ankers-leggen"), eerst)
        print("\nS1 ankers leggen: %d alinea's in %.0f ms" % (len(tb), duur * 1000))

    def rondje(self, soorten):
        voor = tekstblokken(self.rtc("ankers-leggen"))
        doc, rtc = self.doc, self.rtc
        for soort in soorten:
            pad = self.bewaar(doc, soort)
            doc, rtc = self.open(pad)
        na = tekstblokken(rtc("blokken"))
        return voor, na, rtc

    def vergelijk(self, voor, na):
        self.assertEqual([b["id"] for b in na], [b["id"] for b in voor])
        self.assertEqual([b["tekst"] for b in na], [b["tekst"] for b in voor])
        self.assertEqual([b["soort"] for b in na], [b["soort"] for b in voor])

    def test_s1_rondje_odt(self):
        self.vergelijk(*self.rondje(["odt"])[:2])

    def test_s1_rondje_docx(self):
        self.vergelijk(*self.rondje(["docx"])[:2])

    def test_s1_rondje_docx_odt_docx(self):
        self.vergelijk(*self.rondje(["docx", "odt", "docx"])[:2])

    def test_s1_bladwijzers_in_docx_verborgen_en_om_de_alinea(self):
        self.rtc("ankers-leggen")
        pad = self.bewaar(self.doc, "docx")
        xml = zipfile.ZipFile(pad).read("word/document.xml").decode("utf-8")
        namen = re.findall(r'<w:bookmarkStart[^>]*w:name="(_oa_[^"]+)"', xml)
        self.assertTrue(namen, "geen _oa_-bladwijzers in de docx")
        # Elke bladwijzer met tekst begint en eindigt in dezelfde alinea (<w:p>).
        # Bevinding: bij een lege alinea schrijft LibreOffice een extra
        # bookmarkStart zonder bookmarkEnd; zie de lijst met bevindingen.
        los = []
        for alinea in re.findall(r"<w:p[ >].*?</w:p>", xml, flags=re.S):
            for bid in re.findall(r'<w:bookmarkStart[^>]*w:id="(\d+)"[^>]*w:name="_oa_', alinea):
                if not re.search(r'<w:bookmarkEnd[^>]*w:id="%s"' % bid, alinea):
                    leeg = "<w:t" not in alinea
                    los.append((bid, leeg))
        self.assertTrue(all(leeg for _bid, leeg in los), "open bladwijzer in een alinea met tekst: %s" % los)
        if los:
            print("\nS1 bevinding: %d bookmarkStart zonder bookmarkEnd, alle in lege alinea's" % len(los))

    def test_s1_docx_zoals_word_hem_schrijft(self):
        """Een docx met _oa_-bladwijzers zoals Word ze schrijft, open in LibreOffice en terug."""
        pad = os.path.join(self.map, "word.docx")
        maak_word_docx(pad, [("Heading1", "Aanleiding", "w1"), (None, "Eerste alinea.", "w2"), (None, "Tweede alinea.", "w3")])
        doc, rtc = self.open(pad)
        b = tekstblokken(rtc("ankers-leggen"))
        self.assertEqual([x["id"] for x in b[:3]], ["w1", "w2", "w3"])
        pad2 = self.bewaar(doc, "docx")
        _doc2, rtc2 = self.open(pad2)
        self.assertEqual([x["id"] for x in tekstblokken(rtc2("blokken"))[:3]], ["w1", "w2", "w3"])

    def test_s1_s2_groot_document(self):
        """Meet ankers leggen en vervangen in een document van 300 alinea's."""
        tekst = self.doc.getText()
        for i in range(300):
            tekst.insertString(tekst.getEnd(), "Alinea %d met wat tekst om mee te werken." % i, False)
            tekst.insertControlCharacter(tekst.getEnd(), 0, False)
        t0 = time.perf_counter()
        tb = tekstblokken(self.rtc("ankers-leggen"))
        leggen = time.perf_counter() - t0
        t0 = time.perf_counter()
        self.rtc("blokken")
        lezen = time.perf_counter() - t0
        doel = tb[len(tb) // 2]
        t0 = time.perf_counter()
        self.rtc("schrijf-blok", dict(doel, tekst="Midden vervangen."))
        vervangen = time.perf_counter() - t0
        print("\nS1/S2 groot (%d alinea's): leggen %.0f ms, alles lezen %.0f ms, een blok vervangen %.0f ms"
              % (len(tb), leggen * 1000, lezen * 1000, vervangen * 1000))

    # --- S2: blok vervangen -------------------------------------------------
    def test_s2_blok_vervangen_raakt_alleen_dat_blok(self):
        voor = tekstblokken(self.rtc("ankers-leggen"))
        doel = next(b for b in voor if b["soort"] == "alinea" and b["tekst"])
        nieuw = dict(doel, tekst="Vervangen door een collega in een andere editor.")
        t0 = time.perf_counter()
        r = self.rtc("schrijf-blok", nieuw)
        duur = time.perf_counter() - t0
        na = tekstblokken(self.rtc("blokken"))
        self.assertEqual([b["id"] for b in na], [b["id"] for b in voor])
        for v, n in zip(voor, na):
            self.assertEqual(n["tekst"], nieuw["tekst"] if v["id"] == doel["id"] else v["tekst"])
            self.assertEqual(n["stijl"], v["stijl"])
        print("\nS2 blok vervangen: %.0f ms (anker hersteld: %s)" % (duur * 1000, r["hersteld"]))

    def test_s2_lege_tekst_en_stijl(self):
        voor = tekstblokken(self.rtc("ankers-leggen"))
        doel = next(b for b in voor if b["soort"] == "alinea" and b["tekst"])
        self.rtc("schrijf-blok", dict(doel, tekst=""))
        self.rtc("schrijf-blok", dict(doel, tekst="Nu een kop.", stijl="Heading 2"))
        na = {b["id"]: b for b in tekstblokken(self.rtc("blokken"))}
        self.assertEqual(na[doel["id"]]["tekst"], "Nu een kop.")
        self.assertEqual((na[doel["id"]]["soort"], na[doel["id"]]["niveau"]), ("kop", 2))

    def test_s2_vingerafdrukken_gelijk_na_rondje(self):
        self.rtc("ankers-leggen")
        voor = self.rtc("vingerafdrukken")
        _doc, rtc = self.open(self.bewaar(self.doc, "docx"))
        self.assertEqual(rtc("vingerafdrukken"), voor)

    # --- S3: cursor ---------------------------------------------------------
    def test_s3_cursor_blijft_bij_vervangen_ander_blok(self):
        tb = [b for b in tekstblokken(self.rtc("ankers-leggen")) if b["soort"] == "alinea" and len(b["tekst"]) > 5]
        eigen, ander = tb[0], tb[1]
        self.rtc("zet-cursor", {"id": eigen["id"], "kolom": 3})
        self.assertEqual(self.rtc("cursor"), {"id": eigen["id"], "kolom": 3})
        self.rtc("schrijf-blok", dict(ander, tekst="Een veel langere tekst dan er eerst stond, van een collega."))
        self.assertEqual(self.rtc("cursor"), {"id": eigen["id"], "kolom": 3})

    # --- S4: grendel --------------------------------------------------------
    def test_s4_grendel_zetten_en_opheffen(self):
        voor = tekstblokken(self.rtc("ankers-leggen"))
        doel = next(b for b in voor if b["soort"] == "alinea" and b["tekst"])
        self.rtc("vergrendel", {"id": doel["id"], "wie": "Ans"})
        self.assertEqual(self.rtc("grendels"), [doel["id"]])
        tijdens = tekstblokken(self.rtc("blokken"))
        self.assertEqual([(b["id"], b["tekst"]) for b in tijdens], [(b["id"], b["tekst"]) for b in voor])
        self.assertEqual(self.rtc("ontgrendel", {"id": doel["id"]}), {"was": True})
        self.assertEqual(self.rtc("grendels"), [])
        na = tekstblokken(self.rtc("blokken"))
        self.assertEqual([(b["id"], b["tekst"]) for b in na], [(b["id"], b["tekst"]) for b in voor])

    def test_s4_beveiligde_sectie_weigert_invoer_via_de_ui(self):
        """Typen in een beveiligde sectie via de dispatcher (zoals de gebruiker) mag niets wijzigen."""
        tb = tekstblokken(self.rtc("ankers-leggen"))
        doel = next(b for b in tb if b["soort"] == "alinea" and b["tekst"])
        self.rtc("vergrendel", {"id": doel["id"]})
        self.rtc("zet-cursor", {"id": doel["id"], "kolom": 1})
        typ(self.ctx, self.doc, "XYZ")
        na = {b["id"]: b for b in tekstblokken(self.rtc("blokken"))}
        self.assertEqual(na[doel["id"]]["tekst"], doel["tekst"])
        # Na ontgrendelen kan het wel.
        self.rtc("ontgrendel", {"id": doel["id"]})
        self.rtc("zet-cursor", {"id": doel["id"], "kolom": 1})
        typ(self.ctx, self.doc, "XYZ")
        na = {b["id"]: b for b in tekstblokken(self.rtc("blokken"))}
        self.assertIn("XYZ", na[doel["id"]]["tekst"])

    def test_s4_grendel_niet_in_bestand_na_opheffen(self):
        tb = tekstblokken(self.rtc("ankers-leggen"))
        doel = next(b for b in tb if b["soort"] == "alinea" and b["tekst"])
        self.rtc("vergrendel", {"id": doel["id"]})
        self.rtc("ontgrendel", {"id": doel["id"]})
        pad = self.bewaar(self.doc, "odt")
        xml = zipfile.ZipFile(pad).read("content.xml").decode("utf-8")
        self.assertNotIn("_oa_grendel_", xml)

    def test_s4_grendel_komt_mee_bij_opslaan_tijdens_sessie(self):
        """Bevinding: wie opslaat terwijl een grendel staat, slaat de sectie mee op."""
        tb = tekstblokken(self.rtc("ankers-leggen"))
        doel = next(b for b in tb if b["soort"] == "alinea" and b["tekst"])
        self.rtc("vergrendel", {"id": doel["id"]})
        odt = zipfile.ZipFile(self.bewaar(self.doc, "odt")).read("content.xml").decode("utf-8")
        docx = zipfile.ZipFile(self.bewaar(self.doc, "docx")).read("word/document.xml").decode("utf-8")
        in_odt = "_oa_grendel_" in odt
        in_docx = bool(re.search(r"w:sectPr|w:permStart|_oa_grendel_", docx.split("<w:body>")[1].rsplit("<w:sectPr", 1)[0]))
        print("\nS4 bevinding: grendel in odt: %s, sporen in docx: %s" % (in_odt, in_docx))
        self.assertTrue(in_odt)


def typ(ctx, doc, tekst):
    """Typ via de dispatcher, zoals toetsaanslagen van de gebruiker."""
    smgr = ctx.ServiceManager
    dispatcher = smgr.createInstanceWithContext("com.sun.star.frame.DispatchHelper", ctx)
    frame = doc.getCurrentController().getFrame()
    dispatcher.executeDispatch(frame, ".uno:InsertText", "", 0, (p("Text", tekst),))


def maak_word_docx(pad, alineas):
    """Minimale docx met per alinea een bladwijzer _oa_<id>, zoals Word die schrijft."""
    body = []
    for n, (stijl, tekst, id_) in enumerate(alineas):
        ppr = '<w:pPr><w:pStyle w:val="%s"/></w:pPr>' % stijl if stijl else ""
        body.append(
            '<w:p>%s<w:bookmarkStart w:id="%d" w:name="_oa_%s"/><w:r><w:t>%s</w:t></w:r><w:bookmarkEnd w:id="%d"/></w:p>'
            % (ppr, n, id_, tekst, n)
        )
    doc = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>%s</w:body></w:document>'
        % "".join(body)
    )
    with zipfile.ZipFile(pad, "w") as z:
        z.writestr("[Content_Types].xml",
                   '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                   '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                   '<Default Extension="xml" ContentType="application/xml"/>'
                   '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
        z.writestr("_rels/.rels",
                   '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                   '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
        z.writestr("word/document.xml", doc)


if __name__ == "__main__":
    unittest.main()
