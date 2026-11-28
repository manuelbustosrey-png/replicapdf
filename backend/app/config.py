"""Configuración por variables de entorno con valores seguros por defecto."""

import os
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_DIR = BACKEND_DIR.parent


def _path_from_env(name: str, default: Path) -> Path:
    value = os.environ.get(name)
    return Path(value).expanduser().resolve() if value else default


DATA_DIR = _path_from_env("DATA_DIR", BACKEND_DIR / "data")
FILES_DIR = DATA_DIR / "files"
TMP_DIR = DATA_DIR / "tmp"
FONT_DIR = _path_from_env("FONT_DIR", BACKEND_DIR / "fonts")
STATIC_DIR = _path_from_env("STATIC_DIR", PROJECT_DIR / "web" / "dist")

DB_PATH = DATA_DIR / "replicapdf.sqlite3"

MAX_UPLOAD_MB = int(os.environ.get("MAX_UPLOAD_MB", "250"))
MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024

# Orígenes permitidos en desarrollo (la app empaquetada usa el mismo origen).
CORS_ORIGINS = [
    o.strip()
    for o in os.environ.get(
        "CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,"
        "http://localhost,https://localhost,capacitor://localhost,http://127.0.0.1:8000",
    ).split(",")
    if o.strip()
]

# Datos públicos de actualización del APK (GitHub Releases).
GITHUB_REPO = os.environ.get("GITHUB_REPO", "manuelbustosrey-png/replicapdf")
APK_URL = os.environ.get("APK_URL", "")

for _directory in (DATA_DIR, FILES_DIR, TMP_DIR):
    _directory.mkdir(parents=True, exist_ok=True)
