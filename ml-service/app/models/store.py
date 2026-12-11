"""Saving and loading trained models."""
import json
import shutil
import uuid
from datetime import datetime, timezone
from functools import lru_cache

import joblib

from app.config import MODEL_DIR


def new_model_dir():
    model_id = uuid.uuid4().hex
    folder = MODEL_DIR / model_id
    folder.mkdir(parents=True)
    return model_id, folder


def save_meta(folder, meta: dict) -> dict:
    meta.setdefault("createdAt", datetime.now(timezone.utc).isoformat())
    (folder / "meta.json").write_text(json.dumps(meta))
    return meta


def folder_for(model_id: str):
    folder = MODEL_DIR / model_id
    if not model_id.isalnum() or not (folder / "meta.json").is_file():
        raise ValueError("Trained model not found")
    return folder


def meta(model_id: str) -> dict:
    return json.loads((folder_for(model_id) / "meta.json").read_text())


@lru_cache(maxsize=8)
def load(model_id: str):
    """Return (estimator, scalers, meta) for a saved model."""
    folder = folder_for(model_id)
    info = meta(model_id)
    scalers = joblib.load(folder / "scalers.joblib")
    if info["kind"] == "lstm":
        from tensorflow import keras

        model = keras.models.load_model(folder / "model.keras")
    else:
        model = joblib.load(folder / "model.joblib")
    return model, scalers, info


def delete(model_id: str) -> None:
    folder = MODEL_DIR / model_id
    if model_id.isalnum() and folder.is_dir():
        shutil.rmtree(folder)
        load.cache_clear()
