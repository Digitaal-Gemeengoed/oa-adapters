# -*- coding: utf-8 -*-
"""De Office Assistent in Nemo (nemo-python).

- Rechtermuismenu: Office Assistent → Assistent openen, Metadateren,
  Classificeren; op de achtergrond van een map: de assistent voor de map.
- Tabblad *Office Assistent* in Eigenschappen: wat het platform over het
  bestand weet, met knoppen naar de assistent.
- Emblemen en kolommen: in het platform, vergrendeld, geanonimiseerd;
  objecttype, status, classificatie, bewaren tot.
- Een balk boven de bestandslijst: hoeveel bestanden van de map in het
  platform staan, met een knop voor het paneel.
- Het paneel zelf staat rechts in het Nemo-venster (oa_verkenner.zijpaneel)
  en volgt de selectie; Ctrl+Alt+A toont of verbergt het. Lukt dat niet (of
  staat "paneelInNemo": false in instellingen.json), dan opent het eigen
  assistentvenster oa-verkenner.

Alles hier leest alleen het bestand en zijn kenmerken (attributen user.oa.*),
zonder netwerk: Nemo blijft snel, ook zonder verbinding. Wat het platform
weet, schrijft het assistentvenster (oa-verkenner) bij het bestand.
"""

import os
import subprocess
import sys
import threading

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("Nemo", "3.0")
from gi.repository import GLib, GObject, Gtk, Nemo  # noqa: E402

# installeer.sh vult @LIB@ en @BIN@ in; zo niet, dan de standaardplaatsen.
LIB = os.environ.get("OA_VERKENNER_LIB") or ("@LIB@" if not "@LIB@".startswith("@") else os.path.join(os.path.expanduser("~"), ".local", "share", "oa-verkenner"))
if LIB not in sys.path:
    sys.path.insert(0, LIB)

from oa_verkenner import bestanden as b  # noqa: E402
from oa_verkenner import instellingen  # noqa: E402

try:  # Tekentjes achter de naam in de lijstweergave (alleen Nemo); lukt het niet, dan blijft alles verder werken.
    from oa_verkenner import tekentjes  # noqa: E402
except Exception:  # noqa: BLE001
    tekentjes = None

PROGRAMMA = os.environ.get("OA_VERKENNER_PROGRAMMA") or ("@BIN@/oa-verkenner" if not "@BIN@".startswith("@") else os.path.join(os.path.expanduser("~"), ".local", "bin", "oa-verkenner"))
EMBLEEM = {
    "platform": "emblem-oa-platform", "vergrendeld": "emblem-oa-vergrendeld", "geanonimiseerd": "emblem-oa-geanonimiseerd", "persoonlijk": "emblem-oa-persoonlijk",
    "vernietigd": "emblem-oa-vernietigd",
    # Zoals in de demo.
    "legalHold": "emblem-oa-legalhold", "bewaartermijn": "emblem-oa-bewaartermijn", "onvolledig": "emblem-oa-metadateren", "vertrouwelijk": "emblem-oa-vertrouwelijk",
    "voorstellen": "emblem-oa-actie", "ingebruik": "emblem-oa-ingebruik",
}


def _status(k):
    """De kolom Status: de status van het object als het die heeft (in bewerking, definitief, lopend, afgesloten …), anders wat het is."""
    if k.get("vernietigd"):
        return k["vernietigd"]
    if not k.get("identificatie"):
        return ""
    if k.get("status"):
        return k["status"]
    if k.get("persoonlijk"):
        return "persoonlijk"
    if k.get("onvolledig"):
        return "nog metadateren"
    return "zakelijk"


def _lock(k, wie):
    """De kolom Lock: wat het object nu vastzet. In gebruik (een kantoorprogramma heeft het open), vergrendeld (de status), legal hold, en de bewaartermijn (Object Lock)."""
    delen = []
    if wie:
        delen.append("in gebruik door %s" % wie)
    if k.get("vernietigd"):
        return " · ".join(delen)
    if k.get("vergrendeld"):
        delen.append("vergrendeld" + (" (%s)" % k["status"] if k.get("status") else ""))
    if k.get("legalHold"):
        delen.append("legal hold")
    if k.get("bewaartermijn"):
        delen.append("bewaartermijn")
    return " · ".join(delen)


def _pad(bestand):
    """Het pad op deze computer, of None.

    Ook voor een gekoppelde netwerkschijf (davs://, smb:// …): gvfs geeft die een
    pad onder /run/user/…/gvfs/, zolang gvfs-fuse draait (standaard in Linux Mint).
    """
    loc = bestand.get_location()
    return loc.get_path() if loc else None


def _relevant(pad):
    return pad and os.path.isfile(pad) and b.soort(pad) != "overig"


def start(paden, module=None):
    opdracht = [PROGRAMMA] + (["--module", module] if module else []) + list(paden)
    try:
        subprocess.Popen(opdracht, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    except OSError as e:
        d = Gtk.MessageDialog(message_type=Gtk.MessageType.ERROR, buttons=Gtk.ButtonsType.CLOSE, text="Office Assistent")
        d.format_secondary_text("Het assistentvenster kon niet worden gestart (%s). Installeer de verkenner opnieuw." % e.strerror)
        d.run()
        d.destroy()


def _paneel_in_nemo():
    if os.environ.get("OA_VERKENNER_VENSTER"):
        return False
    return instellingen().get("paneelInNemo", True) is not False


def zijpaneel(window, maak=True):
    """Het paneel in dit Nemo-venster, of None (dan het eigen venster)."""
    if window is None or not _paneel_in_nemo():
        return None
    try:
        from oa_verkenner.zijpaneel import Zijpaneel
    except Exception:  # noqa: BLE001 — geen WebKitGTK in Nemo
        return None
    return Zijpaneel.voor(window, maak)


def assistent(window, paden, module=None):
    """De assistent voor deze bestanden: in het Nemo-venster, anders het eigen venster."""
    z = zijpaneel(window)
    if z is None and window is None and _paneel_in_nemo():
        try:
            from oa_verkenner.zijpaneel import laatste

            z = laatste()
        except Exception:  # noqa: BLE001
            z = None
    if z is not None:
        try:
            z.toon(paden, module)
            return
        except Exception:  # noqa: BLE001 — bijvoorbeeld geen adres: het eigen venster meldt het
            pass
    start(paden, module)


def _datum(w):
    if not w:
        return ""
    if w == "blijvend":
        return "blijvend bewaren"
    if len(w) >= 10 and w[4] == "-":
        return "%s-%s-%s" % (w[8:10], w[5:7], w[0:4])
    return w


class OfficeAssistent(GObject.GObject, Nemo.MenuProvider, Nemo.InfoProvider, Nemo.ColumnProvider, Nemo.PropertyPageProvider, Nemo.LocationWidgetProvider, Nemo.NameAndDescProvider):
    def __init__(self):
        super().__init__()

    # -- Nemo → Bewerken → Plugins -------------------------------------------

    def get_name_and_desc(self):
        return ["Office Assistent:::Metadateren, classificeren en vastleggen in het platform, vanuit de verkenner"]

    # -- Rechtermuismenu -----------------------------------------------------

    def get_file_items(self, window, files):
        paden = [p for p in (_pad(f) for f in files) if p]
        if not paden or not any(_relevant(p) or os.path.isdir(p) for p in paden):
            return []
        hoofd = Nemo.MenuItem(name="OfficeAssistent::Menu", label="Office Assistent", tip="De Office Assistent bij deze bestanden", icon="oa-verkenner")
        sub = Nemo.Menu()
        hoofd.set_submenu(sub)
        for naam, label, module, tip in (
            ("Openen", "Assistent openen", None, "Overzicht: in het platform, versie, status"),
            ("Metadateren", "Metadateren", "meta", "Kenmerken van het stuk invullen"),
            ("Classificeren", "Classificeren", "clas", "Selectielijst en bewaartermijn"),
        ):
            item = Nemo.MenuItem(name="OfficeAssistent::%s" % naam, label=label, tip=tip, icon="")
            item.connect("activate", lambda _i, m=module: assistent(window, paden, m))
            sub.append_item(item)
        return [hoofd]

    def get_background_items(self, window, map_):
        pad = _pad(map_)
        if not pad or not os.path.isdir(pad):
            return []
        item = Nemo.MenuItem(name="OfficeAssistent::Map", label="Office Assistent voor deze map", tip="De assistent met de documenten in deze map", icon="oa-verkenner")
        item.connect("activate", lambda _i: assistent(window, [pad]))
        return [item]

    # -- Emblemen en kolommen ------------------------------------------------

    def get_columns(self):
        return (
            Nemo.Column(name="OfficeAssistent::objecttype", attribute="oa_objecttype", label="Objecttype", description="Het objecttype in het platform van de Office Assistent"),
            Nemo.Column(name="OfficeAssistent::status", attribute="oa_status", label="Status (OA)", description="De status van het object in het platform: in bewerking, definitief, lopend, afgesloten … (of zakelijk, persoonlijk, nog metadateren)"),
            Nemo.Column(name="OfficeAssistent::lock", attribute="oa_lock", label="Lock", description="Wat het object vastzet: in gebruik, vergrendeld, legal hold, bewaartermijn"),
            Nemo.Column(name="OfficeAssistent::classificatie", attribute="oa_classificatie", label="Classificatie", description="Resultaat uit de selectielijst"),
            Nemo.Column(name="OfficeAssistent::bewaren", attribute="oa_bewaren", label="Bewaring", description="Archiefactiedatum, blijvend bewaren, of de termijn als die nog niet is ingegaan"),
            Nemo.Column(name="OfficeAssistent::kenmerk", attribute="oa_kenmerk", label="Kenmerk", description="Zaaknummer of dossierkenmerk"),
            Nemo.Column(name="OfficeAssistent::door", attribute="oa_door", label="Gewijzigd door (OA)", description="Wie het laatst iets vastlegde in het platform"),
        )

    def update_file_info(self, bestand):
        pad = _pad(bestand)
        k = {}
        afstand = bool(pad) and b.op_afstand(pad)
        if afstand:
            try:
                from oa_verkenner.zijpaneel import ADRES

                ADRES[pad] = bestand.get_uri()
            except Exception:  # noqa: BLE001
                pass
        # Op een netwerkschijf: niets openen of opvragen, alleen wat de assistent al weet.
        if (afstand and not bestand.is_directory() and b.soort(pad) != "overig") or (not afstand and _relevant(pad)):
            try:
                k = b.lees_kenmerken(pad, met_afdruk=not afstand)
            except Exception:  # noqa: BLE001 — een kapot bestand mag Nemo niet hinderen
                k = {}
        elif pad and bestand.is_directory():
            # Een map die als map, dossier of zaak in het platform staat (lokaal: de markering lezen; op afstand: de cache).
            try:
                k = b.lees_kenmerken(pad, met_afdruk=not afstand)
            except Exception:  # noqa: BLE001
                k = {}
        # Open in een kantoorprogramma (een vergrendelbestand ernaast)? Ook voor bestanden die nog niet in het platform staan.
        wie = None
        if pad and not bestand.is_directory():
            try:
                wie = b.in_gebruik(pad)
            except Exception:  # noqa: BLE001
                wie = None
        if wie:
            bestand.add_emblem(EMBLEEM["ingebruik"])
        if k.get("vernietigd"):
            # In het platform vernietigd of overgebracht: deze kopie hoort er niet meer.
            bestand.add_emblem(EMBLEEM["vernietigd"])
        elif k.get("identificatie"):
            # Op het pictogram alleen het belangrijkste (ook voor de pictogramweergave); de rest staat als tekentjes achter de naam.
            for soort in ("legalHold", "vergrendeld", "persoonlijk"):
                if k.get(soort):
                    bestand.add_emblem(EMBLEEM[soort])
            if not tekentjes:
                for soort in ("voorstellen", "onvolledig", "vertrouwelijk", "bewaartermijn", "geanonimiseerd"):
                    if k.get(soort):
                        bestand.add_emblem(EMBLEEM[soort])
            bestand.add_emblem(EMBLEEM["platform"])
        if tekentjes:
            tekentjes.onthoud(bestand.get_uri(), k, wie)
        bestand.add_string_attribute("oa_objecttype", k.get("objecttype") or "")
        bestand.add_string_attribute("oa_status", _status(k))
        bestand.add_string_attribute("oa_lock", _lock(k, wie))
        bestand.add_string_attribute("oa_classificatie", k.get("classificatie") or "")
        bestand.add_string_attribute("oa_bewaren", _datum(k.get("bewarenTot")))
        bestand.add_string_attribute("oa_kenmerk", k.get("kenmerk") or "")
        bestand.add_string_attribute("oa_door", k.get("gewijzigdDoor") or "")
        return Nemo.OperationResult.COMPLETE

    # -- Tabblad in Eigenschappen --------------------------------------------

    def get_property_pages(self, files):
        if len(files) != 1:
            return []
        pad = _pad(files[0])
        if not _relevant(pad):
            return []
        label = Gtk.Label(label="Office Assistent")
        label.show()
        return [Nemo.PropertyPage(name="OfficeAssistent::Eigenschappen", label=label, page=self._tabblad(pad))]

    def _tabblad(self, pad):
        vak = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=12, margin=18)
        try:
            k = b.lees_kenmerken(pad)
            st = b.lees_standaard(pad) if b.kantoor(pad) else {}
        except Exception as e:  # noqa: BLE001
            k, st = {}, {}
            vak.pack_start(Gtk.Label(label="Dit bestand kan de assistent niet lezen: %s" % e, xalign=0, wrap=True), False, False, 0)
        kop = Gtk.Label(xalign=0, wrap=True)
        if k.get("identificatie"):
            kop.set_markup("<b>In het platform van de Office Assistent</b>")
        else:
            kop.set_markup("<b>Nog niet in het platform</b>\nKies <i>Assistent openen</i> om het bestand vast te leggen, te metadateren en te classificeren.")
        vak.pack_start(kop, False, False, 0)
        rooster = Gtk.Grid(column_spacing=16, row_spacing=6)
        rijen = [
            ("Titel", st.get("titel")),
            ("Objecttype", k.get("objecttype")),
            ("Versie", str(k["versie"]) if k.get("versie") else None),
            ("Status", _status(k) or None),
            ("Lock", _lock(k, b.in_gebruik(pad)) or None),
            ("Classificatie", k.get("classificatie")),
            ("Bewaring", _datum(k.get("bewarenTot"))),
            ("Kenmerk", k.get("kenmerk")),
            ("Gewijzigd door", k.get("gewijzigdDoor")),
            ("Vergrendeld", "ja: wijzigen alleen via een voorstel" if k.get("vergrendeld") else None),
            ("Geanonimiseerd", "ja, de nieuwste versie" if k.get("geanonimiseerd") else None),
            ("Aard", "persoonlijk (buiten het archief)" if k.get("persoonlijk") else None),
            ("Identificatie", k.get("identificatie")),
        ]
        r = 0
        for naam, waarde in rijen:
            if not waarde:
                continue
            l = Gtk.Label(label=naam, xalign=1)
            l.get_style_context().add_class("dim-label")
            w = Gtk.Label(label=waarde, xalign=0, selectable=True, wrap=True)
            rooster.attach(l, 0, r, 1, 1)
            rooster.attach(w, 1, r, 1, 1)
            r += 1
        if r:
            vak.pack_start(rooster, False, False, 0)
        if k.get("bijgewerkt"):
            vak.pack_start(Gtk.Label(label="Bijgewerkt door de assistent op %s." % _datum(k["bijgewerkt"][:10]), xalign=0), False, False, 0)
        knoppen = Gtk.Box(spacing=6)
        for label, module in (("Assistent openen", None), ("Metadateren", "meta"), ("Classificeren", "clas")):
            knop = Gtk.Button(label=label)
            knop.connect("clicked", lambda _k, m=module: assistent(None, [pad], m))
            knoppen.pack_start(knop, False, False, 0)
        vak.pack_start(knoppen, False, False, 6)
        vak.show_all()
        return vak

    # -- Balk boven de bestandslijst -----------------------------------------

    def get_widget(self, uri, window):
        from gi.repository import Gio

        if tekentjes:
            try:
                tekentjes.volg(window)
            except Exception:  # noqa: BLE001
                pass
        pad = Gio.File.new_for_uri(uri).get_path()
        if not pad or not os.path.isdir(pad):
            return None
        balk = Gtk.Box(spacing=8, margin_start=10, margin_end=10, margin_top=4, margin_bottom=4)
        balk.set_name("oa-balk")
        icoon = Gtk.Image.new_from_icon_name("oa-verkenner", Gtk.IconSize.MENU)
        tekst = Gtk.Label(label="Office Assistent", xalign=0)
        z = zijpaneel(window)
        if z is not None:
            knop = Gtk.Button(label="Paneel")
            knop.set_tooltip_text("Het paneel van de Office Assistent tonen of verbergen (Ctrl+Alt+A)")
            knop.connect("clicked", lambda _k: z.wissel())

            def gezet(w, _oud):
                # De balk hangt nu in een tabblad: zo weet het paneel welke map daar open is.
                from oa_verkenner.zijpaneel import voorouder

                slot = voorouder(w, "NemoWindowSlot")
                if slot is not None:
                    z.map_gezien(slot, pad)

            balk.connect("hierarchy-changed", gezet)
        else:
            knop = Gtk.Button(label="Assistent voor deze map")
            knop.connect("clicked", lambda _k: start([pad]))
        knop.set_relief(Gtk.ReliefStyle.NONE)
        balk.pack_start(icoon, False, False, 0)
        balk.pack_start(tekst, True, True, 0)
        balk.pack_end(knop, False, False, 0)

        def tel():
            # Buiten de hoofdthread: een grote map tellen mag Nemo niet ophouden.
            totaal = vast = 0
            afstand = b.op_afstand(pad)
            try:
                a = b.lees_mapafdruk(pad)
            except Exception:  # noqa: BLE001
                a = None
            soort_map = (a or {}).get("objecttype") if a else None
            try:
                for naam in os.listdir(pad):
                    q = os.path.join(pad, naam)
                    if naam.startswith(".") or not _relevant(q):
                        continue
                    totaal += 1
                    try:
                        if b.lees_kenmerken(q, met_afdruk=not afstand).get("identificatie"):
                            vast += 1
                    except Exception:  # noqa: BLE001
                        pass
                    if totaal >= 2000:
                        break
            except OSError:
                pass
            GLib.idle_add(toon, totaal, vast, soort_map)

        def toon(totaal, vast, soort_map=None):
            voor = "Office Assistent · deze map is een %s in het platform · " % soort_map if soort_map else "Office Assistent · "
            if not totaal:
                if z is None and not soort_map:
                    balk.hide()
                else:
                    tekst.set_text(voor + "geen documenten in deze map")
                    balk.show_all()
                return False
            if vast == totaal:
                tekst.set_text(voor + "alle %d documenten erin staan in het platform" % totaal)
            else:
                tekst.set_text(voor + "%d van %d documenten erin staan in het platform" % (vast, totaal))
            balk.show_all()
            return False

        def opnieuw():
            threading.Thread(target=tel, name="oa-balk", daemon=True).start()

        if z is not None:
            # Na vastleggen vanuit het paneel: opnieuw tellen.
            z.luisteraars.append(opnieuw)
            balk.connect("destroy", lambda _w: opnieuw in z.luisteraars and z.luisteraars.remove(opnieuw))
        opnieuw()
        balk.set_no_show_all(False)
        return balk
