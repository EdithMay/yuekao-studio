# Copyright (c) 2026 EdithMay. All rights reserved.
"""Keep bundled read-only resources separate from writable user data."""

import os
import sys
from pathlib import Path

FROZEN = bool(getattr(sys, "frozen", False))
RESOURCE_ROOT = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent.parent))
USER_ROOT = (
    Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData/Local"))
    / "EdithMay/YuekaoStudio"
)
DEFAULT_DATA = USER_ROOT / "data" if FROZEN else RESOURCE_ROOT / "data"
