# -*- coding: utf-8 -*-
"""kit-rtc.js (samen bewerken in Collabora) met dezelfde toetsen als oa_rtc.py.

Draait pakket/kit-rtc.js in QuickJS tegen een echte LibreOffice, met de brug
naar PyUNO uit test_kit.py, en voert daarop libreoffice-extensie/test/test_rtc.py uit.

    soffice --headless --accept="socket,host=127.0.0.1,port=2002;urp;" &
    python3 -m pytest collabora-extensie/test/test_kit_rtc.py
"""
import json, os, sys, unittest

import quickjs

hier = os.path.dirname(__file__)
sys.path[:0] = [
    hier,
    os.path.join(hier, "..", "..", "libreoffice-extensie", "pythonpath"),
    os.path.join(hier, "..", "..", "libreoffice-extensie", "test"),
]
from test_kit import SHIM, Brug  # noqa: E402
import test_rtc  # noqa: E402

KIT = open(os.path.join(hier, "..", "pakket", "kit-rtc.js"), encoding="utf-8").read()
# Opsommingen (FontSlant) zoals JS-UNO ze aanbiedt: uno.idl.<module>.<Enum>.<WAARDE>.
ENUMS = """
uno.idl.com.sun.star.awt = { FontSlant: { ITALIC: { __enum: "com.sun.star.awt.FontSlant", value: "ITALIC" }, NONE: { __enum: "com.sun.star.awt.FontSlant", value: "NONE" } } };
"""


class KitRtc:
    """Dezelfde functies als oa_rtc, uitgevoerd door kit-rtc.js (één QuickJS per document)."""

    GRENDEL = "_oa_grendel_"

    def __init__(self, ctx):
        self.ctx = ctx
        self.js = {}

    def _roep(self, doc, opdracht, a=None):
        sleutel = id(doc)
        if sleutel not in self.js:
            js = quickjs.Context()
            js.add_callable("__uno", Brug(self.ctx, doc))
            js.eval(SHIM)
            js.eval(ENUMS)
            js.eval(KIT)
            self.js[sleutel] = (doc, js)
        r = json.loads(self.js[sleutel][1].eval("JSON.stringify(oaRtc(%s, %s))" % (json.dumps(opdracht), json.dumps(a))))
        if not r["ok"]:
            raise AssertionError(r)
        return r["waarde"]

    def ankers_leggen(self, doc):
        return self._roep(doc, "ankers-leggen")

    def blokken(self, doc):
        return self._roep(doc, "blokken")

    def schrijf_blok(self, doc, b):
        return self._roep(doc, "schrijf-blok", b)

    def pas_toe(self, doc, id_, bewerkingen, b):
        return self._roep(doc, "pas-toe", {"id": id_, "bewerkingen": bewerkingen, "blok": b})

    def voeg_in(self, doc, na, b):
        return self._roep(doc, "voeg-in", {"na": na, "blok": b})

    def verwijder(self, doc, id_):
        return self._roep(doc, "verwijder", {"id": id_})

    def vergrendel(self, doc, id_, wie=None):
        return self._roep(doc, "vergrendel", {"id": id_, "wie": wie})

    def ontgrendel(self, doc, id_):
        return self._roep(doc, "ontgrendel", {"id": id_})

    def grendels(self, doc):
        return self._roep(doc, "grendels")

    def cursor(self, doc):
        return self._roep(doc, "cursor")

    def ga_naar(self, doc, id_, kolom=0):
        return self._roep(doc, "ga-naar", {"id": id_, "kolom": kolom})

    def ruim_op(self, doc):
        return self._roep(doc, "ruim-op")

    def _bladwijzer(self, doc, id_):
        return doc.getBookmarks().getByName("_oa_" + id_)


class TestKitRtc(test_rtc.TestRtc):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.R = KitRtc(cls.ctx)

    def test_stijl_afdruk_in_de_kit(self):
        a0 = self.R._roep(self.doc, "stijl-afdruk")
        self.assertEqual(self.R._roep(self.doc, "stijl-afdruk"), a0)
        self.doc.getStyleFamilies().getByName("ParagraphStyles").getByName("Heading 1").CharHeight = 30.0
        self.assertNotEqual(self.R._roep(self.doc, "stijl-afdruk"), a0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
