# -*- coding: utf-8 -*-
"""De Windows Verkenner volgen: welke map is open en wat is geselecteerd.

Windows meldt de selectie in de Verkenner via de Shell-COM-interfaces
(Shell.Application → Windows → Document.SelectedItems). We kijken elke
0,6 seconde naar het Verkenner-venster op de voorgrond; staat het eigen
venster op de voorgrond, dan blijft de laatste selectie staan.

Windows 11 heeft tabbladen: die delen één venster. Het actieve tabblad is het
tabblad waarvan de titel in de titel van het venster staat.
"""

import os
import threading
import time

VERKENNER = ("CabinetWClass", "ExploreWClass")


def kies_tabblad(kandidaten, titel):
    """Uit de tabbladen van één venster het actieve: [(naam, iets)] en de venstertitel. Los te testen, zonder Windows."""
    if len(kandidaten) <= 1:
        return kandidaten[0] if kandidaten else None
    passend = [k for k in kandidaten if k[0] and titel.startswith(k[0])]
    # Bij gelijke namen (twee tabbladen "Documenten"): de langste naam die past, anders de eerste.
    passend.sort(key=lambda k: len(k[0]), reverse=True)
    return passend[0] if passend else kandidaten[0]


def selectie_uit(paden, map_):
    """Wat het paneel krijgt: de geselecteerde bestanden en mappen, of (niets geselecteerd) de open map. Alleen echte paden."""
    echt = [p for p in paden if p and not p.startswith("::") and os.path.exists(p)]
    if echt:
        return tuple(echt)
    return (map_,) if map_ and os.path.isdir(map_) else ()


class Volger(threading.Thread):
    """Leest de selectie van de Verkenner op de voorgrond en meldt een wijziging."""

    def __init__(self, bij_selectie, eigen_venster=lambda: None, interval=0.6):
        super().__init__(name="oa-verkenner-volgen", daemon=True)
        self.bij_selectie = bij_selectie
        self.eigen_venster = eigen_venster
        self.interval = interval
        self.laatst = None
        self.verkenner = None  # het laatste Verkenner-venster (voor de plaats van het eigen venster)
        self._stop = threading.Event()

    def stop(self):
        self._stop.set()

    def run(self):
        import pythoncom  # pywin32
        import win32com.client
        import win32gui

        pythoncom.CoInitialize()
        shell = win32com.client.Dispatch("Shell.Application")
        while not self._stop.wait(self.interval):
            try:
                hwnd = win32gui.GetForegroundWindow()
                if not hwnd or win32gui.GetClassName(hwnd) not in VERKENNER:
                    continue
                self.verkenner = hwnd
                keuze = self._lees(shell, hwnd, win32gui.GetWindowText(hwnd))
                if keuze and keuze != self.laatst:
                    self.laatst = keuze
                    self.bij_selectie(list(keuze), None)
            except Exception:  # noqa: BLE001 — een Verkenner die net sluit, een tabblad dat wisselt: de volgende keer opnieuw
                time.sleep(self.interval)

    @staticmethod
    def _lees(shell, hwnd, titel):
        kandidaten = []
        for w in shell.Windows():
            try:
                if int(w.HWND) != hwnd:
                    continue
                doc = w.Document
                kandidaten.append((str(doc.Folder.Title or ""), doc))
            except Exception:  # noqa: BLE001 — Internet Explorer-resten, een tabblad zonder map
                continue
        gekozen = kies_tabblad(kandidaten, titel)
        if not gekozen:
            return None
        doc = gekozen[1]
        map_ = str(doc.Folder.Self.Path or "")
        paden = []
        for item in doc.SelectedItems():
            try:
                paden.append(str(item.Path))
            except Exception:  # noqa: BLE001
                continue
        return selectie_uit(paden, map_)


def werkgebied_naast(hwnd, breedte):
    """(x, y, breedte, hoogte) voor het eigen venster: rechts op het scherm waar de Verkenner staat."""
    try:
        import win32api

        info = win32api.GetMonitorInfo(win32api.MonitorFromWindow(hwnd or None, 2))  # MONITOR_DEFAULTTONEAREST
        links, boven, rechts, onder = info["Work"]
    except Exception:  # noqa: BLE001
        return None
    return rechts - breedte, boven, breedte, onder - boven
