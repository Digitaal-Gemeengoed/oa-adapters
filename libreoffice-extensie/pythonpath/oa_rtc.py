# -*- coding: utf-8 -*-
"""Samen bewerken (RTC 0.1) in Writer: ankers, blokken, grendels, cursor.

Dezelfde werking als spikes/rtc/collabora/kit-rtc.js (Collabora), hier in
Python voor LibreOffice op de eigen computer. Zie het ontwerp
claude/OA-ontwerp-samen-bewerken.md, "De adapter".

- Een anker is een bladwijzer "_oa_<id>" die precies één alinea omspant.
- Een grendel is een beveiligde sectie "_oa_grendel_<id>" om die alinea.
  Beveiligd houdt typen tegen, niet de API: wat een ander in die alinea
  schrijft, zet deze module er gewoon in.
- Tabellen en andere eenheden doen in 0.1 niet mee.
"""
import random
import string
import threading

import uno
import unohelper
from com.sun.star.text.ControlCharacter import PARAGRAPH_BREAK
from com.sun.star.util import XModifyListener
from com.sun.star.view import XSelectionChangeListener

VOORVOEGSEL = "_oa_"
GRENDEL = "_oa_grendel_"
_TEKENS = string.ascii_lowercase + string.digits

# --- alineastijlen in de gedeelde naam ------------------------------------------
# De API van LibreOffice geeft de programmatische (Engelse) namen, ook in een
# Nederlandse LibreOffice. Ingebouwde stijlen krijgen een gedeelde naam; een stijl
# uit het sjabloon heet "eigen:<naam>". Zelfde tabel als in kit-rtc.js.
_GEDEELD = {
    "Standard": "standaard", "Default Paragraph Style": "standaard", "Normal": "standaard",
    "Text Body": "platte-tekst", "Text body": "platte-tekst", "Body Text": "platte-tekst",
    "Title": "titel", "Subtitle": "ondertitel",
    "Quotations": "citaat", "Quote": "citaat",
    "List Bullet": "lijst-opsomming", "List Number": "lijst-nummering", "List Paragraph": "lijstalinea",
    "Caption": "bijschrift", "Heading": "kop",
}
_EIGEN = {
    "standaard": ["Standard"], "platte-tekst": ["Body Text", "Text Body", "Text body"],
    "titel": ["Title"], "ondertitel": ["Subtitle"], "citaat": ["Quotations", "Quote"],
    "lijst-opsomming": ["List Bullet"], "lijst-nummering": ["List Number"], "lijstalinea": ["List Paragraph"],
    "bijschrift": ["Caption"], "kop": ["Heading"],
}


def naar_gedeeld(naam):
    naam = naam or ""
    if naam.startswith("Heading ") and naam[8:].isdigit():
        return "kop%d" % int(naam[8:])
    return _GEDEELD.get(naam, "eigen:" + naam if naam else "standaard")


def kandidaten(gedeeld):
    gedeeld = gedeeld or ""
    if gedeeld.startswith("eigen:"):
        return [gedeeld[6:]]
    if gedeeld.startswith("kop") and gedeeld[3:].isdigit():
        return ["Heading %d" % int(gedeeld[3:])]
    return _EIGEN.get(gedeeld, [gedeeld] if gedeeld else [])


class NietGevonden(Exception):
    pass


# --- wijzigingsteller --------------------------------------------------------------

class Teller(unohelper.Base, XModifyListener, XSelectionChangeListener):
    """Telt wijzigingen en cursorbewegingen, zodat het paneel niet elke tik alles
    leest, en meldt ze meteen aan wie wacht (wacht(): lang wachten op de brug)."""

    def __init__(self, doc):
        self.n = 0
        self.c = 0
        self.doc = doc
        self._gebeurd = threading.Condition()
        doc.addModifyListener(self)
        self.controller = None
        try:
            self.controller = doc.getCurrentController()
            self.controller.addSelectionChangeListener(self)
        except Exception:
            self.controller = None

    def _meld(self):
        with self._gebeurd:
            self._gebeurd.notify_all()

    def modified(self, ev):
        self.n += 1
        self._meld()

    def selectionChanged(self, ev):
        self.c += 1
        self._meld()

    def disposing(self, ev):
        pass

    def wacht(self, n, c, seconden=20.0):
        """Wacht (niet op de hoofdthread) tot n of c verandert, of tot de tijd om is."""
        with self._gebeurd:
            self._gebeurd.wait_for(lambda: self.n != n or self.c != c, timeout=seconden)
        return {"n": self.n, "c": self.c}

    def los(self):
        try:
            self.doc.removeModifyListener(self)
        except Exception:
            pass
        try:
            if self.controller is not None:
                self.controller.removeSelectionChangeListener(self)
        except Exception:
            pass
        self._meld()


# --- hulp ----------------------------------------------------------------------------

def _nieuw_id():
    return "".join(random.choice(_TEKENS) for _ in range(8))


def _alle(opsomming):
    while opsomming.hasMoreElements():
        yield opsomming.nextElement()


def _alineas(doc):
    """Alinea's op het hoogste niveau (ook die in een sectie); tabellen niet."""
    for el in _alle(doc.getText().createEnumeration()):
        if el.supportsService("com.sun.star.text.Paragraph"):
            yield el


def anker_van(alinea):
    """Id van de _oa_-bladwijzer die in deze alinea begint, of None."""
    for stuk in _alle(alinea.createEnumeration()):
        if stuk.TextPortionType != "Bookmark" or not stuk.IsStart:
            continue
        naam = stuk.Bookmark.getName()
        if naam.startswith(VOORVOEGSEL) and not naam.startswith(GRENDEL):
            return naam[len(VOORVOEGSEL):]
    return None


def soort_van(alinea):
    stijl = alinea.ParaStyleName or ""
    try:
        niveau = int(alinea.OutlineLevel or 0)
    except Exception:
        niveau = 0
    if niveau > 0:
        return "kop", min(niveau, 6), stijl
    if (alinea.NumberingStyleName or "") and alinea.NumberingIsNumber:
        return "lijst", int(alinea.NumberingLevel or 0) + 1, stijl
    return "alinea", 0, stijl


def _blok(alinea, id_):
    soort, niveau, stijl = soort_van(alinea)
    tekst = alinea.getString()
    b = {"id": id_, "soort": soort, "niveau": niveau, "stijl": naar_gedeeld(stijl), "tekst": tekst}
    stukken = lees_stukken(alinea)
    if stukken is not None and "".join(x["t"] for x in stukken) == tekst:
        b["stukken"] = stukken
    return b


# --- directe opmaak in de tekst --------------------------------------------------
# Alleen directe opmaak telt (wat de alineastijl geeft niet), zoals in opmaak.ts.

def _direct(obj, naam):
    try:
        return obj.getPropertyState(naam).value == "DIRECT_VALUE"
    except Exception:
        return False


def kenmerken_van(obj):
    a = {}
    if _direct(obj, "CharWeight") and float(obj.CharWeight) >= 150:
        a["b"] = True
    if _direct(obj, "CharPosture") and obj.CharPosture.value not in ("NONE", "DONTKNOW"):
        a["i"] = True
    if _direct(obj, "CharUnderline") and int(obj.CharUnderline) not in (0, 18):
        a["u"] = True
    if _direct(obj, "CharStrikeout") and int(obj.CharStrikeout) not in (0, 3):
        a["s"] = True
    if _direct(obj, "CharEscapement"):
        e = int(obj.CharEscapement)
        if e > 0:
            a["sup"] = True
        elif e < 0:
            a["sub"] = True
    try:
        url = obj.HyperLinkURL
    except Exception:
        url = ""
    if url:
        a["link"] = url
    return a


def lees_stukken(alinea):
    """De tekst van de alinea als stukken met dezelfde kenmerken; None als dat niet lukt."""
    uit = []
    try:
        for stuk in _alle(alinea.createEnumeration()):
            t = stuk.getString()
            if not t:
                continue
            a = kenmerken_van(stuk) if stuk.TextPortionType == "Text" else {}
            if uit and uit[-1].get("a", {}) == a:
                uit[-1]["t"] += t
            else:
                uit.append({"t": t, "a": a} if a else {"t": t})
    except Exception:
        return None
    return uit


def zet_kenmerken(c, a):
    """Precies deze kenmerken op het bereik: wat er niet bij staat, terug naar de stijl."""
    from com.sun.star.awt.FontSlant import ITALIC

    def zet(naam, waarde):
        if waarde is None:
            try:
                c.setPropertyToDefault(naam)
            except Exception:
                pass
        else:
            c.setPropertyValue(naam, waarde)

    zet("CharWeight", 150.0 if a.get("b") else None)
    zet("CharPosture", ITALIC if a.get("i") else None)
    zet("CharUnderline", 1 if a.get("u") else None)
    zet("CharStrikeout", 1 if a.get("s") else None)
    if a.get("sup") or a.get("sub"):
        zet("CharEscapement", 33 if a.get("sup") else -33)
        zet("CharEscapementHeight", 58)
    else:
        zet("CharEscapement", None)
        zet("CharEscapementHeight", None)
    if a.get("link"):
        zet("HyperLinkURL", a["link"])
    else:
        zet("HyperLinkURL", None)
        zet("HyperLinkName", None)
        zet("HyperLinkTarget", None)


def _cursor_om(doc, bereik):
    """Tekstcursor die de hele alinea van `bereik` omspant."""
    c = doc.getText().createTextCursorByRange(bereik.getStart())
    c.gotoStartOfParagraph(False)
    c.gotoEndOfParagraph(True)
    return c


def _bladwijzer(doc, id_):
    bws = doc.getBookmarks()
    naam = VOORVOEGSEL + id_
    if not bws.hasByName(naam):
        raise NietGevonden("Anker %s niet gevonden." % id_)
    return bws.getByName(naam)


def alinea_cursor(doc, id_):
    return _cursor_om(doc, _bladwijzer(doc, id_).getAnchor())


def _zet_anker(doc, cursor_om_alinea, id_):
    """(Opnieuw) een anker precies om deze alinea."""
    bws = doc.getBookmarks()
    tekst = doc.getText()
    if bws.hasByName(VOORVOEGSEL + id_):
        tekst.removeTextContent(bws.getByName(VOORVOEGSEL + id_))
    bw = doc.createInstance("com.sun.star.text.Bookmark")
    bw.setName(VOORVOEGSEL + id_)
    c = _cursor_om(doc, cursor_om_alinea)
    tekst.insertTextContent(c, bw, True)


def _klopt_anker(doc, id_, alinea_tekst):
    bws = doc.getBookmarks()
    if not bws.hasByName(VOORVOEGSEL + id_):
        return False
    return bws.getByName(VOORVOEGSEL + id_).getAnchor().getString() == alinea_tekst


def _stijl(doc, c, b):
    """De stijl uit het model (gedeelde naam), of anders de eigen stijl voor die soort."""
    soort, niveau, huidig = soort_van(c)
    stijlen = doc.getStyleFamilies().getByName("ParagraphStyles")
    if b.get("stijl") and naar_gedeeld(huidig) == b["stijl"]:
        return
    for naam in kandidaten(b.get("stijl")):
        if stijlen.hasByName(naam):
            c.ParaStyleName = naam
            return
    if soort == b.get("soort", "alinea") and niveau == int(b.get("niveau", 0)):
        return
    gewenst = ""
    if b.get("soort") == "kop":
        kandidaat = gewenst if gewenst and stijlen.hasByName(gewenst) and _niveau_van_stijl(stijlen, gewenst) == int(b["niveau"]) else "Heading %d" % int(b["niveau"])
    elif b.get("soort") == "lijst":
        kandidaat = gewenst if gewenst and stijlen.hasByName(gewenst) else "List Bullet"
    else:
        kandidaat = gewenst if gewenst and stijlen.hasByName(gewenst) and _niveau_van_stijl(stijlen, gewenst) == 0 else "Standard"
    if stijlen.hasByName(kandidaat):
        c.ParaStyleName = kandidaat


def _niveau_van_stijl(stijlen, naam):
    try:
        return int(stijlen.getByName(naam).getPropertyValue("OutlineLevel") or 0)
    except Exception:
        return 0


# --- ankers en blokken ----------------------------------------------------------------

def ankers_leggen(doc, maak=True):
    uit = []
    gezien = set()
    for alinea in _alineas(doc):
        id_ = anker_van(alinea)
        if id_ and id_ in gezien:
            id_ = None  # dubbel, bijvoorbeeld na kopiëren of samenvoegen
        if not id_ and maak:
            id_ = _nieuw_id()
            _zet_anker(doc, alinea, id_)
        if id_:
            gezien.add(id_)
        uit.append(_blok(alinea, id_))
    return uit


def blokken(doc):
    return ankers_leggen(doc, False)


# --- schrijven ------------------------------------------------------------------------

def _met_grendel_open(doc, id_, doe):
    """Een beveiligde sectie houdt ook de API tegen: even open, schrijven, weer dicht."""
    secties = doc.getTextSections()
    naam = GRENDEL + id_
    s = secties.getByName(naam) if secties.hasByName(naam) else None
    if s is not None and s.IsProtected:
        s.IsProtected = False
        try:
            return doe()
        finally:
            s.IsProtected = True
    return doe()


def schrijf_blok(doc, b):
    id_ = b["id"]

    def doe():
        c = alinea_cursor(doc, id_)
        c.setString(b.get("tekst", ""))
        c = _cursor_om(doc, c)
        _stijl(doc, c, b)
        _zet_opmaak(doc, c, b)
        # Bij lege tekst verdwijnt de bladwijzer met de tekst, of hij omspant de alinea niet meer.
        if not _klopt_anker(doc, id_, c.getString()):
            _zet_anker(doc, c, id_)
            return {"hersteld": True}
        return {"hersteld": False}

    return _met_grendel_open(doc, id_, doe)


def pas_toe(doc, id_, bewerkingen, b):
    """Bewerkingen binnen het anker (opmaak.ts): alleen wat verandert, de rest blijft staan."""

    def doe():
        tekst = doc.getText()
        # De alinea zelf als houvast: haar begin blijft kloppen, ook na invoegen of
        # weghalen aan het begin (de bladwijzer kan dan verschuiven).
        al = _alinea_bij(alinea_cursor(doc, id_))

        def op(pos, n=0):
            c = tekst.createTextCursorByRange(al.getStart())
            if pos:
                c.goRight(int(pos), False)
            if n:
                c.goRight(int(n), True)
            return c

        for x in bewerkingen:
            if x["soort"] == "weg":
                op(x["pos"], x["n"]).setString("")
            elif x["soort"] == "erbij":
                c = op(x["pos"])
                tekst.insertString(c, x["tekst"], False)
                zet_kenmerken(op(x["pos"], len(x["tekst"])), x.get("a") or {})
            elif x["soort"] == "opmaak":
                zet_kenmerken(op(x["pos"], x["n"]), x.get("a") or {})
        c = _cursor_om(doc, al.getStart())
        _stijl(doc, c, b)
        if not _klopt_anker(doc, id_, c.getString()):
            _zet_anker(doc, c, id_)
        return {}

    return _met_grendel_open(doc, id_, doe)


def voeg_in(doc, na, b):
    """Een alinea met anker b["id"] na het anker `na` (None: aan het begin)."""
    tekst = doc.getText()
    if na:
        c = alinea_cursor(doc, na)
        voor = c.getString()
        c.collapseToEnd()
        tekst.insertControlCharacter(c, PARAGRAPH_BREAK, False)
        # c staat nu aan het begin van de nieuwe alinea.
        tekst.insertString(c, b.get("tekst", ""), False)
        nieuw = _cursor_om(doc, c)
        _stijl(doc, nieuw, b)
        _zet_opmaak(doc, nieuw, b)
        _zet_anker(doc, nieuw, b["id"])
        vorige = tekst.createTextCursorByRange(nieuw.getStart())
        vorige.gotoPreviousParagraph(False)
        if not _klopt_anker(doc, na, voor):
            _zet_anker(doc, vorige, na)
        return {}
    c = tekst.createTextCursor()
    c.gotoStart(False)
    eerste = next(_alineas(doc), None)
    oud = anker_van(eerste) if eerste is not None else None
    tekst.insertControlCharacter(c, PARAGRAPH_BREAK, False)
    # c staat nu aan het begin van de oude eerste alinea; de nieuwe (lege) staat ervoor.
    if oud:
        _zet_anker(doc, c, oud)
    c.gotoPreviousParagraph(False)
    tekst.insertString(c, b.get("tekst", ""), False)
    nieuw = _cursor_om(doc, c)
    _stijl(doc, nieuw, b)
    _zet_opmaak(doc, nieuw, b)
    _zet_anker(doc, nieuw, b["id"])
    return {}


def _zet_opmaak(doc, cursor_om_alinea, b):
    """De stukken van het blok als opmaak op de (net geschreven) alinea."""
    tekst = doc.getText()
    pos = 0
    for st in b.get("stukken") or [{"t": b.get("tekst", "")}]:
        n = len(st["t"])
        c = tekst.createTextCursorByRange(cursor_om_alinea.getStart())
        c.gotoStartOfParagraph(False)
        if pos:
            c.goRight(pos, False)
        if n:
            c.goRight(n, True)
            zet_kenmerken(c, st.get("a") or {})
        pos += n


def verwijder(doc, id_):
    tekst = doc.getText()
    ontgrendel(doc, id_)
    bw = _bladwijzer(doc, id_)
    c = _cursor_om(doc, bw.getAnchor())
    tekst.removeTextContent(bw)
    eind = c.getEnd()
    start = tekst.createTextCursorByRange(c.getStart())
    vorige_id = None
    if start.gotoPreviousParagraph(False):
        # Van het einde van de vorige alinea tot het einde van deze: de vorige blijft zoals hij was.
        vorige_cursor = _cursor_om(doc, start)
        vorige_id = _id_bij(doc, vorige_cursor)
        vorige_tekst = vorige_cursor.getString()
        start.gotoEndOfParagraph(False)
        start.gotoRange(eind, True)
        start.setString("")
        if vorige_id and not _klopt_anker(doc, vorige_id, vorige_tekst):
            _zet_anker(doc, start, vorige_id)
    else:
        # De eerste alinea: tot het begin van de volgende.
        volgende = tekst.createTextCursorByRange(eind)
        if volgende.gotoNextParagraph(False):
            na_cursor = _cursor_om(doc, volgende)
            na_id = _id_bij(doc, na_cursor)
            na_tekst = na_cursor.getString()
            start.gotoRange(volgende.getStart(), True)
            start.setString("")
            if na_id and not _klopt_anker(doc, na_id, na_tekst):
                _zet_anker(doc, start, na_id)
        else:
            c.setString("")  # de enige alinea: leeg laten
    return {}


def _alinea_bij(cursor_om_alinea):
    for alinea in _alle(cursor_om_alinea.createEnumeration()):
        if alinea.supportsService("com.sun.star.text.Paragraph"):
            return alinea
    raise NietGevonden("Geen alinea bij dit anker.")


def _id_bij(doc, cursor_om_alinea):
    for alinea in _alle(cursor_om_alinea.createEnumeration()):
        if alinea.supportsService("com.sun.star.text.Paragraph"):
            return anker_van(alinea)
    return None


# --- grendels ---------------------------------------------------------------------------

def vergrendel(doc, id_, wie=None):
    secties = doc.getTextSections()
    naam = GRENDEL + id_
    if secties.hasByName(naam):
        return {"al": True}
    s = doc.createInstance("com.sun.star.text.TextSection")
    s.setName(naam)
    c = alinea_cursor(doc, id_)
    doc.getText().insertTextContent(c, s, True)
    s.IsProtected = True
    return {"al": False, "door": wie}


def ontgrendel(doc, id_):
    secties = doc.getTextSections()
    naam = GRENDEL + id_
    if not secties.hasByName(naam):
        return {"was": False}
    s = secties.getByName(naam)
    s.IsProtected = False
    s.dispose()
    return {"was": True}


def grendels(doc):
    return [n[len(GRENDEL):] for n in doc.getTextSections().getElementNames() if n.startswith(GRENDEL)]


# --- cursor ---------------------------------------------------------------------------------

def cursor(doc):
    try:
        vc = doc.getCurrentController().getViewCursor()
    except Exception:
        return None
    if vc is None:
        return None
    tekst = doc.getText()
    try:
        c = tekst.createTextCursorByRange(vc.getStart())
    except Exception:
        return None  # cursor in een tabel, kop- of voettekst
    begin = tekst.createTextCursorByRange(c.getStart())
    begin.gotoStartOfParagraph(True)
    kolom = len(begin.getString())
    return {"id": _id_bij(doc, _cursor_om(doc, c)), "kolom": kolom}


def ga_naar(doc, id_, kolom=0):
    c = doc.getText().createTextCursorByRange(_bladwijzer(doc, id_).getAnchor().getStart())
    c.gotoStartOfParagraph(False)
    if kolom:
        c.goRight(int(kolom), False)
    doc.getCurrentController().getViewCursor().gotoRange(c, False)
    return {}


def ruim_op(doc):
    """Bij sluiten van het paneel: grendels weg (anders gaan ze mee in het bestand)."""
    for id_ in grendels(doc):
        ontgrendel(doc, id_)


# --- opmaakprofielen (RTC stap 4) ------------------------------------------------
# Een afdruk van de definities van de alinea- en tekenopmaakprofielen die in gebruik
# of zelf gemaakt zijn; verandert als iemand een profiel wijzigt. Overnemen laadt
# alleen de profielen uit een vastgelegde versie; de tekst blijft staan.

_PROFIELEIGENSCHAPPEN = (
    "ParentStyle", "FollowStyle", "CharFontName", "CharHeight", "CharWeight", "CharPosture", "CharColor",
    "CharUnderline", "ParaTopMargin", "ParaBottomMargin", "ParaLeftMargin", "ParaRightMargin",
    "ParaFirstLineIndent", "ParaAdjust", "ParaLineSpacing", "OutlineLevel", "NumberingStyleName",
)


def _waarde(v):
    if hasattr(v, "value") and hasattr(v, "typeName"):  # opsomming
        return v.value
    if hasattr(v, "typeName") and not hasattr(v, "queryInterface"):  # struct
        return repr(tuple(sorted((k, getattr(v, k)) for k in dir(v) if not k.startswith("_") and not callable(getattr(v, k)))))
    return v


def stijl_afdruk(doc):
    import hashlib
    delen = []
    families = doc.getStyleFamilies()
    for familie in ("ParagraphStyles", "CharacterStyles"):
        f = families.getByName(familie)
        for naam in sorted(f.getElementNames()):
            st = f.getByName(naam)
            try:
                if not (st.isInUse() or st.isUserDefined()):
                    continue
            except Exception:
                pass
            info = st.getPropertySetInfo()
            for e in _PROFIELEIGENSCHAPPEN:
                if info.hasPropertyByName(e):
                    try:
                        delen.append("%s/%s/%s=%r" % (familie, naam, e, _waarde(st.getPropertyValue(e))))
                    except Exception:
                        pass
    return hashlib.sha1("\n".join(delen).encode("utf-8")).hexdigest()


def neem_stijlen_over(doc, inhoud_base64, formaat):
    """De opmaakprofielen uit dit bestand laden (alinea, teken, nummering); paginaprofielen niet."""
    import base64
    import os
    import tempfile
    from com.sun.star.beans import PropertyValue

    def p(n, w):
        x = PropertyValue()
        x.Name = n
        x.Value = w
        return x

    ext = "".join(c for c in (formaat or "odt").lower() if c.isalnum())[:5] or "odt"
    fd, pad = tempfile.mkstemp(prefix="oa-stijlen-", suffix="." + ext)
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(base64.b64decode(inhoud_base64))
        doc.getStyleFamilies().loadStylesFromURL(uno.systemPathToFileUrl(pad), (
            p("LoadTextStyles", True), p("LoadNumberingStyles", True), p("LoadFrameStyles", True),
            p("LoadPageStyles", False), p("OverwriteStyles", True),
        ))
    finally:
        try:
            os.unlink(pad)
        except OSError:
            pass
    return {}


# --- snel lezen (RTC: snellere adapters) ---------------------------------------
# Per tik alleen: het aantal alinea's (structuur) en de cursor. Is de structuur
# gelijk en staat de cursor in een bekend blok, dan leest het paneel alleen dat blok.

def aantal_alineas(doc):
    n = 0
    for _ in _alineas(doc):
        n += 1
    return n


def lees_blok(doc, id_):
    """Eén blok, of None als het anker weg is of niet meer in een eigen alinea begint."""
    bws = doc.getBookmarks()
    if not bws.hasByName(VOORVOEGSEL + id_):
        return None
    al = _alinea_bij(_cursor_om(doc, bws.getByName(VOORVOEGSEL + id_).getAnchor()))
    if anker_van(al) != id_:
        return None
    return _blok(al, id_)
