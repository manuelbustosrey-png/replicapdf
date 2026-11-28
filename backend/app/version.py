"""Versión única de la aplicación (se sincroniza con VERSION en la raíz)."""

import os
from pathlib import Path

APP_NAME = "ReplicaPDF"
APP_VERSION = os.environ.get("APP_VERSION", "1.0.1")

_ROOT_VERSION = Path(__file__).resolve().parents[2] / "VERSION"
if _ROOT_VERSION.exists():
    try:
        APP_VERSION = _ROOT_VERSION.read_text(encoding="utf-8").strip() or APP_VERSION
    except OSError:
        pass
