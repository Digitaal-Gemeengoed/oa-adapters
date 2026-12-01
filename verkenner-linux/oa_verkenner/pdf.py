# -*- coding: utf-8 -*-
"""De afdruk van de Office Assistent in een pdf zelf.

De afdruk staat in het Info-woordenboek van de pdf als /OaAfdruk, een
hexadecimale tekenreeks met de JSON (UTF-8). Schrijven gebeurt als
incrementele update: er komt alleen iets achter het bestand bij (een nieuw
Info-object, een nieuwe kruisverwijzing en trailer). Alle bestaande bytes
blijven gelijk, dus een digitale handtekening blijft geldig en elke lezer
ziet de pdf zoals hij was, met een extra eigenschap. De afdruk reist mee als
het bestand wordt gekopieerd, gemaild of op een WebDAV-schijf staat.

Ondersteund: klassieke kruisverwijzingstabellen en kruisverwijzingsstromen
(PDF 1.5+, ook met het Info-object in een objectstroom). Niet: versleutelde
pdf's (dan blijft het uitgebreide attribuut of de hash over).
"""

import json
import os
import re
import zlib

SLEUTEL = b"/OaAfdruk"


class PdfFout(Exception):
    pass


# -- lezen van de structuur -----------------------------------------------------

_REF = rb"(\d+)\s+(\d+)\s+R"


def _startxref(data):
    i = data.rfind(b"startxref", max(0, len(data) - 4096))
    if i < 0:
        raise PdfFout("geen startxref")
    m = re.match(rb"startxref\s+(\d+)", data[i:])
    if not m:
        raise PdfFout("onleesbare startxref")
    return int(m.group(1))


def _dict_tekst(data, begin):
    """De tekst van het woordenboek dat op `begin` begint (<< … >>), met geneste woordenboeken."""
    i = data.index(b"<<", begin)
    diepte = 0
    j = i
    n = len(data)
    while j < n:
        if data[j:j + 2] == b"<<":
            diepte += 1
            j += 2
            continue
        if data[j:j + 2] == b">>":
            diepte -= 1
            j += 2
            if diepte == 0:
                return data[i:j]
            continue
        if data[j:j + 1] == b"(":
            j = _einde_tekenreeks(data, j)
            continue
        j += 1
    raise PdfFout("woordenboek niet afgesloten")


def _einde_tekenreeks(data, i):
    """Index na de letterlijke tekenreeks die op i begint met '('."""
    diepte = 0
    j = i
    while j < len(data):
        c = data[j:j + 1]
        if c == b"\\":
            j += 2
            continue
        if c == b"(":
            diepte += 1
        elif c == b")":
            diepte -= 1
            if diepte == 0:
                return j + 1
        j += 1
    raise PdfFout("tekenreeks niet afgesloten")


def _getal(d, sleutel, standaard=None):
    m = re.search(sleutel + rb"\s+(\d+)", d)
    return int(m.group(1)) if m else standaard


def _ref(d, sleutel):
    m = re.search(sleutel + rb"\s+" + _REF, d)
    return (int(m.group(1)), int(m.group(2))) if m else None


def _stroom(data, begin, d):
    """De gedecodeerde inhoud van de stroom van het object op `begin` met woordenboek d."""
    i = data.index(b"stream", data.index(d, begin) + len(d))
    i += len(b"stream")
    if data[i:i + 2] == b"\r\n":
        i += 2
    elif data[i:i + 1] in (b"\n", b"\r"):
        i += 1
    lengte = _getal(d, rb"/Length")
    if lengte is None:
        raise PdfFout("stroom zonder directe /Length")
    ruw = data[i:i + lengte]
    if re.search(rb"/Filter\s*/FlateDecode|/Filter\s*\[\s*/FlateDecode\s*\]", d):
        ruw = zlib.decompress(ruw)
    elif b"/Filter" in d:
        raise PdfFout("onbekend filter")
    p = re.search(rb"/Predictor\s+(\d+)", d)
    if p and int(p.group(1)) >= 10:
        ruw = _png(ruw, _getal(d, rb"/Columns", 1))
    return ruw


def _png(ruw, kolommen):
    """PNG-voorspeller (zoals in kruisverwijzingsstromen): per rij een filterbyte."""
    uit = bytearray()
    vorige = bytearray(kolommen)
    breedte = kolommen + 1
    for r in range(0, len(ruw), breedte):
        rij = ruw[r:r + breedte]
        if len(rij) < breedte:
            break
        f, rij = rij[0], bytearray(rij[1:])
        if f == 2:
            for k in range(kolommen):
                rij[k] = (rij[k] + vorige[k]) & 0xFF
        elif f == 1:
            for k in range(1, kolommen):
                rij[k] = (rij[k] + rij[k - 1]) & 0xFF
        elif f != 0:
            raise PdfFout("PNG-filter %d niet ondersteund" % f)
        uit += rij
        vorige = rij
    return bytes(uit)


def _object_op(data, offset):
    """(nummer, generatie, begin van de inhoud) van het object op offset."""
    m = re.match(rb"\s*(\d+)\s+(\d+)\s+obj\b", data[offset:offset + 64])
    if not m:
        raise PdfFout("geen object op %d" % offset)
    return int(m.group(1)), int(m.group(2)), offset + m.end()


class Structuur:
    """De kruisverwijzingen (alle secties, de nieuwste wint) en de trailer van de nieuwste."""

    def __init__(self, data):
        self.data = data
        self.startxref = _startxref(data)
        self.objecten = {}  # nummer → ("n", offset, generatie) of ("c", stroomnummer, index)
        self.trailer = None
        self.stroom = False  # de nieuwste sectie is een kruisverwijzingsstroom
        gezien = set()
        positie = self.startxref
        eerste = True
        while positie is not None and positie not in gezien:
            gezien.add(positie)
            trailer, vorige, extra = self._sectie(positie, eerste)
            if eerste:
                self.trailer = trailer
            eerste = False
            if extra is not None:
                self._sectie(extra, False)
            positie = vorige
        if self.trailer is None:
            raise PdfFout("geen trailer")

    def _sectie(self, positie, eerste):
        d = self.data
        if d[positie:positie + 4] == b"xref":
            i = positie + 4
            trailer_i = d.index(b"trailer", i)
            regels = d[i:trailer_i].split()
            k = 0
            while k + 1 < len(regels):
                start, aantal = int(regels[k]), int(regels[k + 1])
                k += 2
                for n in range(aantal):
                    off, gen, soort = regels[k], regels[k + 1], regels[k + 2]
                    k += 3
                    nr = start + n
                    if nr not in self.objecten and soort == b"n":
                        self.objecten[nr] = ("n", int(off), int(gen))
                    elif nr not in self.objecten:
                        self.objecten[nr] = ("f", 0, 0)
            trailer = _dict_tekst(d, trailer_i)
            if eerste:
                self.stroom = False
            return trailer, _getal(trailer, rb"/Prev"), _getal(trailer, rb"/XRefStm")
        _nr, _gen, begin = _object_op(d, positie)
        woord = _dict_tekst(d, begin)
        if b"/XRef" not in woord:
            raise PdfFout("geen kruisverwijzing op startxref")
        inhoud = _stroom(d, begin, woord)
        w = [int(x) for x in re.search(rb"/W\s*\[\s*([\d\s]+)\]", woord).group(1).split()]
        index = re.search(rb"/Index\s*\[\s*([\d\s]+)\]", woord)
        if index:
            getallen = [int(x) for x in index.group(1).split()]
            reeksen = list(zip(getallen[0::2], getallen[1::2]))
        else:
            reeksen = [(0, _getal(woord, rb"/Size"))]
        breedte = sum(w)
        p = 0

        def veld(b, lengte, standaard):
            return int.from_bytes(b, "big") if lengte else standaard

        for start, aantal in reeksen:
            for n in range(aantal):
                rij = inhoud[p:p + breedte]
                p += breedte
                a = rij[:w[0]]
                b = rij[w[0]:w[0] + w[1]]
                c = rij[w[0] + w[1]:]
                soort = veld(a, w[0], 1)
                nr = start + n
                if nr in self.objecten:
                    continue
                if soort == 1:
                    self.objecten[nr] = ("n", veld(b, w[1], 0), veld(c, w[2], 0))
                elif soort == 2:
                    self.objecten[nr] = ("c", veld(b, w[1], 0), veld(c, w[2], 0))
                else:
                    self.objecten[nr] = ("f", 0, 0)
        if eerste:
            self.stroom = True
        return woord, _getal(woord, rb"/Prev"), None

    def object_tekst(self, nummer):
        """De tekst van een (niet-stroom)object, ook uit een objectstroom."""
        e = self.objecten.get(nummer)
        if not e or e[0] == "f":
            return None
        if e[0] == "n":
            _n, _g, begin = _object_op(self.data, e[1])
            eind = self.data.find(b"endobj", begin)
            return self.data[begin:eind]
        stroomnr, idx = e[1], e[2]
        s = self.objecten.get(stroomnr)
        if not s or s[0] != "n":
            return None
        _n, _g, begin = _object_op(self.data, s[1])
        woord = _dict_tekst(self.data, begin)
        inhoud = _stroom(self.data, begin, woord)
        aantal = _getal(woord, rb"/N", 0)
        eerste = _getal(woord, rb"/First", 0)
        kop = inhoud[:eerste].split()
        paren = [(int(kop[2 * i]), int(kop[2 * i + 1])) for i in range(aantal)]
        if idx >= len(paren):
            return None
        van = eerste + paren[idx][1]
        tot = eerste + paren[idx + 1][1] if idx + 1 < len(paren) else len(inhoud)
        return inhoud[van:tot]


# -- de afdruk -------------------------------------------------------------------

def _hex_naar_tekst(h):
    h = re.sub(rb"\s", b"", h)
    if len(h) % 2:
        h += b"0"
    b = bytes.fromhex(h.decode("ascii"))
    return _decodeer(b)


def _letterlijk_naar_tekst(s):
    uit = bytearray()
    i = 1
    eind = len(s) - 1
    vervang = {b"n": b"\n", b"r": b"\r", b"t": b"\t", b"b": b"\b", b"f": b"\f", b"(": b"(", b")": b")", b"\\": b"\\"}
    while i < eind:
        c = s[i:i + 1]
        if c == b"\\":
            v = s[i + 1:i + 2]
            if v in vervang:
                uit += vervang[v]
                i += 2
                continue
            m = re.match(rb"[0-7]{1,3}", s[i + 1:i + 4])
            if m:
                uit.append(int(m.group(0), 8) & 0xFF)
                i += 1 + len(m.group(0))
                continue
            if v in (b"\n", b"\r"):
                i += 2
                continue
            i += 1
            continue
        uit += c
        i += 1
    return _decodeer(bytes(uit))


def _decodeer(b):
    if b.startswith(b"\xfe\xff"):
        return b[2:].decode("utf-16-be", "replace")
    try:
        return b.decode("utf-8")
    except UnicodeDecodeError:
        return b.decode("latin-1")


def _waarde_uit(info):
    i = info.find(SLEUTEL)
    if i < 0:
        return None
    rest = info[i + len(SLEUTEL):].lstrip()
    if rest.startswith(b"<") and not rest.startswith(b"<<"):
        return _hex_naar_tekst(rest[1:rest.index(b">")])
    if rest.startswith(b"("):
        return _letterlijk_naar_tekst(rest[:_einde_tekenreeks(rest, 0)])
    return None


STAART = 256 * 1024


def lees(pad, alleen_staart=False):
    """De afdruk als tekst (JSON), of None.

    Een afdruk van de assistent staat (na een incrementele update) aan het eind
    van het bestand: eerst daar kijken. alleen_staart: niet het hele bestand
    lezen als ze daar niet staat (een grote pdf op een netwerkschijf).
    """
    with open(pad, "rb") as f:
        f.seek(0, os.SEEK_END)
        lengte = f.tell()
        f.seek(max(0, lengte - STAART))
        staart = f.read()
        i = staart.rfind(SLEUTEL)
        if i >= 0:
            try:
                w = _waarde_uit(staart[i:])
                if w:
                    return w
            except (PdfFout, ValueError):
                pass
        if alleen_staart and lengte > STAART:
            return None
        f.seek(0)
        data = f.read()
    try:
        s = Structuur(data)
        info_ref = _ref(s.trailer, rb"/Info")
        if info_ref:
            tekst = s.object_tekst(info_ref[0])
            if tekst:
                return _waarde_uit(tekst)
        return None
    except (PdfFout, ValueError, IndexError, zlib.error, AttributeError):
        # Een pdf die we niet helemaal kunnen lezen: de laatst geschreven afdruk, als die er letterlijk staat.
        i = data.rfind(SLEUTEL)
        return _waarde_uit(data[i:i + 65536]) if i >= 0 else None


def _zonder_afdruk(info_binnen):
    return re.sub(re.escape(SLEUTEL) + rb"\s*(<[0-9A-Fa-f\s]*>|\((?:\\.|[^\\)])*\))", b"", info_binnen)


def schrijf(pad, tekst, herschrijf=False):
    """De afdruk (JSON-tekst) in de pdf zetten, als incrementele update.

    herschrijf: het hele bestand in één keer opnieuw wegschrijven in plaats van
    toevoegen; voor netwerkschijven (gvfs) die niet kunnen
    toevoegen. Ook dan blijven de bestaande bytes vooraan gelijk.
    """
    with open(pad, "rb") as f:
        data = f.read()
    s = Structuur(data)
    if re.search(rb"/Encrypt\b", s.trailer):
        raise PdfFout("versleutelde pdf")
    root = _ref(s.trailer, rb"/Root")
    if not root:
        raise PdfFout("geen /Root")
    grootte = max(_getal(s.trailer, rb"/Size", 0), max(s.objecten) + 1 if s.objecten else 0)
    info_ref = _ref(s.trailer, rb"/Info")
    binnen = b""
    if info_ref:
        oud = s.object_tekst(info_ref[0])
        if oud:
            d = _dict_tekst(oud, 0)
            binnen = _zonder_afdruk(d[2:-2]).strip()
        info_nr, info_gen = info_ref
        e = s.objecten.get(info_nr)
        if e and e[0] == "c":
            info_gen = 0  # uit een objectstroom: opnieuw als gewoon object, generatie 0
    else:
        info_nr, info_gen = grootte, 0
        grootte += 1
    waarde = b"<" + tekst.encode("utf-8").hex().upper().encode("ascii") + b">"
    nieuw_info = b"<< " + (binnen + b" " if binnen else b"") + SLEUTEL + b" " + waarde + b" >>"

    uit = bytearray()
    if not data.endswith((b"\n", b"\r")):
        uit += b"\n"
    info_offset = len(data) + len(uit)
    uit += b"%d %d obj\n" % (info_nr, info_gen) + nieuw_info + b"\nendobj\n"
    idm = re.search(rb"/ID\s*\[[^\]]*\]", s.trailer)
    id_tekst = idm.group(0) if idm else b""

    if s.stroom:
        xref_nr = grootte
        grootte += 1
        xref_offset = len(data) + len(uit)
        rijen = []
        for nr, off, gen in sorted([(info_nr, info_offset, info_gen), (xref_nr, xref_offset, 0)]):
            rijen.append((nr, b"\x01" + off.to_bytes(4, "big") + gen.to_bytes(2, "big")))
        index = b" ".join(b"%d 1" % nr for nr, _r in rijen)
        stroom = b"".join(r for _nr, r in rijen)
        woord = b"<< /Type /XRef /Size %d /Index [%s] /W [1 4 2] /Root %d %d R /Info %d %d R /Prev %d %s /Length %d >>" % (
            grootte, index, root[0], root[1], info_nr, info_gen, s.startxref, id_tekst, len(stroom))
        uit += b"%d 0 obj\n" % xref_nr + woord + b"\nstream\n" + stroom + b"\nendstream\nendobj\n"
        uit += b"startxref\n%d\n%%%%EOF\n" % xref_offset
    else:
        xref_offset = len(data) + len(uit)
        uit += b"xref\n%d 1\n%010d %05d n \n" % (info_nr, info_offset, info_gen)
        uit += b"trailer\n<< /Size %d /Root %d %d R /Info %d %d R /Prev %d %s >>\n" % (
            grootte, root[0], root[1], info_nr, info_gen, s.startxref, id_tekst)
        uit += b"startxref\n%d\n%%%%EOF\n" % xref_offset

    if herschrijf:
        # Netwerkschijf (gvfs): in één keer schrijven; gvfs stuurt het bij sluiten als één PUT.
        with open(pad, "wb") as f:
            f.write(data)
            f.write(bytes(uit))
    else:
        # Alleen toevoegen: de bestaande bytes blijven gelijk.
        with open(pad, "ab") as f:
            f.write(bytes(uit))
            f.flush()
            os.fsync(f.fileno())
    return json.loads(tekst) if tekst else None
