# -*- coding: utf-8 -*-
"""Tekentjes achter de bestandsnaam in de lijstweergave van Nemo, zoals in de demo.

Nemo heeft voor uitbreidingen geen manier om iets achter de naam te zetten
(alleen emblemen op het pictogram en eigen kolommen). De uitbreiding draait
wel in het Nemo-proces, en de lijstweergave is een GtkTreeView: daar voegen
we aan de naamkolom (de kolom met de uitklappijltjes) een paar kleine
pictogrammen toe, achter de tekst. Wat er per bestand staat, onthoudt de
uitbreiding bij het lezen van de kenmerken (update_file_info); bij het
tekenen wordt dus niets gelezen of opgevraagd.

Dit is alleen in Nemo (en andere verkenners op GTK die dit toestaan); de
Windows Verkenner kan het niet.
"""

import gi

gi.require_version("Gtk", "3.0")
from gi.repository import GLib, Gtk  # noqa: E402

# (kenmerk, pictogram, uitleg) in de volgorde van de demo.
TEKENS = (
    ("vertrouwelijk", "oa-teken-vertrouwelijk", "Vertrouwelijk"),
    ("ingebruik", "oa-teken-ingebruik", "In gebruik"),
    ("voorstellen", "oa-teken-voorstellen", "Een wijzigingsvoorstel wacht op beoordeling"),
    ("legalHold", "oa-teken-legalhold", "Legal hold: niet vernietigen, ook niet na de bewaartermijn"),
    ("bewaartermijn", "oa-teken-bewaartermijn", "Onder bewaartermijn: de opslag houdt het vast"),
    ("vergrendeld", "oa-teken-vergrendeld", "Vergrendeld door de status"),
    ("persoonlijk", "oa-teken-persoonlijk", "Persoonlijk"),
    ("onvolledig", "oa-teken-onvolledig", "Nog metadateren"),
)

# uri → {kenmerk: uitleg} voor wat er nu achter de naam hoort.
_tekens = {}
_GEKOPPELD = "oa-tekentjes"


def onthoud(uri, k, wie=None):
    """Na het lezen van de kenmerken van een bestand: welke tekentjes erachter horen."""
    if not uri:
        return
    aan = {}
    if not k.get("vernietigd"):
        for kenmerk, _icoon, uitleg in TEKENS:
            if kenmerk == "ingebruik":
                if wie:
                    aan[kenmerk] = "In gebruik door %s" % wie
            elif k.get(kenmerk):
                aan[kenmerk] = uitleg + (" (%s)" % k["status"] if kenmerk == "vergrendeld" and k.get("status") else "")
    if aan:
        _tekens[uri] = aan
    else:
        _tekens.pop(uri, None)


def _uri(model, it):
    try:
        f = model.get_value(it, 0)
        return f.get_uri() if f is not None else None
    except Exception:  # noqa: BLE001
        return None


def _kenmerk_van(cel):
    """Welk tekentje deze cel is (aan de naam van het pictogram: Python-attributen op GTK-objecten blijven niet altijd bewaard)."""
    if not isinstance(cel, Gtk.CellRendererPixbuf):
        return None
    naam = cel.get_property("icon-name") or ""
    return next((k for k, icoon, _u in TEKENS if icoon == naam), None)


def _teken(_kolom, cel, model, it, kenmerk):
    aan = _tekens.get(_uri(model, it))
    cel.set_property("visible", bool(aan and kenmerk in aan))


def _uitleg(tv, x, y, toetsenbord, tip):
    """Een tooltip boven een tekentje: wat het betekent (zoals de titels in de demo)."""
    if toetsenbord:
        return False
    try:
        bx, by = tv.convert_widget_to_bin_window_coords(x, y)
        r = tv.get_path_at_pos(bx, by)
        if not r:
            return False
        pad, kolom, cx, _cy = r
        if kolom is not tv.get_expander_column():
            return False
        aan = _tekens.get(_uri(tv.get_model(), tv.get_model().get_iter(pad)))
        if not aan:
            return False
        for cel in kolom.get_cells():
            kenmerk = _kenmerk_van(cel)
            if not kenmerk or kenmerk not in aan:
                continue
            ok, begin, breedte = kolom.cell_get_position(cel)
            if ok and begin <= cx < begin + breedte:
                tip.set_text(aan[kenmerk])
                return True
    except Exception:  # noqa: BLE001
        return False
    return False


def koppel(tv):
    """De tekentjes aan de naamkolom van één lijstweergave toevoegen (één keer)."""
    kolom = tv.get_expander_column() or (tv.get_columns() or [None])[0]
    if kolom is None or any(_kenmerk_van(c) for c in kolom.get_cells()):
        return
    # In de naamkolom, na de naam. Nemo laat de naam de kolom vullen; de tekentjes staan dus rechts in de kolom.
    for kenmerk, icoon, _uitleg in TEKENS:
        cel = Gtk.CellRendererPixbuf()
        cel.set_property("icon-name", icoon)
        cel.set_property("stock-size", Gtk.IconSize.MENU)
        cel.set_property("xpad", 1)
        kolom.pack_start(cel, False)
        kolom.set_cell_data_func(cel, _teken, kenmerk)
    tv.props.has_tooltip = True
    tv.connect("query-tooltip", _uitleg)
    tv.queue_draw()


def _lijsten(w, uit):
    if isinstance(w, Gtk.TreeView) and type(w.get_model()).__name__ == "NemoListModel":
        uit.append(w)
    if isinstance(w, Gtk.Container):
        for c in w.get_children():
            _lijsten(c, uit)
    return uit


def volg(venster):
    """Elke lijstweergave in dit Nemo-venster krijgt de tekentjes, ook nieuwe (een ander tabblad, de weergave gewisseld)."""
    if getattr(venster, "_oa_tekentjes_volgen", False):
        return
    venster._oa_tekentjes_volgen = True

    def kijk():
        try:
            for tv in _lijsten(venster, []):
                koppel(tv)
        except Exception:  # noqa: BLE001 — Nemo mag hier nooit last van hebben
            pass
        return True

    bron = GLib.timeout_add(1500, kijk)
    venster.connect("destroy", lambda *_a: GLib.source_remove(bron))
    GLib.idle_add(lambda: (kijk(), False)[1])
