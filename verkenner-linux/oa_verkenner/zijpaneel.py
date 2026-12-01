# -*- coding: utf-8 -*-
"""Het paneel van de Office Assistent in het Nemo-venster zelf.

Nemo heeft geen voorziening voor een eigen zijpaneel. De uitbreiding draait
in Nemo en zet de bestandsweergave en het paneel naast elkaar in een
verstelbare verdeling (GtkPaned), rechts van de bestanden, zoals in de demo.
Daarin draait dezelfde webweergave als in het eigen assistentvenster.

Nemo meldt een andere selectie niet aan uitbreidingen. Het paneel volgt de
selectie daarom zelf: in de lijstweergave via de selectie van de GtkTreeView
(model NemoListModel, kolom 0 is het bestand), in de pictogram- en compacte
weergave via het signaal selection-changed van NemoIconViewContainer en de
namen uit de toegankelijkheidslaag (AtkSelection). Geen selectie: de
bestanden in de map.

Dit leunt op de opbouw van het Nemo-venster (Nemo 6). Lukt het plaatsen
niet, dan geeft `Zijpaneel.voor` None en opent de uitbreiding het eigen
venster, zoals voorheen.
"""

import json
import os
import secrets
import sys
import weakref

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("Atk", "1.0")
from gi.repository import Gio, GLib, Gtk  # noqa: E402

from oa_verkenner import bestanden as b  # noqa: E402

INSTELLING = os.path.join(os.environ.get("XDG_CONFIG_HOME") or os.path.expanduser("~/.config"), "oa-verkenner", "nemo.json")
SNELTOETS = "<Control><Alt>a"

# Pad → adres zoals Nemo het bestand kent (dav://… voor een gekoppelde schijf; het pad is dan
# het gvfs-pad). Gevuld door de uitbreiding bij het tonen van bestanden; nodig om Nemo het
# juiste bestand opnieuw te laten lezen.
ADRES = {}
BREEDTE = 400  # standaardbreedte van het paneel
KLEINST = 300


class BrugProces:
    """De brug in een eigen proces (oa_verkenner.hulp), asynchroon vanuit Nemo.

    Zelfde gebruik als Brug voor de webweergave (sleutel, module, zet_selectie),
    maar vragen gaan met vraag_async: geen Python-threads in Nemo.
    """

    def __init__(self, bij_wijziging=None, bij_opslaan=None):
        self.bij_opslaan = bij_opslaan
        self.sleutel = secrets.token_urlsafe(32)
        self.module = None
        self.bij_wijziging = bij_wijziging
        self._wacht = {}
        self._nummer = 0
        self._selectie = ([], None)
        self._proces = None
        self._start()

    def _start(self):
        lib = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        python = sys.executable if sys.executable and os.path.basename(sys.executable).startswith("python") else "python3"
        code = "import sys; sys.path.insert(0, sys.argv[1]); from oa_verkenner.hulp import main; sys.exit(main())"
        self._proces = Gio.Subprocess.new([python, "-c", code, lib], Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE)
        self._in = self._proces.get_stdin_pipe()
        self._uit = Gio.DataInputStream.new(self._proces.get_stdout_pipe())
        self._lees()
        if self._selectie[0]:
            self._stuur({"soort": "selectie", "paden": self._selectie[0], "module": self._selectie[1]})

    def _lees(self):
        proces = self._proces
        self._uit.read_line_async(GLib.PRIORITY_DEFAULT, None, self._regel, proces)

    def _regel(self, stroom, resultaat, proces):
        try:
            regel, _n = stroom.read_line_finish_utf8(resultaat)
        except GLib.Error:
            regel = None
        if regel is None:
            # Het hulpproces is gestopt: openstaande vragen beantwoorden, bij de volgende vraag opnieuw starten.
            if proces is self._proces:
                self._proces = None
                for klaar in list(self._wacht.values()):
                    klaar(500, {"fout": "intern", "melding": "De assistent op deze computer is gestopt; probeer het opnieuw."})
                self._wacht.clear()
            return
        try:
            b = json.loads(regel)
        except ValueError:
            b = {}
        if "gewijzigd" in b:
            if self.bij_wijziging:
                self.bij_wijziging(b["gewijzigd"])
        elif "opgeslagen" in b:
            if self.bij_opslaan:
                self.bij_opslaan(b["opgeslagen"], b.get("fout"))
        else:
            klaar = self._wacht.pop(b.get("id"), None)
            if klaar:
                klaar(b.get("status", 500), b.get("lichaam") or {})
        self._lees()

    def _stuur(self, bericht, klaar=None):
        if self._proces is None:
            self._start()
        self._nummer += 1
        bericht["id"] = self._nummer
        if klaar:
            self._wacht[self._nummer] = klaar
        data = (json.dumps(bericht, ensure_ascii=False) + "\n").encode("utf-8")
        try:
            self._in.write_all(data, None)
        except GLib.Error:
            self._wacht.pop(self._nummer, None)
            self._proces = None
            if klaar:
                klaar(500, {"fout": "intern", "melding": "De assistent op deze computer reageert niet; probeer het opnieuw."})

    def zet_selectie(self, paden, module=None):
        self.module = module
        self._selectie = (list(paden), module)
        self._stuur({"soort": "selectie", "paden": list(paden), "module": module})

    def vraag_async(self, methode, pad, lichaam, klaar):
        self._stuur({"soort": "vraag", "methode": methode, "pad": pad, "lichaam": lichaam}, klaar)

    def stop(self):
        if self._proces is not None:
            try:
                self._in.close(None)
            except GLib.Error:
                pass
            self._proces = None


def lees_instelling():
    try:
        with open(INSTELLING, encoding="utf-8") as f:
            s = json.load(f)
        return s if isinstance(s, dict) else {}
    except (OSError, ValueError):
        return {}


def schrijf_instelling(**waarden):
    s = lees_instelling()
    s.update(waarden)
    try:
        os.makedirs(os.path.dirname(INSTELLING), exist_ok=True)
        tmp = INSTELLING + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(s, f)
        os.replace(tmp, INSTELLING)
    except OSError:
        pass


def _soort(w):
    return type(w).__name__


def zoek(w, naam):
    if _soort(w) == naam:
        return w
    if isinstance(w, Gtk.Container):
        for c in w.get_children():
            r = zoek(c, naam)
            if r is not None:
                return r
    return None


def alle(w, test, uit=None):
    uit = [] if uit is None else uit
    if test(w):
        uit.append(w)
    if isinstance(w, Gtk.Container):
        for c in w.get_children():
            alle(c, test, uit)
    return uit


def voorouder(w, naam):
    while w is not None:
        if _soort(w) == naam:
            return w
        w = w.get_parent()
    return None


def _is_lijst(w):
    return isinstance(w, Gtk.TreeView) and _soort(w.get_model()) == "NemoListModel"


def _is_pictogrammen(w):
    return _soort(w) == "NemoIconViewContainer"


class Zijpaneel:
    """Het paneel in één Nemo-venster."""

    _vensters = weakref.WeakKeyDictionary()  # NemoWindow → Zijpaneel
    laatste = None  # het venster dat het laatst de focus had

    @classmethod
    def voor(cls, window, maak=True):
        z = cls._vensters.get(window)
        if z is None and maak:
            try:
                z = cls(window)
            except Exception:  # noqa: BLE001 — Nemo anders opgebouwd of geen WebKit: het eigen venster
                return None
            cls._vensters[window] = z
        return z

    def __init__(self, window):
        # Eerst nagaan dat WebKit er is, voordat we aan het venster komen.
        from oa_verkenner.web import Paneelweergave  # noqa: F401

        self.window = window
        self.paneel = None
        self.brug = None
        self.open = False
        self.mappen = {}  # NemoWindowSlot → pad van de map
        self.gehaakt = []  # (widget, handler) van de gevolgde weergaven
        self.luisteraars = []  # na een wijziging door het paneel (de balk telt opnieuw)
        self._melden = None
        self._laatste_selectie = None
        self._uitstel = None
        self._zoeker = None
        self._breedte = int(lees_instelling().get("breedte") or BREEDTE)
        self._totaal = 0
        self._plaats()
        groep = Gtk.AccelGroup()
        toets, mod = Gtk.accelerator_parse(SNELTOETS)
        groep.connect(toets, mod, Gtk.AccelFlags.VISIBLE, lambda *_a: self.wissel() or True)
        window.add_accel_group(groep)
        window.connect("focus-in-event", self._focus)
        window.connect("destroy", self._weg)
        Zijpaneel.laatste = weakref.ref(self)
        if lees_instelling().get("open"):
            GLib.idle_add(self._open_bij_start)

    # -- opbouw ------------------------------------------------------------------

    def _plaats(self):
        pane = zoek(self.window, "NemoWindowPane")
        binnen = pane.get_parent() if pane is not None else None
        houder = binnen.get_parent() if binnen is not None else None
        if not isinstance(binnen, Gtk.Paned) or not isinstance(houder, Gtk.Box):
            raise RuntimeError("onbekende opbouw van het Nemo-venster")
        positie = houder.get_children().index(binnen)
        expand = houder.child_get_property(binnen, "expand")
        fill = houder.child_get_property(binnen, "fill")
        padding = houder.child_get_property(binnen, "padding")
        self.verdeling = Gtk.Paned(orientation=Gtk.Orientation.HORIZONTAL)
        self.verdeling.set_name("oa-verdeling")
        houder.remove(binnen)
        self.verdeling.pack1(binnen, True, False)
        self.rechts = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
        self.rechts.set_name("oa-zijpaneel")
        self.rechts.set_no_show_all(True)
        self.verdeling.pack2(self.rechts, False, False)
        houder.pack_start(self.verdeling, expand, fill, padding)
        houder.reorder_child(self.verdeling, positie)
        self.verdeling.show()
        # De breedte van het paneel blijft gelijk als het venster groter of kleiner wordt;
        # alleen slepen aan de scheiding verandert (en bewaart) haar.
        self.verdeling.connect("size-allocate", self._toegewezen)
        self.verdeling.connect("button-release-event", self._gesleept)

    def _maak_paneel(self):
        from oa_verkenner import instellingen
        from oa_verkenner.web import Paneelweergave

        basis = instellingen()["basis"]
        if not basis:
            raise RuntimeError("Het adres van de Office Assistent ontbreekt (instellingen.json).")
        self.brug = BrugProces(bij_wijziging=self._bestand_gewijzigd, bij_opslaan=self._opgeslagen)
        self.paneel = Paneelweergave(basis, self.brug)
        self.paneel.web.set_size_request(KLEINST, -1)
        self.rechts.pack_start(self.paneel.web, True, True, 0)
        self.paneel.web.show()

    # -- tonen en verbergen ---------------------------------------------------

    def _open_bij_start(self):
        if not self.open:
            self.toon()
        return False

    def toon(self, paden=None, module=None):
        """Het paneel tonen; met paden: die bestanden (anders volgt het de selectie)."""
        if self.paneel is None:
            self._maak_paneel()
        if paden:
            self.brug.zet_selectie(paden, module)
            self._laatste_selectie = None
        else:
            self._volg_selectie(forceer=True)
            self.brug.module = module
        if not self.open:
            self.open = True
            self.rechts.show()
            GLib.idle_add(self._zet_breedte)
            schrijf_instelling(open=True)
            self._zoek_weergaven()
            self._zoeker = GLib.timeout_add(1000, self._zoek_weergaven)
        self.paneel.selectie_gewijzigd()
        return True

    def verberg(self):
        if not self.open:
            return
        self.open = False
        self.rechts.hide()
        schrijf_instelling(open=False)
        if self._zoeker:
            GLib.source_remove(self._zoeker)
            self._zoeker = None

    def wissel(self):
        if self.open:
            self.verberg()
        else:
            self.toon()

    def _zet_breedte(self):
        totaal = self.verdeling.get_allocated_width()
        if self.open and totaal > 2 * KLEINST:
            breedte = max(KLEINST, min(self._breedte, totaal - KLEINST))
            self.verdeling.set_position(totaal - breedte)
        return False

    def _toegewezen(self, _w, toewijzing):
        if toewijzing.width != self._totaal:
            self._totaal = toewijzing.width
            if self.open:
                GLib.idle_add(self._zet_breedte)

    def _gesleept(self, *_a):
        if self.open:
            breedte = self.verdeling.get_allocated_width() - self.verdeling.get_position()
            if breedte >= KLEINST:
                self._breedte = breedte
                schrijf_instelling(breedte=breedte)
        return False

    # -- de selectie volgen -----------------------------------------------------

    def map_gezien(self, slot, pad):
        """De balk boven de lijst meldt de map van een tabblad (ook na navigeren)."""
        self.mappen[slot] = pad
        if self.open and slot is self._actief_slot():
            self._na_wijziging()

    def _zoek_weergaven(self):
        if not self.open:
            return False
        bekend = [w for w, _h in self.gehaakt]
        for w in alle(self.window, lambda x: _is_lijst(x) or _is_pictogrammen(x)):
            if any(w is x for x in bekend):
                continue
            if _is_lijst(w):
                h = w.get_selection().connect("changed", self._na_wijziging)
            else:
                h = w.connect("selection-changed", self._na_wijziging)
            self.gehaakt.append((w, h))
            w.connect("destroy", self._vergeet)
        return True

    def _vergeet(self, w):
        self.gehaakt = [(x, h) for x, h in self.gehaakt if x is not w]

    def _na_wijziging(self, *_a):
        if not self.open:
            return
        if self._uitstel:
            GLib.source_remove(self._uitstel)
        self._uitstel = GLib.timeout_add(250, self._volg_selectie)

    def _actief_slot(self):
        focus = self.window.get_focus()
        slot = voorouder(focus, "NemoWindowSlot") if focus is not None else None
        if slot is not None:
            return slot
        for boek in alle(self.window, lambda x: _soort(x) == "NemoNotebook"):
            if boek.get_mapped():
                pagina = boek.get_nth_page(boek.get_current_page())
                if pagina is not None:
                    return pagina
        return None

    def selectie(self):
        """(map, paden) van het actieve tabblad."""
        slot = self._actief_slot()
        if slot is None:
            return None, []
        map_ = self.mappen.get(slot)
        paden = []
        for w in alle(slot, lambda x: (_is_lijst(x) or _is_pictogrammen(x)) and x.get_mapped()):
            if _is_lijst(w):
                model, rijen = w.get_selection().get_selected_rows()
                for r in rijen:
                    try:
                        f = model.get_value(model.get_iter(r), 0)
                        uri = f.get_uri() if f is not None else None
                    except Exception:  # noqa: BLE001
                        uri = None
                    if uri:
                        # Ook davs:// en dergelijke: gvfs geeft er een pad voor.
                        paden.append(Gio.File.new_for_uri(uri).get_path())
            elif map_:
                acc = w.get_accessible()
                try:
                    for i in range(acc.get_selection_count()):
                        naam = acc.ref_selection(i).get_name()
                        if naam:
                            paden.append(os.path.join(map_, naam))
                except Exception:  # noqa: BLE001
                    pass
            break
        paden = [p for p in paden if p and (os.path.isdir(p) or (os.path.isfile(p) and b.soort(p) != "overig"))]
        return map_, paden

    def _volg_selectie(self, forceer=False):
        self._uitstel = None
        if self.paneel is None:
            return False
        map_, paden = self.selectie()
        keuze = paden or ([map_] if map_ else [])
        sleutel = tuple(keuze)
        if not keuze or (sleutel == self._laatste_selectie and not forceer):
            return False
        self._laatste_selectie = sleutel
        # Een gewone klik in Nemo: geen module meer opdringen (die van het menu geldt één keer).
        self.brug.zet_selectie(keuze, None)
        if not forceer:
            self.paneel.selectie_gewijzigd()
        return False

    # -- overig ----------------------------------------------------------------

    def _bestand_gewijzigd(self, pad):
        # Bericht van het hulpproces: Nemo de emblemen en kolommen opnieuw laten lezen.
        _ververs_in_nemo(pad)
        self._meld_later()

    def _meld_later(self):
        if self._melden:
            GLib.source_remove(self._melden)
        self._melden = GLib.timeout_add(500, self._meld)
        return False

    def _opgeslagen(self, pad, _fout):
        # Een werkkopie ging terug naar de netwerkschijf (of niet): Nemo en het paneel bijwerken.
        _ververs_in_nemo(pad)
        if self.paneel is not None and self.open:
            self.paneel.selectie_gewijzigd()

    def _meld(self):
        self._melden = None
        for f in list(self.luisteraars):
            try:
                f()
            except Exception:  # noqa: BLE001
                pass
        return False

    def _focus(self, *_a):
        Zijpaneel.laatste = weakref.ref(self)
        return False

    def _weg(self, *_a):
        if self.brug is not None:
            self.brug.stop()
        if self._zoeker:
            GLib.source_remove(self._zoeker)
            self._zoeker = None
        self.open = False


def _ververs_in_nemo(pad):
    try:
        gi.require_version("Nemo", "3.0")
        from gi.repository import Nemo

        uri = ADRES.get(pad) or Gio.File.new_for_path(pad).get_uri()
        Nemo.FileInfo.create_for_uri(uri).invalidate_extension_info()
    except Exception:  # noqa: BLE001
        pass
    return False


def laatste():
    z = Zijpaneel.laatste() if Zijpaneel.laatste else None
    return z if z is not None and z.window.get_mapped() else None
