# -*- coding: utf-8 -*-
"""Start van het naastvenster (pythonw: zonder zwart venster). Het rechtermuismenu en de snelkoppeling roepen dit aan."""
import os
import sys

HIER = os.path.dirname(os.path.abspath(__file__))
if HIER not in sys.path:
    sys.path.insert(0, HIER)

from oa_windows.app import main  # noqa: E402

sys.exit(main())
