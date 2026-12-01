# -*- coding: utf-8 -*-
"""Eén venster per gebruiker.

Het rechtermuismenu start de assistent opnieuw, één keer per gekozen
bestand (zo werkt de Verkenner met een gewoon menu-item). Draait het venster
al, dan stuurt de nieuwe start de paden erheen en stopt. Het venster bundelt
wat binnen korte tijd binnenkomt tot één selectie.

Het venster luistert op 127.0.0.1 op een willekeurige poort; poort en een
geheim staan in een bestand dat alleen de gebruiker kan lezen
(%LOCALAPPDATA%\\OfficeAssistent\\venster.json).
"""

import json
import os
import secrets
import socket
import threading
import time

from oa_verkenner import bestanden as b

BUNDEL = 0.6  # seconden: zo lang wachten op meer paden uit dezelfde keuze in het menu


def _bestand():
    return os.path.join(os.path.dirname(b._gebruikersmap("cache")), "venster.json")


def stuur(paden, module=None, tijd=2.0):
    """Naar een venster dat al draait; True als dat lukte."""
    try:
        with open(_bestand(), encoding="utf-8") as f:
            v = json.load(f)
        with socket.create_connection(("127.0.0.1", int(v["poort"])), timeout=tijd) as s:
            s.sendall((json.dumps({"geheim": v["geheim"], "paden": list(paden), "module": module}) + "\n").encode("utf-8"))
            s.settimeout(tijd)
            return s.recv(16).startswith(b"ok")
    except (OSError, ValueError, KeyError):
        return False


class Luisteraar:
    """In het venster: ontvangt paden van nieuwe starts en geeft ze (gebundeld) door."""

    def __init__(self, bij_paden):
        self.bij_paden = bij_paden
        self.geheim = secrets.token_urlsafe(24)
        self.server = socket.create_server(("127.0.0.1", 0))
        self._wacht = []
        self._module = None
        self._klok = None
        self._slot = threading.Lock()
        os.makedirs(os.path.dirname(_bestand()), exist_ok=True)
        with open(_bestand(), "w", encoding="utf-8") as f:
            json.dump({"poort": self.server.getsockname()[1], "geheim": self.geheim, "pid": os.getpid()}, f)
        try:
            os.remove(_slot())
        except OSError:
            pass
        threading.Thread(target=self._luister, name="oa-enkel", daemon=True).start()

    def _luister(self):
        while True:
            try:
                c, _a = self.server.accept()
            except OSError:
                return
            with c:
                try:
                    c.settimeout(3)
                    data = b""
                    while not data.endswith(b"\n") and len(data) < 1 << 20:
                        stuk = c.recv(65536)
                        if not stuk:
                            break
                        data += stuk
                    v = json.loads(data.decode("utf-8"))
                    if not secrets.compare_digest(str(v.get("geheim", "")), self.geheim):
                        continue
                    self._ontvang([str(p) for p in v.get("paden") or []], v.get("module"))
                    c.sendall(b"ok\n")
                except (OSError, ValueError):
                    continue

    def _ontvang(self, paden, module):
        with self._slot:
            self._wacht.extend(p for p in paden if p not in self._wacht)
            self._module = module or self._module
            if self._klok:
                self._klok.cancel()
            self._klok = threading.Timer(BUNDEL, self._geef_door)
            self._klok.daemon = True
            self._klok.start()

    def _geef_door(self):
        with self._slot:
            paden, module = self._wacht, self._module
            self._wacht, self._module, self._klok = [], None, None
        if paden:
            self.bij_paden(paden, module)

    def stop(self):
        try:
            self.server.close()
            os.remove(_bestand())
        except OSError:
            pass


def _slot():
    return os.path.join(os.path.dirname(_bestand()), "venster.lock")


def eerste(paden, module=None):
    """Bij het starten: stuur naar een venster dat al draait (False), of word zelf het venster (True).

    Kiest iemand in de Verkenner drie bestanden, dan starten er drie tegelijk.
    Eén maakt het slotbestand en wordt het venster; de andere wachten even en
    sturen hun pad dan naar dat venster.
    """
    if stuur(paden, module):
        return False
    os.makedirs(os.path.dirname(_slot()), exist_ok=True)
    for poging in range(2):
        try:
            fd = os.open(_slot(), os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            os.write(fd, str(os.getpid()).encode())
            os.close(fd)
            return True
        except FileExistsError:
            try:
                oud = time.time() - os.path.getmtime(_slot()) > 20
            except OSError:
                oud = True
            if oud and poging == 0:
                try:
                    os.remove(_slot())  # een slot van een venster dat niet meer bestaat
                except OSError:
                    pass
                continue
            for _ in range(50):
                time.sleep(0.1)
                if stuur(paden, module):
                    return False
            return True
    return True
