"""Cleaning, feature extraction, chronological splitting and window generation.

Anything that learns from data (replacement mean, outlier fences, scalers) is fitted on
the training rows only and then applied to validation and test rows.
"""
import json
import uuid
from datetime import datetime, timezone

import numpy as np
import pandas as pd
from sklearn.preprocessing import MinMaxScaler

from app.config import PROCESSED_DIR, STEP_SECONDS, WINDOW
from app.preprocessing import loader

PRESETS = {
    "history": ["active_power", "wind_speed", "wind_direction"],
    "weather": ["wind_speed", "theoretical_power", "wind_direction"],
}
ESTIMATION_FEATURES = ["wind_speed", "theoretical_power", "wind_direction", "month", "week", "day", "hour"]

def add_time_features(df: pd.DataFrame) -> pd.DataFrame:
    t = df["timestamp"].dt
    df["month"] = t.month
    df["week"] = t.isocalendar().week.astype(int).to_numpy()
    df["day"] = t.day
    df["hour"] = t.hour
    return df


def split_bounds(n: int, test_fraction: float, val_fraction: float):
    """Row indices where validation and testing start. Order is never shuffled."""
    test_start = int(round(n * (1 - test_fraction)))
    val_start = int(round(test_start * (1 - val_fraction)))
    return val_start, test_start


def run(path: str, mapping: dict, options: dict) -> dict:
    negative = options.get("negativeStrategy", "train_mean")
    missing = options.get("missingStrategy", "drop")
    test_fraction = float(options.get("testFraction", 0.2))
    val_fraction = float(options.get("validationFraction", 0.1))
    if negative not in ("train_mean", "zero", "keep"):
        raise ValueError("negativeStrategy must be train_mean, zero or keep")
    if missing not in ("drop", "forward_fill"):
        raise ValueError("missingStrategy must be drop or forward_fill")
    if not 0.05 <= test_fraction <= 0.5 or not 0.05 <= val_fraction <= 0.5:
        raise ValueError("Test and validation fractions must be between 0.05 and 0.5")

    raw = loader.canonical(loader.read_csv(path), mapping)
    report = {"inputRows": len(raw), "invalidTimestamps": int(raw["timestamp"].isna().sum())}
    df = raw.dropna(subset=["timestamp"]).sort_values("timestamp", kind="stable")
    before = len(df)
    df = df.drop_duplicates(subset="timestamp", keep="first").reset_index(drop=True)
    report["duplicatesRemoved"] = before - len(df)
    report["missingValues"] = {c: int(v) for c, v in df[loader.NUMERIC].isna().sum().items()}

    if missing == "forward_fill":  # uses past values only, so no leakage
        df[loader.NUMERIC] = df[loader.NUMERIC].ffill(limit=3)
    before = len(df)
    df = df.dropna(subset=loader.NUMERIC).reset_index(drop=True)
    report["rowsDroppedMissing"] = before - len(df)
    if len(df) < 500:
        raise ValueError("At least 500 usable rows are needed")

    val_start, test_start = split_bounds(len(df), test_fraction, val_fraction)
    train = df.iloc[:test_start]

    is_negative = df["active_power"] < 0
    train_mean = float(train["active_power"].mean())
    df["was_negative"] = is_negative.astype(int)
    if negative == "train_mean":
        df.loc[is_negative, "active_power"] = train_mean
    elif negative == "zero":
        df.loc[is_negative, "active_power"] = 0.0
    report["negativeValues"] = int(is_negative.sum())
    report["trainingMeanPower"] = round(train_mean, 4)
    report["replacementValue"] = {"train_mean": round(train_mean, 4), "zero": 0.0, "keep": None}[negative]

    # IQR fences from training rows. Outliers are flagged, not removed: extreme wind is real.
    flags = np.zeros(len(df), dtype=bool)
    report["outliers"] = {}
    for col in loader.NUMERIC:
        q1, q3 = df.iloc[:test_start][col].quantile([0.25, 0.75])
        lo, hi = q1 - 1.5 * (q3 - q1), q3 + 1.5 * (q3 - q1)
        out = (df[col] < lo) | (df[col] > hi)
        report["outliers"][col] = {"count": int(out.sum()), "lower": round(float(lo), 3), "upper": round(float(hi), 3)}
        flags |= out.to_numpy()
    df["is_outlier"] = flags.astype(int)
    df = add_time_features(df)

    df["split"] = "train"
    df.loc[val_start : test_start - 1, "split"] = "validation"
    df.loc[test_start:, "split"] = "test"

    columns = sorted(set(loader.NUMERIC) | set(ESTIMATION_FEATURES))
    scaler = MinMaxScaler().fit(df.iloc[:val_start][columns])
    report["scaling"] = {
        c: {"min": float(lo), "max": float(hi)}
        for c, lo, hi in zip(columns, scaler.data_min_, scaler.data_max_)
    }
    report["splits"] = {
        name: {
            "rows": int(len(part)),
            "start": part["timestamp"].iloc[0].isoformat(),
            "end": part["timestamp"].iloc[-1].isoformat(),
        }
        for name, part in ((s, df[df["split"] == s]) for s in ("train", "validation", "test"))
    }

    job_id = uuid.uuid4().hex
    folder = PROCESSED_DIR / job_id
    folder.mkdir(parents=True)
    df.to_csv(folder / "clean.csv", index=False)
    report.update(
        processedId=job_id,
        outputRows=len(df),
        createdAt=datetime.now(timezone.utc).isoformat(),
        options={
            "negativeStrategy": negative,
            "missingStrategy": missing,
            "testFraction": test_fraction,
            "validationFraction": val_fraction,
        },
    )
    (folder / "meta.json").write_text(json.dumps(report))
    return report


def processed_folder(processed_id: str):
    folder = PROCESSED_DIR / processed_id
    if not processed_id.isalnum() or not (folder / "clean.csv").is_file():
        raise ValueError("Preprocessed data not found. Run preprocessing first.")
    return folder


def load_processed(processed_id: str) -> pd.DataFrame:
    return pd.read_csv(processed_folder(processed_id) / "clean.csv", parse_dates=["timestamp"])


def windows(df: pd.DataFrame, features: list[str]):
    """Build (samples, 10, n_features) windows and next-step targets for one split.

    A window and its target must be 11 consecutive 10-minute records, so sequences never
    cross a gap in the data. Calling this per split keeps them inside their boundary.
    Returns unscaled X, y, target timestamps and the last observed power (persistence).
    """
    size = WINDOW + 1
    n = len(df)
    if n < size:
        raise ValueError("Not enough rows to build a sequence")
    seconds = df["timestamp"].to_numpy().astype("datetime64[s]").astype(np.int64)
    ok = np.diff(seconds) == STEP_SECONDS
    runs = np.convolve(ok.astype(int), np.ones(WINDOW, dtype=int), mode="valid")
    starts = np.flatnonzero(runs == WINDOW)
    if starts.size == 0:
        raise ValueError("No run of 11 consecutive 10-minute records was found")
    values = df[features].to_numpy(dtype=float)
    index = starts[:, None] + np.arange(WINDOW)
    target = starts + WINDOW
    return (
        values[index],
        df["active_power"].to_numpy()[target],
        df["timestamp"].to_numpy()[target],
        df["active_power"].to_numpy()[target - 1],
    )
