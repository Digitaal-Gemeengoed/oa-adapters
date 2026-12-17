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

import uno
import unohelper
from com.sun.star.text.ControlCharacter import PARAGRAPH_BREAK
from com.sun.star.util import XModifyListener

VOORVOEGSEL = "_oa_"
GRENDEL = "_oa_grendel_"
_TEKENS = string.ascii_lowercase + string.digits


class NietGevonden(Exception):
    pass


# --- wijzigingsteller --------------------------------------------------------------

class Teller(unohelper.Base, XModifyListener):
    """Telt wijzigingen in het document, zodat het paneel niet elke tik alles leest."""

    def __init__(self, doc):
        self.n = 0
        self.doc = doc
        doc.addModifyListener(self)

    def modified(self, ev):
        self.n += 1

    def disposing(self, ev):
        pass

    def los(self):
        try:
            self.doc.removeModifyListener(self)
        except Exception:
            pass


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
    return {"id": id_, "soort": soort, "niveau": niveau, "stijl": stijl, "tekst": alinea.getString()}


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
    """Stijl uit het model, of de eigen stijl voor die soort (stijlnamen verschillen per editor)."""
    soort, niveau, _ = soort_van(c)
    if soort == b.get("soort", "alinea") and niveau == int(b.get("niveau", 0)):
        return
    stijlen = doc.getStyleFamilies().getByName("ParagraphStyles")
    gewenst = b.get("stijl") or ""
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
        # Bij lege tekst verdwijnt de bladwijzer met de tekst, of hij omspant de alinea niet meer.
        if not _klopt_anker(doc, id_, c.getString()):
            _zet_anker(doc, c, id_)
            return {"hersteld": True}
        return {"hersteld": False}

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
    _zet_anker(doc, nieuw, b["id"])
    return {}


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
