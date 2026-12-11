"""Settings shared by the ML service. Everything is overridable by environment variables."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
# Directory shared with the Node backend (uploaded CSV files live here).
STORAGE_DIR = Path(os.getenv("STORAGE_DIR", ROOT.parent / "storage")).resolve()
UPLOAD_DIR = STORAGE_DIR / "uploads"
PROCESSED_DIR = STORAGE_DIR / "processed"
MODEL_DIR = STORAGE_DIR / "models"
API_KEY = os.getenv("ML_API_KEY", "")

for _d in (UPLOAD_DIR, PROCESSED_DIR, MODEL_DIR):
    _d.mkdir(parents=True, exist_ok=True)

STEP_SECONDS = 600
WINDOW = 10
