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


# -- woordenboeken lezen (alleen het bovenste niveau) ---------------------------


def _spatie(c):
    return c in b" \t\r\n\x0c\x00"


def _token_eind(d, i):
    """Index na de waarde die op i begint (naam, getal, verwijzing, tekenreeks, woordenboek, rij)."""
    n = len(d)
    c = d[i:i + 1]
    if d[i:i + 2] == b"<<":
        return i + len(_dict_tekst(d, i))
    if c == b"<":
        return d.index(b">", i) + 1
    if c == b"(":
        return _einde_tekenreeks(d, i)
    if c == b"[":
        diepte, j = 0, i
        while j < n:
            if d[j:j + 2] == b"<<":
                j += len(_dict_tekst(d, j))
                continue
            if d[j:j + 1] == b"(":
                j = _einde_tekenreeks(d, j)
                continue
            if d[j:j + 1] == b"[":
                diepte += 1
            elif d[j:j + 1] == b"]":
                diepte -= 1
                if diepte == 0:
                    return j + 1
            j += 1
        raise PdfFout("rij niet afgesloten")
    if c == b"/":
        j = i + 1
        while j < n and not _spatie(d[j:j + 1]) and d[j:j + 1] not in b"/<>[]()%{}":
            j += 1
        return j
    m = re.match(rb"(\d+)\s+(\d+)\s+R\b", d[i:i + 40])
    if m:
        return i + m.end()
    j = i
    while j < n and not _spatie(d[j:j + 1]) and d[j:j + 1] not in b"/<>[]()%{}":
        j += 1
    return max(j, i + 1)


def lees_woordenboek(d):
    """Het bovenste niveau van een woordenboek: [(sleutel, ruwe waarde)] in volgorde (sleutel zonder /)."""
    t = _dict_tekst(d, 0)
    i, n, uit = 2, len(t) - 2, []
    while i < n:
        while i < n and _spatie(t[i:i + 1]):
            i += 1
        if i >= n:
            break
        if t[i:i + 1] == b"%":
            while i < n and t[i:i + 1] not in b"\r\n":
                i += 1
            continue
        if t[i:i + 1] != b"/":
            raise PdfFout("onverwacht teken in woordenboek")
        e = _token_eind(t, i)
        sleutel = _naam_lees(t[i + 1:e])
        i = e
        while i < n and _spatie(t[i:i + 1]):
            i += 1
        e = _token_eind(t, i)
        uit.append((sleutel, t[i:e]))
        i = e
    return uit


def maak_woordenboek(paren):
    return b"<< " + b" ".join(b"/" + _naam_schrijf(k) + b" " + v for k, v in paren) + b" >>"


def _naam_lees(b):
    return re.sub(rb"#([0-9A-Fa-f]{2})", lambda m: bytes([int(m.group(1), 16)]), b).decode("utf-8", "replace")


def _naam_schrijf(naam):
    uit = bytearray()
    for c in naam.encode("utf-8"):
        if c < 33 or c > 126 or chr(c) in "#/()<>[]{}%":
            uit += b"#%02X" % c
        else:
            uit.append(c)
    return bytes(uit)


def tekst_van(waarde):
    """De tekst van een tekenreeks (hex of letterlijk), of None."""
    w = waarde.strip()
    if w.startswith(b"<") and not w.startswith(b"<<"):
        return _hex_naar_tekst(w[1:w.index(b">")])
    if w.startswith(b"("):
        return _letterlijk_naar_tekst(w[:_einde_tekenreeks(w, 0)])
    return None


def tekenreeks(tekst):
    """Een tekenreeks voor de pdf: UTF-16BE met BOM, hexadecimaal (elke lezer kan dat)."""
    return b"<FEFF" + tekst.encode("utf-16-be").hex().upper().encode("ascii") + b">"


def _ref_van(waarde):
    m = re.match(rb"\s*(\d+)\s+(\d+)\s+R", waarde)
    return (int(m.group(1)), int(m.group(2))) if m else None


def _rij(waarde):
    """De waarden in een rij [ … ]."""
    w = waarde.strip()
    if not w.startswith(b"["):
        return []
    i, n, uit = 1, len(w) - 1, []
    while i < n:
        while i < n and _spatie(w[i:i + 1]):
            i += 1
        if i >= n:
            break
        e = _token_eind(w, i)
        uit.append(w[i:e])
        i = e
    return uit


# -- de Info-velden --------------------------------------------------------------

# De standaardeigenschappen in het Info-woordenboek (en in de XMP-metadata).
INFO = {"titel": "Title", "omschrijving": "Subject", "onderwerp": "Subject", "auteur": "Author", "trefwoorden": "Keywords"}
# Velden die de pdf zelf bijhoudt: niet als eigen eigenschap tonen.
_TECHNISCH = {"Title", "Subject", "Author", "Keywords", "Creator", "Producer", "CreationDate", "ModDate", "Trapped", "OaAfdruk"}


def _gelezen(pad_of_data):
    if isinstance(pad_of_data, (bytes, bytearray)):
        return bytes(pad_of_data)
    with open(pad_of_data, "rb") as f:
        return f.read()


def _info_paren(s):
    ref = _ref(s.trailer, rb"/Info")
    if not ref:
        return []
    t = s.object_tekst(ref[0])
    return lees_woordenboek(t) if t else []


def _catalogus(s):
    root = _ref(s.trailer, rb"/Root")
    if not root:
        raise PdfFout("geen /Root")
    return root[0], lees_woordenboek(s.object_tekst(root[0]))


def lees_info(pad_of_data):
    """Alle tekstvelden uit het Info-woordenboek: {naam: tekst}."""
    s = Structuur(_gelezen(pad_of_data))
    uit = {}
    for k, v in _info_paren(s):
        try:
            t = tekst_van(v)
        except (PdfFout, ValueError):
            t = None
        if t is not None:
            uit[k] = t
    return uit


def eigenschappen(pad_of_data):
    """Zoals Documenteigenschappen: {standaard, eigen}; de taal uit /Lang van de catalogus."""
    data = _gelezen(pad_of_data)
    info = lees_info(data)
    standaard = {}
    for naam, veld in (("titel", "Title"), ("omschrijving", "Subject"), ("onderwerp", "Subject"), ("auteur", "Author"), ("trefwoorden", "Keywords")):
        if (info.get(veld) or "").strip():
            standaard[naam] = info[veld].strip()
    try:
        _nr, cat = _catalogus(Structuur(data))
        taal = dict(cat).get("Lang")
        t = tekst_van(taal) if taal else None
        if t and t.strip():
            standaard["taal"] = t.strip()
    except (PdfFout, ValueError, TypeError):
        pass
    eigen = {k: v for k, v in info.items() if k not in _TECHNISCH}
    if info.get("OaAfdruk"):
        eigen["oa-afdruk"] = info["OaAfdruk"]
    return {"standaard": standaard, "eigen": eigen}


# -- XMP: dezelfde velden, zodat Info en XMP overeenkomen (PDF/A) ---------------

_X = {
    "x": "adobe:ns:meta/", "rdf": "http://www.w3.org/1999/02/22-rdf-syntax-ns#", "dc": "http://purl.org/dc/elements/1.1/",
    "pdf": "http://ns.adobe.com/pdf/1.3/", "xmp": "http://ns.adobe.com/xap/1.0/",
}


def _xmp_bij(xmp, info, taal):
    """De XMP-tekst met titel, omschrijving, auteur, trefwoorden en taal bijgewerkt; None als het niet lukt."""
    import xml.etree.ElementTree as ET
    m = re.search(rb"<x:xmpmeta[\s\S]*</x:xmpmeta>|<rdf:RDF[\s\S]*</rdf:RDF>", xmp)
    if not m:
        return None
    for k, v in _X.items():
        ET.register_namespace(k, v)
    for k, v in re.findall(rb'xmlns:([A-Za-z0-9_]+)="([^"]+)"', xmp):
        try:
            ET.register_namespace(k.decode(), v.decode())
        except ValueError:
            pass
    try:
        wortel = ET.fromstring(m.group(0))
    except ET.ParseError:
        return None
    rdf = wortel if wortel.tag == "{%s}RDF" % _X["rdf"] else wortel.find("{%s}RDF" % _X["rdf"])
    if rdf is None:
        return None
    q = lambda p, n: "{%s}%s" % (_X[p], n)  # noqa: E731
    beschr = rdf.findall(q("rdf", "Description"))

    def zoek(p, n):
        for d in beschr:
            el = d.find(q(p, n))
            if el is not None:
                return d, el
            if d.get(q(p, n)) is not None:
                return d, None
        return None, None

    def doel(p):
        for d in beschr:
            if any(k.startswith("{%s}" % _X[p]) for k in list(d.attrib) + [c.tag for c in d]):
                return d
        if beschr:
            return beschr[0]
        d = ET.SubElement(rdf, q("rdf", "Description"), {q("rdf", "about"): ""})
        beschr.append(d)
        return d

    def zet(p, n, waarde, soort):
        d, el = zoek(p, n)
        if d is not None and el is None:
            del d.attrib[q(p, n)]
        if el is not None:
            d.remove(el)
        if waarde is None or waarde == "":
            return
        d = d if d is not None else doel(p)
        el = ET.SubElement(d, q(p, n))
        if soort == "tekst":
            el.text = waarde
            return
        houder = ET.SubElement(el, q("rdf", soort))
        for w in ([x.strip() for x in waarde.split(";") if x.strip()] if soort != "Alt" else [waarde]):
            li = ET.SubElement(houder, q("rdf", "li"))
            li.text = w
            if soort == "Alt":
                li.set("{http://www.w3.org/XML/1998/namespace}lang", "x-default")

    if "Title" in info:
        zet("dc", "title", info["Title"], "Alt")
    if "Subject" in info:
        zet("dc", "description", info["Subject"], "Alt")
    if "Author" in info:
        zet("dc", "creator", info["Author"], "Seq")
    if "Keywords" in info:
        zet("pdf", "Keywords", info["Keywords"], "tekst")
    if taal is not None:
        zet("dc", "language", taal, "Bag")
    nieuw = ET.tostring(wortel, encoding="utf-8")
    nieuw = re.sub(rb"^<\?xml[^>]*\?>\s*", b"", nieuw)
    return xmp[:m.start()] + nieuw + xmp[m.end():]


# -- incrementeel bijwerken ------------------------------------------------------


def bijwerk_bytes(data, info=None, objecten=None):
    """De bytes om achter de pdf te zetten: vervangen objecten en (zo nodig) een nieuw Info-object.

    info: {naam: tekst of None (weghalen)}; objecten: {nummer: lichaam (bytes, zonder "n g obj")}.
    """
    s = Structuur(data)
    if re.search(rb"/Encrypt\b", s.trailer):
        raise PdfFout("versleutelde pdf")
    root = _ref(s.trailer, rb"/Root")
    if not root:
        raise PdfFout("geen /Root")
    grootte = max(_getal(s.trailer, rb"/Size", 0), max(s.objecten) + 1 if s.objecten else 0)
    objecten = dict(objecten or {})
    info_ref = _ref(s.trailer, rb"/Info")
    if info is not None:
        paren = [(k, v) for k, v in _info_paren(s) if k not in info]
        for k, v in info.items():
            if v is not None:
                paren.append((k, tekenreeks(v)))
        if info_ref:
            info_nr = info_ref[0]
        else:
            info_nr = grootte
            grootte += 1
        objecten[info_nr] = maak_woordenboek(paren)
        info_ref = (info_nr, 0)

    def generatie(nr):
        e = s.objecten.get(nr)
        return e[2] if e and e[0] == "n" else 0

    uit = bytearray()
    if not data.endswith((b"\n", b"\r")):
        uit += b"\n"
    plaatsen = []
    for nr in sorted(objecten):
        gen = generatie(nr)
        plaatsen.append((nr, len(data) + len(uit), gen))
        uit += b"%d %d obj\n" % (nr, gen) + objecten[nr] + b"\nendobj\n"
    if info_ref:
        info_ref = (info_ref[0], generatie(info_ref[0]))
    idm = re.search(rb"/ID\s*\[[^\]]*\]", s.trailer)
    id_tekst = idm.group(0) if idm else b""
    info_tekst = b"/Info %d %d R " % info_ref if info_ref else b""
    if s.stroom:
        xref_nr = grootte
        grootte += 1
        xref_offset = len(data) + len(uit)
        rijen = sorted(plaatsen + [(xref_nr, xref_offset, 0)])
        index = b" ".join(b"%d 1" % nr for nr, _o, _g in rijen)
        stroom = b"".join(b"\x01" + o.to_bytes(4, "big") + g.to_bytes(2, "big") for _n, o, g in rijen)
        woord = b"<< /Type /XRef /Size %d /Index [%s] /W [1 4 2] /Root %d %d R %s/Prev %d %s /Length %d >>" % (
            grootte, index, root[0], root[1], info_tekst, s.startxref, id_tekst, len(stroom))
        uit += b"%d 0 obj\n" % xref_nr + woord + b"\nstream\n" + stroom + b"\nendstream\nendobj\n"
    else:
        xref_offset = len(data) + len(uit)
        uit += b"xref\n"
        for nr, off, gen in plaatsen:
            uit += b"%d 1\n%010d %05d n \n" % (nr, off, gen)
        uit += b"trailer\n<< /Size %d /Root %d %d R %s/Prev %d %s >>\n" % (grootte, root[0], root[1], info_tekst, s.startxref, id_tekst)
    uit += b"startxref\n%d\n%%%%EOF\n" % xref_offset
    return bytes(uit)


def info_update(data, info, taal=None):
    """De bijwerking voor Info-velden (en /Lang), met de XMP-metadata erbij als die er is."""
    s = Structuur(data)
    objecten = {}
    if taal is not None or any(k in info for k in ("Title", "Subject", "Author", "Keywords")):
        try:
            cat_nr, cat = _catalogus(s)
            if taal is not None:
                cat = [(k, v) for k, v in cat if k != "Lang"] + ([("Lang", tekenreeks(taal))] if taal else [])
                objecten[cat_nr] = maak_woordenboek(cat)
            meta = _ref_van(dict(cat).get("Metadata", b""))
            e = s.objecten.get(meta[0]) if meta else None
            if e and e[0] == "n":
                _n, _g, begin = _object_op(data, e[1])
                woord = _dict_tekst(data, begin)
                xmp = _stroom(data, begin, woord)
                nieuw = _xmp_bij(xmp, info, taal)
                if nieuw is not None:
                    objecten[meta[0]] = b"<< /Type /Metadata /Subtype /XML /Length %d >>\nstream\n" % len(nieuw) + nieuw + b"\nendstream"
        except (PdfFout, ValueError, zlib.error, KeyError, TypeError):
            pass  # zonder XMP: de Info-velden gaan wel mee
    return bijwerk_bytes(data, info=info, objecten=objecten)


def _schrijf(pad, extra, herschrijf):
    if herschrijf:
        with open(pad, "rb") as f:
            data = f.read()
        with open(pad, "wb") as f:
            f.write(data)
            f.write(extra)
    else:
        with open(pad, "ab") as f:
            f.write(extra)
            f.flush()
            os.fsync(f.fileno())


def zet_info(pad, info, taal=None, herschrijf=False):
    """Info-velden zetten (tekst, of None om weg te halen), als incrementele update."""
    with open(pad, "rb") as f:
        data = f.read()
    _schrijf(pad, info_update(data, info, taal), herschrijf)


def schrijf(pad, tekst, herschrijf=False):
    """De afdruk (JSON-tekst) in de pdf zetten, als incrementele update.

    herschrijf: het hele bestand in één keer opnieuw wegschrijven in plaats van
    toevoegen; voor netwerkschijven (gvfs) die niet kunnen toevoegen. Ook dan
    blijven de bestaande bytes vooraan gelijk.
    """
    zet_info(pad, {"OaAfdruk": tekst}, herschrijf=herschrijf)
    return json.loads(tekst) if tekst else None


# -- digitale handtekeningen -----------------------------------------------------


def _velden(s, cat):
    """(nummer, woordenboek) van elk veld in het formulier, met de kinderen."""
    af = dict(cat).get("AcroForm")
    if not af:
        return None, []
    af_ref = _ref_van(af)
    af_paren = lees_woordenboek(s.object_tekst(af_ref[0])) if af_ref else lees_woordenboek(af)
    uit, gezien = [], set()
    stapel = [_ref_van(x) for x in _rij(dict(af_paren).get("Fields", b"[]"))]
    while stapel:
        r = stapel.pop()
        if not r or r[0] in gezien:
            continue
        gezien.add(r[0])
        t = s.object_tekst(r[0])
        if not t:
            continue
        paren = lees_woordenboek(t)
        uit.append((r[0], paren))
        stapel += [_ref_van(x) for x in _rij(dict(paren).get("Kids", b"[]"))]
    return (af_ref, af_paren), uit


def ondertekening(pad_of_data):
    """Is de pdf digitaal ondertekend? {ondertekend, aantal, namen, geenWijzigingen, blijftGeldig, kanVerwijderen}."""
    data = _gelezen(pad_of_data)
    try:
        s = Structuur(data)
        _nr, cat = _catalogus(s)
        _af, velden = _velden(s, cat)
    except (PdfFout, ValueError, zlib.error, IndexError, TypeError, AttributeError):
        # Niet te ontleden: kijk naar de bytes.
        n = len(re.findall(rb"/ByteRange\s*\[", data))
        return {"formaat": "pdf", "ondertekend": n > 0, "aantal": n, "namen": [], "geenWijzigingen": False, "blijftGeldig": True, "kanVerwijderen": False}
    namen, aantal, p1 = [], 0, False
    for _nr, paren in velden:
        d = dict(paren)
        if d.get("FT", b"").strip() != b"/Sig" or "V" not in d:
            continue
        v = _ref_van(d["V"])
        sig = lees_woordenboek(s.object_tekst(v[0])) if v else lees_woordenboek(d["V"])
        aantal += 1
        naam = dict(sig).get("Name")
        if naam:
            try:
                namen.append(tekst_van(naam))
            except (PdfFout, ValueError):
                pass
        if re.search(rb"/DocMDP[\s\S]*?/P\s+1\b", dict(sig).get("Reference", b"")):
            p1 = True
    perms = dict(cat).get("Perms")
    if perms and b"/DocMDP" in perms and not p1:
        r = _ref_van(perms[perms.index(b"/DocMDP") + 7:])
        if r:
            t = s.object_tekst(r[0]) or b""
            p1 = bool(re.search(rb"/P\s+1\b", t))
    return {
        "formaat": "pdf", "ondertekend": aantal > 0, "aantal": aantal, "namen": [n for n in namen if n],
        # Een certificering die geen wijzigingen toestaat: elke toevoeging maakt haar ongeldig.
        "geenWijzigingen": p1,
        # Anders blijft de handtekening geldig voor de ondertekende versie; de toevoeging staat erachter.
        "blijftGeldig": not p1,
        "kanVerwijderen": aantal > 0,
    }


def zonder_ondertekening_bytes(data):
    """De bijwerking die de handtekeningen uit de pdf haalt: de velden zonder waarde en zonder zichtbare stempel."""
    s = Structuur(data)
    cat_nr, cat = _catalogus(s)
    af, velden = _velden(s, cat)
    objecten = {}
    for nr, paren in velden:
        d = dict(paren)
        if d.get("FT", b"").strip() == b"/Sig" and "V" in d:
            objecten[nr] = maak_woordenboek([(k, v) for k, v in paren if k not in ("V", "AP", "Lock", "SV")])
    nieuw_cat = [(k, v) for k, v in cat if k != "Perms"]
    if af:
        af_ref, af_paren = af
        zonder = [(k, v) for k, v in af_paren if k != "SigFlags"]
        if af_ref:
            objecten[af_ref[0]] = maak_woordenboek(zonder)
        else:
            nieuw_cat = [(k, maak_woordenboek(zonder) if k == "AcroForm" else v) for k, v in nieuw_cat]
    if nieuw_cat != cat:
        objecten[cat_nr] = maak_woordenboek(nieuw_cat)
    if not objecten:
        return b""
    return bijwerk_bytes(data, objecten=objecten)


def verwijder_ondertekening(pad, herschrijf=False):
    with open(pad, "rb") as f:
        data = f.read()
    extra = zonder_ondertekening_bytes(data)
    if extra:
        _schrijf(pad, extra, herschrijf)
