# -*- coding: utf-8 -*-
"""De Office Assistent in de verkenner (Nemo, Linux)."""

import json
import os

HIER = os.path.dirname(os.path.abspath(__file__))


def _versie():
    try:
        with open(os.path.join(HIER, "..", "versie.txt"), encoding="utf-8") as f:
            return f.read().strip()
    except OSError:
        return "onbekend"


VERSIE = _versie()


def instellingen():
    """instellingen.json naast het programma (de download zet daar het adres in); OA_BASIS gaat voor."""
    try:
        with open(os.path.join(HIER, "..", "instellingen.json"), encoding="utf-8") as f:
            s = json.load(f)
    except (OSError, ValueError):
        s = {}
    if os.environ.get("OA_BASIS"):
        s["basis"] = os.environ["OA_BASIS"]
    s["basis"] = (s.get("basis") or "").rstrip("/")
    return s
